package store

import (
	"database/sql"
	"testing"

	"github.com/lzmail/backend/internal/models"
	_ "modernc.org/sqlite"
)

func setupContactTestDB(t *testing.T) *ContactStore {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	_, err = db.Exec(`
		CREATE TABLE contacts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT,
			email TEXT NOT NULL,
			phone TEXT DEFAULT '',
			company TEXT DEFAULT '',
			title TEXT DEFAULT '',
			account_id INTEGER,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			UNIQUE(email, account_id)
		)
	`)
	if err != nil {
		t.Fatalf("create table: %v", err)
	}
	return NewContactStore(db)
}

func TestInsertIgnore_InsertsNew(t *testing.T) {
	s := setupContactTestDB(t)
	if err := s.InsertIgnore([]models.Contact{{Name: "Alice", Email: "alice@x.com", AccountID: 1}}); err != nil {
		t.Fatalf("InsertIgnore: %v", err)
	}
	res, err := s.ListPage(1, 10, 0)
	if err != nil {
		t.Fatalf("ListPage: %v", err)
	}
	if res.Total != 1 || res.Items[0].Name != "Alice" {
		t.Fatalf("got total=%d name=%q, want 1 Alice", res.Total, res.Items[0].Name)
	}
}

func TestInsertIgnore_DoesNotOverwrite(t *testing.T) {
	s := setupContactTestDB(t)
	if err := s.Create(&models.Contact{Name: "Alice", Email: "alice@x.com", AccountID: 1}); err != nil {
		t.Fatalf("Create: %v", err)
	}
	if err := s.InsertIgnore([]models.Contact{{Name: "Bob", Email: "alice@x.com", AccountID: 1}}); err != nil {
		t.Fatalf("InsertIgnore: %v", err)
	}
	res, _ := s.ListPage(1, 10, 0)
	if res.Total != 1 || res.Items[0].Name != "Alice" {
		t.Fatalf("name overwritten: got total=%d name=%q, want 1 Alice", res.Total, res.Items[0].Name)
	}
}
