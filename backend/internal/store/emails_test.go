package store

import (
	"database/sql"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func setupTestDB(t *testing.T) *EmailStore {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { db.Close() })

	_, err = db.Exec(`
		CREATE TABLE emails (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			account_id INTEGER NOT NULL,
			uid INTEGER NOT NULL,
			folder TEXT NOT NULL DEFAULT 'INBOX',
			subject TEXT,
			from_addr TEXT,
			from_name TEXT,
			to_addr TEXT,
			cc TEXT,
			bcc TEXT DEFAULT '',
			date TEXT,
			body_preview TEXT,
			is_read INTEGER NOT NULL DEFAULT 0,
			is_starred INTEGER NOT NULL DEFAULT 0,
			has_attachments INTEGER NOT NULL DEFAULT 0,
			archive_path TEXT,
			message_id TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			sender_avatar_url TEXT DEFAULT ''
		)
	`)
	if err != nil {
		t.Fatalf("create table: %v", err)
	}
	return NewEmailStore(db)
}

func TestBulkUpdateFlags_MarkRead(t *testing.T) {
	s := setupTestDB(t)
	insertTestRows(t, s.db, []testRow{{id: 1}, {id: 2}, {id: 3}})

	err := s.BulkUpdateFlags([]int64{1, 2}, boolPtr(true), nil)
	if err != nil {
		t.Fatalf("BulkUpdateFlags: %v", err)
	}

	checkRead(t, s.db, 1, true)
	checkRead(t, s.db, 2, true)
	checkRead(t, s.db, 3, false)
}

func TestBulkUpdateFlags_Star(t *testing.T) {
	s := setupTestDB(t)
	insertTestRows(t, s.db, []testRow{{id: 1}, {id: 2}, {id: 3}})

	err := s.BulkUpdateFlags([]int64{1, 3}, nil, boolPtr(true))
	if err != nil {
		t.Fatalf("BulkUpdateFlags: %v", err)
	}

	checkStarred(t, s.db, 1, true)
	checkStarred(t, s.db, 3, true)
	checkStarred(t, s.db, 2, false)
}

func TestBulkUpdateFlags_EmptyIDs(t *testing.T) {
	s := setupTestDB(t)
	err := s.BulkUpdateFlags([]int64{}, boolPtr(true), nil)
	if err != nil {
		t.Fatalf("BulkUpdateFlags with empty IDs: %v", err)
	}
}

func TestBulkUpdateFlags_NilPointers(t *testing.T) {
	s := setupTestDB(t)
	err := s.BulkUpdateFlags([]int64{1, 2}, nil, nil)
	if err != nil {
		t.Fatalf("BulkUpdateFlags with nil pointers: %v", err)
	}
}

func TestBulkMove(t *testing.T) {
	s := setupTestDB(t)
	insertTestRows(t, s.db, []testRow{{id: 1}, {id: 2}, {id: 3}})

	err := s.BulkMove([]int64{1, 2}, "Trash")
	if err != nil {
		t.Fatalf("BulkMove: %v", err)
	}

	checkFolder(t, s.db, 1, "Trash")
	checkFolder(t, s.db, 2, "Trash")
	checkFolder(t, s.db, 3, "INBOX")
}

func TestBulkMove_EmptyIDs(t *testing.T) {
	s := setupTestDB(t)
	err := s.BulkMove([]int64{}, "Trash")
	if err != nil {
		t.Fatalf("BulkMove with empty IDs: %v", err)
	}
}

func TestBulkDelete(t *testing.T) {
	s := setupTestDB(t)
	insertTestRows(t, s.db, []testRow{{id: 1}, {id: 2}, {id: 3}})

	err := s.BulkDelete([]int64{1, 2})
	if err != nil {
		t.Fatalf("BulkDelete: %v", err)
	}

	checkExists(t, s.db, 1, false)
	checkExists(t, s.db, 2, false)
	checkExists(t, s.db, 3, true)
}

func TestBulkDelete_EmptyIDs(t *testing.T) {
	s := setupTestDB(t)
	err := s.BulkDelete([]int64{})
	if err != nil {
		t.Fatalf("BulkDelete with empty IDs: %v", err)
	}
}

// --- helpers ---

type testRow struct {
	id      int
	read    int
	starred int
	folder  string
}

func boolPtr(b bool) *bool { return &b }

func TestCounts_IncludesSpamAndDeferred(t *testing.T) {
	s := setupTestDB(t)
	// id1 INBOX 未读，id2 INBOX 已读，id3 Sent，id4 Drafts，id5 Trash，
	// id6 Junk（SPAM 别名），id7 DEFERRED 未读，id8 INBOX 标星。
	insertTestRows(t, s.db, []testRow{
		{id: 1, read: 0, folder: "INBOX"},
		{id: 2, read: 1, folder: "INBOX"},
		{id: 3, read: 1, folder: "Sent"},
		{id: 4, read: 1, folder: "Drafts"},
		{id: 5, read: 1, folder: "Trash"},
		{id: 6, read: 1, folder: "Junk"},
		{id: 7, read: 0, folder: "DEFERRED"},
		{id: 8, read: 1, folder: "INBOX", starred: 1},
	})

	counts, err := s.Counts()
	if err != nil {
		t.Fatalf("Counts: %v", err)
	}
	if counts.Inbox != 3 || counts.InboxUnread != 1 {
		t.Errorf("inbox = %d, inbox_unread = %d; want 3, 1", counts.Inbox, counts.InboxUnread)
	}
	if counts.Sent != 1 || counts.Drafts != 1 || counts.Trash != 1 {
		t.Errorf("sent/drafts/trash = %d/%d/%d; want 1/1/1", counts.Sent, counts.Drafts, counts.Trash)
	}
	if counts.Starred != 1 {
		t.Errorf("starred = %d; want 1", counts.Starred)
	}
	if counts.Spam != 1 {
		t.Errorf("spam = %d; want 1", counts.Spam)
	}
	if counts.Deferred != 1 {
		t.Errorf("deferred = %d; want 1", counts.Deferred)
	}
	// 未读 = INBOX 未读(id1) + DEFERRED 未读(id7)；Sent/Drafts/SPAM/Trash/Archive 不计。
	if counts.Unread != 2 {
		t.Errorf("unread = %d; want 2", counts.Unread)
	}
}

func insertTestRows(t *testing.T, db *sql.DB, rows []testRow) {
	t.Helper()
	for _, r := range rows {
		read := r.read
		starred := r.starred
		folder := r.folder
		if folder == "" {
			folder = "INBOX"
		}
		_, err := db.Exec(
			`INSERT INTO emails (id, account_id, uid, folder, is_read, is_starred) VALUES (?,?,?,?,?,?)`,
			r.id, 1, uint32(r.id), folder, read, starred,
		)
		if err != nil {
			t.Fatalf("insert email %d: %v", r.id, err)
		}
	}
}

func checkRead(t *testing.T, db *sql.DB, id int64, want bool) {
	t.Helper()
	var v int
	err := db.QueryRow(`SELECT is_read FROM emails WHERE id = ?`, id).Scan(&v)
	if err != nil {
		t.Fatalf("checkRead %d: %v", id, err)
	}
	got := v != 0
	if got != want {
		t.Errorf("email %d: is_read = %v, want %v", id, got, want)
	}
}

func checkStarred(t *testing.T, db *sql.DB, id int64, want bool) {
	t.Helper()
	var v int
	err := db.QueryRow(`SELECT is_starred FROM emails WHERE id = ?`, id).Scan(&v)
	if err != nil {
		t.Fatalf("checkStarred %d: %v", id, err)
	}
	got := v != 0
	if got != want {
		t.Errorf("email %d: is_starred = %v, want %v", id, got, want)
	}
}

func checkFolder(t *testing.T, db *sql.DB, id int64, want string) {
	t.Helper()
	var got string
	err := db.QueryRow(`SELECT folder FROM emails WHERE id = ?`, id).Scan(&got)
	if err != nil {
		t.Fatalf("checkFolder %d: %v", id, err)
	}
	if got != want {
		t.Errorf("email %d: folder = %q, want %q", id, got, want)
	}
}

func checkExists(t *testing.T, db *sql.DB, id int64, want bool) {
	t.Helper()
	var cnt int
	err := db.QueryRow(`SELECT COUNT(*) FROM emails WHERE id = ?`, id).Scan(&cnt)
	if err != nil {
		t.Fatalf("checkExists %d: %v", id, err)
	}
	got := cnt > 0
	if got != want {
		t.Errorf("email %d: exists = %v, want %v", id, got, want)
	}
}

// TestTrend_IncludesRecentDays 验证 Trend 的日期窗口边界与收/发计数：
// - 6 天前（days=7 的包含边界）邮件应计入
// - 7 天前（边界之外）邮件应排除
// - INBOX 计 receive、Sent 计 send
func TestTrend_IncludesRecentDays(t *testing.T) {
	s := setupTestDB(t)
	now := time.Now()
	uid := uint32(0)
	// 插入一封本地某天 12:00 的邮件，存储为 UTC RFC3339（与 formatDate 一致）
	insertAt := func(daysAgo int, folder string) {
		uid++
		d := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, now.Location()).AddDate(0, 0, -daysAgo)
		if _, err := s.db.Exec(
			`INSERT INTO emails (account_id, uid, folder, date, is_read) VALUES (?,?,?,?,1)`,
			1, uid, folder, d.UTC().Format(time.RFC3339),
		); err != nil {
			t.Fatalf("insert email at -%dd %s: %v", daysAgo, folder, err)
		}
	}

	insertAt(0, "INBOX") // 今天收件 +1
	insertAt(0, "Sent")  // 今天已发 +1
	insertAt(3, "INBOX") // 3 天前收件 +1
	insertAt(3, "Sent")  // 3 天前已发 +1
	insertAt(6, "INBOX") // 6 天前收件 +1（days=7 应包含）
	insertAt(7, "INBOX") // 7 天前收件 +1（days=7 应排除）

	pts, err := s.Trend(7)
	if err != nil {
		t.Fatalf("Trend: %v", err)
	}
	if len(pts) != 7 {
		t.Fatalf("len(pts) = %d; want 7", len(pts))
	}

	byDate := map[string]TrendPoint{}
	for _, p := range pts {
		byDate[p.Date] = p
	}
	today := now.Format("2006-01-02")
	d3 := now.AddDate(0, 0, -3).Format("2006-01-02")
	d6 := now.AddDate(0, 0, -6).Format("2006-01-02")
	d7 := now.AddDate(0, 0, -7).Format("2006-01-02")

	check := func(date string, recv, send int) {
		t.Helper()
		p, ok := byDate[date]
		if !ok {
			t.Errorf("date %s missing in trend result", date)
			return
		}
		if p.Receive != recv || p.Send != send {
			t.Errorf("date %s: receive=%d send=%d; want %d,%d", date, p.Receive, p.Send, recv, send)
		}
	}
	check(today, 1, 1)
	check(d3, 1, 1)
	check(d6, 1, 0)
	if _, ok := byDate[d7]; ok {
		t.Errorf("date %s (before cutoff) should be excluded from 7-day trend", d7)
	}
}
