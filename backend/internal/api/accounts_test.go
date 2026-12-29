package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/lzmail/backend/internal/store"
)

func TestHandleAccountCounts(t *testing.T) {
	h, _, db := setupTestHandler(t)

	// 账号 2 先插入、账号 1 后插入，断言仍按 account_id 升序
	if _, err := db.Exec(`INSERT INTO accounts (id, name, brand_color) VALUES (2, 'second', '#000')`); err != nil {
		t.Fatalf("insert account 2: %v", err)
	}

	// 账号 1：收件箱未读 3 封、收件箱已读 1 封、Trash 未读 1 封（非收件箱，不应计入）
	// 账号 2：收件箱未读 2 封
	rows := []struct {
		accountID int64
		folder    string
		isRead    int
	}{
		{1, "INBOX", 0},
		{1, "INBOX", 0},
		{1, "INBOX", 0},
		{1, "INBOX", 1},
		{1, "Trash", 0},
		{2, "INBOX", 0},
		{2, "INBOX", 0},
	}
	for i, r := range rows {
		if _, err := db.Exec(
			`INSERT INTO emails (account_id, uid, folder, subject, is_read) VALUES (?, ?, ?, ?, ?)`,
			r.accountID, i+1, r.folder, "subject", r.isRead,
		); err != nil {
			t.Fatalf("insert email %d: %v", i, err)
		}
	}

	mux := http.NewServeMux()
	h.Register(mux)

	req := httptest.NewRequest("GET", "/api/v1/accounts/counts", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", rec.Code, rec.Body.String())
	}

	var got []store.AccountUnreadCount
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("unmarshal: %v (body=%s)", err, rec.Body.String())
	}
	want := []store.AccountUnreadCount{
		{AccountID: 1, Unread: 3},
		{AccountID: 2, Unread: 2},
	}
	if len(got) != len(want) {
		t.Fatalf("len = %d, want %d: %+v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("counts[%d] = %+v, want %+v", i, got[i], want[i])
		}
	}
}
