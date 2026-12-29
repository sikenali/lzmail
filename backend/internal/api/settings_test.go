package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/lzmail/backend/internal/store"
)

func setupSettingsTestHandler(t *testing.T) (*Handler, *http.ServeMux) {
	t.Helper()
	db, err := setupTestDBForAPI(t)
	if err != nil {
		t.Fatalf("setup db: %v", err)
	}
	_, err = db.Exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`)
	if err != nil {
		t.Fatalf("create settings table: %v", err)
	}
	h := &Handler{settings: store.NewSettingsStore(db), archiveDir: t.TempDir()}
	mux := http.NewServeMux()
	h.Register(mux)
	return h, mux
}

func TestUpdateSettingsAllowsAIAndSidebarKeys(t *testing.T) {
	_, mux := setupSettingsTestHandler(t)

	payload := map[string]string{
		"ai_api_keys":           "[]",
		"ai_selected_model":     "x",
		"ai_temperature":        "0.7",
		"ai_max_tokens":         "1024",
		"nav_sidebar_collapsed": "true",
		"nav_sidebar_width":     "284",
	}

	req := httptest.NewRequest("POST", "/api/v1/settings", encodeJSON(payload))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/settings status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest("GET", "/api/v1/settings", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/settings status = %d, want 200", rec.Code)
	}
	var got map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("unmarshal settings: %v", err)
	}
	for k, want := range payload {
		if got[k] != want {
			t.Errorf("settings[%q] = %q, want %q", k, got[k], want)
		}
	}
}
