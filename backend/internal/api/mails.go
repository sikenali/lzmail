package api

import (
	"encoding/json"
	"fmt"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/lzmail/backend/internal/models"
)

func (h *Handler) handleListMails(w http.ResponseWriter, r *http.Request) {
	accountID, _ := strconv.ParseInt(r.URL.Query().Get("account_id"), 10, 64)
	folder := r.URL.Query().Get("folder")
	fromDate := r.URL.Query().Get("from_date")
	toDate := r.URL.Query().Get("to_date")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit == 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if offset < 0 {
		offset = 0
	}

	var emails interface{}
	var err error
	var total int

	if accountID > 0 {
		emails, err = h.emails.List(accountID, folder, fromDate, toDate, limit, offset)
		if err == nil && offset == 0 {
			total, err = h.emails.Count(accountID, folder, fromDate, toDate)
		}
	} else {
		emails, err = h.emails.ListAll(folder, fromDate, toDate, limit, offset)
		if err == nil && offset == 0 {
			total, err = h.emails.Count(0, folder, fromDate, toDate)
		}
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	// 总数仅在首页计算（offset>0 为无限滚动追加页，前端已持有总数，无需重复 COUNT）
	if offset == 0 {
		w.Header().Set("X-Total-Count", strconv.Itoa(total))
	}
	writeJSON(w, http.StatusOK, emails)
}

func (h *Handler) handleGetMail(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}

	atts, err := h.emails.GetAttachmentsByEmailID(id)
	if err != nil {
		log.Printf("[mail] get attachments %d failed: %v", id, err)
	}

	bodyHTML := ""
	if email.ArchivePath != "" {
		log.Printf("[mail] get %d: archive_path=%q", id, email.ArchivePath)
		if resolved, err := anchorPath(h.archiveDir, email.ArchivePath); err == nil {
			log.Printf("[mail] get %d: resolved path=%q", id, resolved)
			if cached, ok := globalBodyCache.get(id); ok {
				bodyHTML = cached
			} else {
				bodyHTML = extractBody(resolved)
				log.Printf("[mail] get %d: body length=%d", id, len(bodyHTML))
				globalBodyCache.set(id, bodyHTML)
			}
		}
	} else {
		// archive_path 为空时，尝试从磁盘恢复（兼容历史数据迁移后路径丢失的情况）
		if resolved, err := findEmlByUid(h.archiveDir, email.AccountID, email.UID, email.Date); err == nil {
			log.Printf("[mail] get %d: findEmlByUid found=%q", id, resolved)
			if cached, ok := globalBodyCache.get(id); ok {
				bodyHTML = cached
			} else {
				bodyHTML = extractBody(resolved)
				log.Printf("[mail] get %d: fallback body length=%d", id, len(bodyHTML))
				globalBodyCache.set(id, bodyHTML)
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"email":       email,
		"attachments": atts,
		"body_html":   bodyHTML,
	})
}

func (h *Handler) handleGetDraft(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}

	// 草稿需要返回完整的正文内容用于编辑
	bodyHTML := ""
	if email.ArchivePath != "" {
		if resolved, err := anchorPath(h.archiveDir, email.ArchivePath); err == nil {
			bodyHTML = extractBody(resolved)
		}
	}
	if bodyHTML == "" && email.ArchivePath == "" {
		if resolved, err := findEmlByUid(h.archiveDir, email.AccountID, email.UID, email.Date); err == nil {
			bodyHTML = extractBody(resolved)
		}
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"id":          email.ID,
		"account_id":  email.AccountID,
		"to":          email.To,
		"cc":          email.CC,
		"bcc":         email.BCC,
		"subject":     email.Subject,
		"body_html":   bodyHTML,
		"body_text":   email.BodyPreview,
		"message_id":  email.MessageID,
	})
}

func (h *Handler) handleReextractBody(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}

	// Clear cache
	globalBodyCache.delete(id)

	// Force re-extract
	var bodyHTML string
	if email.ArchivePath != "" {
		if resolved, err := anchorPath(h.archiveDir, email.ArchivePath); err == nil {
			bodyHTML = extractBody(resolved)
		}
	}
	if bodyHTML == "" {
		if resolved, err := findEmlByUid(h.archiveDir, email.AccountID, email.UID, email.Date); err == nil {
			bodyHTML = extractBody(resolved)
		}
	}
	globalBodyCache.set(id, bodyHTML)

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"body_html": bodyHTML,
		"source":    "archive",
	})
}

func (h *Handler) handleMoveMail(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	var body struct {
		Folder string `json:"folder"`
	}
	if err := readJSON(w, r, &body); err != nil || body.Folder == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "folder required"})
		return
	}
	switch body.Folder {
	case "STARRED":
		// 「标星邮件」是虚拟视图：只打星标，不改变邮件所在文件夹
		if err := h.emails.MarkStar(id, true); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if h.syncEngine != nil {
			go func() {
				if err := h.syncEngine.ApplyFlag(email.AccountID, email.Folder, email.UID, "\\Flagged", true); err != nil {
					log.Printf("[sync] star %d failed: %v", id, err)
				}
			}()
		}
	case "DEFERRED":
		// 「稍后处理」是本地虚拟文件夹：仅本地落库，不回写 IMAP（服务器无此文件夹）
		if err := h.emails.Move(id, "DEFERRED"); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
	default:
		if err := h.emails.Move(id, body.Folder); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if h.syncEngine != nil && email.Folder != body.Folder {
			go func() {
				dest := h.emails.ResolveFolder(body.Folder)
				if err := h.syncEngine.MoveMessage(email.AccountID, email.Folder, email.UID, dest); err != nil {
					log.Printf("[sync] move %d to %s failed: %v", id, body.Folder, err)
				}
			}()
		}
	}

	if h.sseHub != nil {
		d, _ := json.Marshal(map[string]string{"id": strconv.FormatInt(id, 10), "folder": body.Folder})
		h.sseHub.Publish("mail:updated", string(d))
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "moved"})
}

func (h *Handler) handleMarkRead(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if err := h.emails.MarkRead(id); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if h.syncEngine != nil {
		go func() {
			if err := h.syncEngine.ApplyFlag(email.AccountID, email.Folder, email.UID, "\\Seen", true); err != nil {
				log.Printf("[sync] mark read %d failed: %v", id, err)
			}
		}()
	}
	if h.sseHub != nil {
		h.sseHub.Publish("mail:updated", fmt.Sprintf(`{"id":%d}`, id))
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) handleMarkStar(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	starred := r.URL.Query().Get("starred") == "true"
	if err := h.emails.MarkStar(id, starred); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if h.syncEngine != nil {
		go func() {
			if err := h.syncEngine.ApplyFlag(email.AccountID, email.Folder, email.UID, "\\Flagged", starred); err != nil {
				log.Printf("[sync] mark star %d failed: %v", id, err)
			}
		}()
	}
	if h.sseHub != nil {
		h.sseHub.Publish("mail:updated", fmt.Sprintf(`{"id":%d,"star":%s}`, id, strconv.FormatBool(starred)))
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) handleDeleteMail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid id"})
		return
	}
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	trashFolder := h.emails.ResolveFolder("Trash")
	isInTrash := strings.EqualFold(email.Folder, trashFolder) ||
		strings.Contains(strings.ToLower(email.Folder), "trash") ||
		strings.Contains(strings.ToLower(email.Folder), "deleted")

	if isInTrash {
		// 已在已删除中：永久删除（DB + IMAP expunge）
		if err := h.emails.Delete(id); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
				if h.syncEngine != nil {
					go func() {
						if err := h.syncEngine.DeleteMessage(email.AccountID, email.Folder, email.UID); err != nil {
							log.Printf("[sync] permanent delete %d failed: %v", id, err)
						}
					}()
				}
	} else {
		// 未删除：移到已删除（双向同步）
		if err := h.emails.Move(id, trashFolder); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if h.syncEngine != nil {
			go func() {
				if err := h.syncEngine.MoveMessage(email.AccountID, email.Folder, email.UID, trashFolder); err != nil {
					log.Printf("[sync] move %d to trash failed: %v", id, err)
				}
			}()
		}
	}
	if h.sseHub != nil {
		h.sseHub.Publish("mail:updated", fmt.Sprintf(`{"id":%d,"deleted":true}`, id))
	}
	w.WriteHeader(http.StatusOK)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *Handler) handleSearchMails(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if q == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "query required"})
		return
	}
	accountID, _ := strconv.ParseInt(r.URL.Query().Get("account_id"), 10, 64)
	folder := r.URL.Query().Get("folder")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit == 0 {
		limit = 50
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))

	emails, err := h.emails.Search(q, accountID, folder, limit, offset)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if total, terr := h.emails.SearchCount(q, accountID, folder); terr == nil {
		w.Header().Set("X-Total-Count", strconv.Itoa(total))
	}
	writeJSON(w, http.StatusOK, emails)
}

func (h *Handler) handleMailTrend(w http.ResponseWriter, r *http.Request) {
	rangeDays, _ := strconv.Atoi(r.URL.Query().Get("days"))
	if rangeDays <= 0 {
		rangeDays = 7
	}
	if rangeDays > 365 {
		rangeDays = 365
	}
	trend, err := h.emails.Trend(rangeDays)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, trend)
}

func (h *Handler) handleMailStats(w http.ResponseWriter, r *http.Request) {
	fromDate := r.URL.Query().Get("from_date")
	toDate := r.URL.Query().Get("to_date")
	stats, err := h.emails.Stats(fromDate, toDate)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (h *Handler) handleMailCounts(w http.ResponseWriter, r *http.Request) {
	counts, err := h.emails.Counts()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, counts)
}

func (h *Handler) handleDownloadAttachment(w http.ResponseWriter, r *http.Request) {
	emailID, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	attID, _ := strconv.ParseInt(r.PathValue("attId"), 10, 64)

	atts, err := h.emails.GetAttachmentsByEmailID(emailID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	for _, a := range atts {
		if a.ID == attID {
			if a.Path == "" {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "file not found"})
				return
			}
			resolved, err := anchorPath(h.archiveDir, a.Path)
			if err != nil {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "file not found"})
				return
			}
			w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": a.Filename}))
			http.ServeFile(w, r, resolved)
			return
		}
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "attachment not found"})
}

func (h *Handler) handleRenderMail(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	email, err := h.emails.GetByID(id)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	if email.ArchivePath == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no archive"})
		return
	}
	resolved, err := anchorPath(h.archiveDir, email.ArchivePath)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "no archive"})
		return
	}
	data, err := os.ReadFile(resolved)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	contentType := "text/plain"
	if strings.HasSuffix(resolved, ".eml") {
		contentType = "message/rfc822"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Write(data)
}

// handleGetInlineImage 返回指定邮件的内嵌图片。
// 内嵌图片存储在 account/inline_images/ 目录，文件名格式为 {uid}_{safe_content_id}.{ext}。
func (h *Handler) handleGetInlineImage(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	contentID := r.PathValue("cid")
	if contentID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "content id required"})
		return
	}

	email, err := h.emails.GetByID(id)
	if err != nil || email.AccountID == 0 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}

	safeID := strings.NewReplacer("<", "", ">", "").Replace(contentID)
	safeID = strings.ReplaceAll(safeID, " ", "_")
	imgDir := filepath.Join(h.archiveDir, fmt.Sprintf("%d", email.AccountID), "inline_images")

	// 从附件表查找该内嵌图片的真实 MIME 类型和扩展名
	var imgMimeType string
	var imgPath string
	atts, err := h.emails.GetAttachmentsByEmailID(id)
	if err == nil {
		for _, a := range atts {
			if a.MimeType != "" && strings.Contains(a.Path, safeID) {
				imgMimeType = a.MimeType
				imgPath = a.Path
				break
			}
		}
	}
	if imgPath == "" {
		// 回退：按已知扩展名尝试匹配文件
		for _, ext := range []string{".png", ".jpg", ".gif", ".webp", ".svg"} {
			candidate := filepath.Join(imgDir, fmt.Sprintf("%d_%s%s", email.UID, safeID, ext))
			resolved, err2 := anchorPath(imgDir, candidate)
			if err2 == nil {
				if _, err := os.Stat(resolved); err == nil {
					imgPath = resolved
					imgMimeType = mimeTypeFromExt(ext)
					break
				}
			}
		}
	}
	if imgPath == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "image not found"})
		return
	}

	data, err := os.ReadFile(imgPath)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "image not found"})
		return
	}

	if imgMimeType == "" {
		imgMimeType = "image/png"
	}
	w.Header().Set("Content-Type", imgMimeType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Write(data)
}

func mimeTypeFromExt(ext string) string {
	switch ext {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".svg":
		return "image/svg+xml"
	default:
		return "image/png"
	}
}

func ptr[T any](v T) *T { return &v }

// handleBulkMails handles POST /api/v1/mails/bulk
func (h *Handler) handleBulkMails(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action            string   `json:"action"`              // delete, mark_read, mark_unread, move, star, unstar
		IDs               []int64  `json:"ids,omitempty"`       // specific IDs
		AllInFolder       bool     `json:"all_in_folder"`       // true = all in folder
		Folder            string   `json:"folder,omitempty"`    // required for all_in_folder
		DestinationFolder string   `json:"destination_folder,omitempty"` // for move
	}
	if err := readJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request"})
		return
	}

	var ids []int64
	if req.AllInFolder {
		if req.Folder == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "folder required for all_in_folder"})
			return
		}
		// 取整夹全部 ID（不做 200 上限裁剪），与前端展示的总数保持一致
		allIDs, aerr := h.emails.AllIDsInFolder(req.Folder, "", "")
		if aerr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": aerr.Error()})
			return
		}
		ids = allIDs
	} else {
		ids = req.IDs
	}

	if len(ids) == 0 {
		writeJSON(w, http.StatusOK, map[string]interface{}{"success": true, "affected_count": 0})
		return
	}

	var err error
	switch req.Action {
	case "delete":
		// 删除操作：已在 Trash 中则永久删除，否则移到 Trash
		trashFolder := h.emails.ResolveFolder("Trash")
		imapLeft := maxBulkIMAPWriteback // 限制整夹删除时对 IMAP 的回写总量，避免连接风暴
		for _, id := range ids {
			if e, eerr := h.emails.GetByID(id); eerr == nil {
				isInTrash := strings.EqualFold(e.Folder, trashFolder) ||
					strings.Contains(strings.ToLower(e.Folder), "trash") ||
					strings.Contains(strings.ToLower(e.Folder), "deleted")
				if isInTrash {
					// 已在已删除：永久删除（DB + IMAP）
					if merr := h.emails.Delete(id); merr != nil {
						err = merr
						break
					}
					if h.syncEngine != nil && imapLeft > 0 {
						imapLeft--
						eid := e.ID
						eacc := e.AccountID
						efolder := e.Folder
						euid := e.UID
						go func() {
							if merr := h.syncEngine.DeleteMessage(eacc, efolder, euid); merr != nil {
								log.Printf("[sync] permanent delete %d failed: %v", eid, merr)
							}
						}()
					}
				} else {
					// 未删除：移到 Trash
					if merr := h.emails.Move(id, trashFolder); merr != nil {
						err = merr
						break
					}
					if h.syncEngine != nil && imapLeft > 0 {
						imapLeft--
						eid := e.ID
						eacc := e.AccountID
						efolder := e.Folder
						euid := e.UID
						go func() {
							if merr := h.syncEngine.MoveMessage(eacc, efolder, euid, trashFolder); merr != nil {
								log.Printf("[sync] move %d to trash failed: %v", eid, merr)
							}
						}()
					}
				}
				if h.sseHub != nil {
					eid2 := e.ID
					h.sseHub.Publish("mail:updated", fmt.Sprintf(`{"id":%d,"deleted":true}`, eid2))
				}
			}
		}
	case "mark_read", "mark_unread":
		val := req.Action == "mark_read"
		err = h.emails.BulkUpdateFlags(ids, ptr(val), nil)
		if err == nil && h.syncEngine != nil {
			// 回写 IMAP，避免下次同步把本地改动冲掉（上限 100 条以防连接风暴）
			if ems, _ := h.emails.GetByIDs(ids); ems != nil {
				h.writebackFlag(ems, "\\Seen", val)
			}
		}
	case "star", "unstar":
		val := req.Action == "star"
		err = h.emails.BulkUpdateFlags(ids, nil, ptr(val))
		if err == nil && h.syncEngine != nil {
			if ems, _ := h.emails.GetByIDs(ids); ems != nil {
				h.writebackFlag(ems, "\\Flagged", val)
			}
		}
	case "move":
		if req.DestinationFolder == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "destination_folder required for move"})
			return
		}
		switch req.DestinationFolder {
		case "STARRED":
			// 移动到「标星邮件」= 打星标（虚拟视图，不改文件夹）
			err = h.emails.BulkUpdateFlags(ids, nil, ptr(true))
			if err == nil && h.syncEngine != nil {
				if ems, _ := h.emails.GetByIDs(ids); ems != nil {
					h.writebackFlag(ems, "\\Flagged", true)
				}
			}
		case "DEFERRED":
			// 稍后处理 = 本地虚拟文件夹，仅落库，不回写 IMAP
			err = h.emails.BulkMove(ids, "DEFERRED")
		default:
			ems, _ := h.emails.GetByIDs(ids) // 记录移动前的来源文件夹
			err = h.emails.BulkMove(ids, req.DestinationFolder)
			if err == nil && h.syncEngine != nil && ems != nil {
				dest := h.emails.ResolveFolder(req.DestinationFolder)
				h.writebackMove(ems, dest)
			}
		}
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "unknown action"})
		return
	}

	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	if h.sseHub != nil {
		for _, id := range ids {
			h.sseHub.Publish("mail:updated", fmt.Sprintf(`{"id":%d}`, id))
		}
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"success":          true,
		"affected_count":   len(ids),
	})
}

// maxBulkIMAPWriteback 限制一次批量操作回写 IMAP 的最大条数，避免整夹操作对服务器造成连接风暴；
// 超出部分由下一次同步对账补齐。
const maxBulkIMAPWriteback = 100

// writebackFlag 将批量改动的标记回写 IMAP（并发 5、上限 maxBulkIMAPWriteback）。
func (h *Handler) writebackFlag(ems []models.Email, flag string, set bool) {
	sem := make(chan struct{}, 5)
	for i, e := range ems {
		if i >= maxBulkIMAPWriteback {
			break
		}
		go func(e models.Email) {
			sem <- struct{}{}
			defer func() { <-sem }()
			if err := h.syncEngine.ApplyFlag(e.AccountID, e.Folder, e.UID, flag, set); err != nil {
				log.Printf("[sync] bulk flag %d failed: %v", e.ID, err)
			}
		}(e)
	}
}

// writebackMove 将批量移动回写 IMAP（使用移动前的来源文件夹）。
func (h *Handler) writebackMove(ems []models.Email, dest string) {
	sem := make(chan struct{}, 5)
	for i, e := range ems {
		if i >= maxBulkIMAPWriteback {
			break
		}
		go func(e models.Email) {
			sem <- struct{}{}
			defer func() { <-sem }()
			if err := h.syncEngine.MoveMessage(e.AccountID, e.Folder, e.UID, dest); err != nil {
				log.Printf("[sync] bulk move %d failed: %v", e.ID, err)
			}
		}(e)
	}
}

// findEmlByUid 当 archive_path 为空时，按 accountID/uid/year/month 在归档目录中查找 EML 文件。
func findEmlByUid(archiveDir string, accountID int64, uid uint32, date time.Time) (string, error) {
	if date.IsZero() {
		return "", fmt.Errorf("zero date")
	}
	base := filepath.Join(archiveDir, fmt.Sprintf("%d", accountID))
	dir := filepath.Join(base, date.Format("2006"), date.Format("01"))
	candidate := filepath.Join(dir, fmt.Sprintf("%d.eml", uid))
	resolved, err := anchorPath(base, candidate)
	if err != nil {
		// 放宽检查：直接在 archiveDir 内搜索
		resolved = candidate
		if _, err := os.Stat(resolved); err != nil {
			return "", err
		}
		return resolved, nil
	}
	if _, err := os.Stat(resolved); err != nil {
		return "", err
	}
	return resolved, nil
}
