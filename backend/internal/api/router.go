package api

import (
	"database/sql"
	"encoding/json"
	"github.com/lzmail/backend/internal/models"
	"github.com/lzmail/backend/internal/providers"
	"github.com/lzmail/backend/internal/sse"
	"github.com/lzmail/backend/internal/store"
	bg "github.com/lzmail/backend/internal/sync"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

type rateLimiter struct {
	mu       sync.Mutex
	requests []time.Time
	limit    int
	window   time.Duration
}

func (rl *rateLimiter) allow() bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	windowStart := now.Add(-rl.window)

	idx := 0
	for idx < len(rl.requests) && rl.requests[idx].Before(windowStart) {
		idx++
	}
	rl.requests = rl.requests[idx:]

	if len(rl.requests) >= rl.limit {
		return false
	}
	rl.requests = append(rl.requests, now)
	return true
}

var (
	searchLimiter = &rateLimiter{limit: 20, window: time.Minute}
	listLimiter   = &rateLimiter{limit: 300, window: time.Minute}
)

type logResponseWriter struct {
	w      http.ResponseWriter
	status int
	size   int
}

func (lrw *logResponseWriter) Header() http.Header { return lrw.w.Header() }
func (lrw *logResponseWriter) Write(p []byte) (int, error) {
	n, err := lrw.w.Write(p)
	lrw.size += n
	return n, err
}
func (lrw *logResponseWriter) WriteHeader(status int) {
	lrw.status = status
	lrw.w.WriteHeader(status)
}
func (lrw *logResponseWriter) Flush() {
	if f, ok := lrw.w.(http.Flusher); ok {
		f.Flush()
	}
}

func LoggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		lrw := &logResponseWriter{w: w, status: http.StatusOK}
		next.ServeHTTP(lrw, r)
		log.Printf("[http] %s %s %s %d %dms", r.Method, r.URL.Path, r.RemoteAddr, lrw.status, time.Since(start).Milliseconds())
	})
}

// PathRewriteMiddleware restores the /api/v1 prefix stripped by the lzcinit
// exec:// reverse proxy. The frontend calls /api/v1/..., but lzcinit removes
// the /api/ route prefix before forwarding, so the backend receives /v1/....
func PathRewriteMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if rest, ok := strings.CutPrefix(r.URL.Path, "/v1"); ok {
			r.URL.Path = "/api/v1" + rest
		}
		next.ServeHTTP(w, r)
	})
}

func rateLimitMiddleware(limitter *rateLimiter, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !limitter.allow() {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusTooManyRequests)
			json.NewEncoder(w).Encode(map[string]string{"error": "rate limit exceeded"})
			return
		}
		next(w, r)
	}
}

type Handler struct {
	accounts    *store.AccountStore
	emails      *store.EmailStore
	contacts    *store.ContactStore
	settings    *store.SettingsStore
	tagStore    *store.TagStore
	sseHub      *sse.Hub
	archiveDir  string
	syncEngine  SyncEngine
	oauth       *providers.Manager
	oauthStates *oauthStateStore
}

var AccountStoreInstance interface {
	GetByID(int64) (*models.Account, error)
}
var EmailStoreInstance interface{ InsertSent(*models.Email) (int64, error) }
var OAuthManagerInstance *providers.Manager
var ScheduledStoreInstance *store.ScheduledStore
var ArchiveDirInstance string

type SyncEngine interface {
	AddAccount(*models.Account)
	RemoveAccount(int64)
	RefreshAll()
	RefreshAccount(int64)
	Statuses() map[int64]string
	StatusDetails() map[int64]bg.SyncStatus
	ApplyFlag(accountID int64, folder string, uid uint32, flag string, set bool) error
	MoveMessage(accountID int64, srcFolder string, uid uint32, destFolder string) error
	DeleteMessage(accountID int64, folder string, uid uint32) error
}

func NewHandler(as *store.AccountStore, es *store.EmailStore, cs *store.ContactStore, ss *store.SettingsStore, db *sql.DB, hub *sse.Hub, archiveDir string, syncEngine SyncEngine, oauth *providers.Manager) *Handler {
	h := &Handler{accounts: as, emails: es, contacts: cs, settings: ss, tagStore: store.NewTagStore(db), sseHub: hub, archiveDir: archiveDir, syncEngine: syncEngine, oauth: oauth, oauthStates: newOAuthStateStore()}
	AccountStoreInstance = as
	EmailStoreInstance = es
	OAuthManagerInstance = oauth
	ArchiveDirInstance = archiveDir
	return h
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/accounts", rateLimitMiddleware(listLimiter, h.handleListAccounts))
	mux.HandleFunc("GET /api/v1/accounts/counts", h.handleAccountCounts)
	mux.HandleFunc("POST /api/v1/accounts", h.handleCreateAccount)
	mux.HandleFunc("GET /api/v1/avatar/{domain}", handleAvatar)
	mux.HandleFunc("GET /api/v1/qq-avatar/{qqnum}", handleQQAvatar)
	mux.HandleFunc("DELETE /api/v1/accounts/{id}", h.handleDeleteAccount)
	mux.HandleFunc("PATCH /api/v1/accounts/{id}", h.handleUpdateAccount)

	mux.HandleFunc("GET /api/v1/oauth/{provider}/init", h.handleOAuthInit)
	mux.HandleFunc("GET /api/v1/oauth/{provider}/callback", h.handleOAuthCallback)

	mux.HandleFunc("GET /api/v1/mails", rateLimitMiddleware(listLimiter, h.handleListMails))
	mux.HandleFunc("GET /api/v1/mails/{id}", h.handleGetMail)
	mux.HandleFunc("GET /api/v1/mails/{id}/draft", h.handleGetDraft)
	mux.HandleFunc("POST /api/v1/mails/{id}/reextract", h.handleReextractBody)
	mux.HandleFunc("GET /api/v1/mails/{id}/raw", h.handleRenderMail)
	mux.HandleFunc("PATCH /api/v1/mails/{id}", h.handleMoveMail)
	mux.HandleFunc("POST /api/v1/mails/{id}/read", h.handleMarkRead)
	mux.HandleFunc("POST /api/v1/mails/{id}/star", h.handleMarkStar)
	mux.HandleFunc("DELETE /api/v1/mails/{id}", h.handleDeleteMail)
	mux.HandleFunc("GET /api/v1/mails/{id}/attachments/{attId}", h.handleDownloadAttachment)
	mux.HandleFunc("GET /api/v1/mails/{id}/inline/{cid}", h.handleGetInlineImage)
	mux.HandleFunc("GET /api/v1/mails/search", rateLimitMiddleware(searchLimiter, h.handleSearchMails))
	mux.HandleFunc("GET /api/v1/mails/trend", h.handleMailTrend)
	mux.HandleFunc("GET /api/v1/mails/stats", h.handleMailStats)
	mux.HandleFunc("GET /api/v1/mails/counts", h.handleMailCounts)
	mux.HandleFunc("POST /api/v1/mails/bulk", h.handleBulkMails)
	mux.HandleFunc("GET /api/v1/mails/cleanup/preview", h.handleCleanupPreview)
	mux.HandleFunc("POST /api/v1/mails/cleanup/run", h.handleCleanupRun)

	mux.HandleFunc("GET /api/v1/tags", h.handleListTags)
	mux.HandleFunc("POST /api/v1/tags", h.handleCreateTag)
	mux.HandleFunc("DELETE /api/v1/tags/{id}", h.handleDeleteTag)
	mux.HandleFunc("GET /api/v1/emails/{id}/tags", h.handleGetEmailTags)
	mux.HandleFunc("PATCH /api/v1/emails/{id}/tags", h.handleSetEmailTags)

	mux.HandleFunc("POST /api/v1/compose", h.handleCompose)
	mux.HandleFunc("PATCH /api/v1/compose/drafts/{id}", h.handleUpdateDraft)
	mux.HandleFunc("POST /api/v1/compose/attachments", h.handleUploadAttachment)

	mux.HandleFunc("GET /api/v1/contacts", h.handleListContacts)
	mux.HandleFunc("POST /api/v1/contacts", h.handleCreateContact)
	mux.HandleFunc("PATCH /api/v1/contacts/{id}", h.handleUpdateContact)
	mux.HandleFunc("DELETE /api/v1/contacts/{id}", h.handleDeleteContact)
	mux.HandleFunc("GET /api/v1/contacts/search", h.handleSearchContacts)

	mux.HandleFunc("GET /api/v1/settings", h.handleGetSettings)
	mux.HandleFunc("POST /api/v1/settings", h.handleUpdateSettings)

	mux.HandleFunc("GET /api/v1/storage/list", h.handleListStorageDirs)
	mux.HandleFunc("GET /api/v1/storage/tree", h.handleStorageTree)

	mux.HandleFunc("POST /api/v1/sync", h.handleSync)
	mux.HandleFunc("GET /api/v1/sync/status", h.handleSyncStatus)
	mux.HandleFunc("GET /api/v1/sync/status/detail", h.handleSyncStatusDetail)

	mux.HandleFunc("GET /api/v1/events", h.handleSSE)

	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "time": time.Now().Format(time.RFC3339)})
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

const maxJSONBodyBytes = 20 << 20 // 20MB

func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	if w != nil {
		r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	}
	return json.NewDecoder(r.Body).Decode(v)
}
