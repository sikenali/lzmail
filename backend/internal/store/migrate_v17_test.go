package store

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

// TestMigrateToV17_EmlSize 验证迁移添加 eml_size 列并按 .eml 实际大小回填，
// 文件缺失的邮件保留 0；再次执行幂等。
func TestMigrateToV17_EmlSize(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	// 模拟旧表：无 eml_size 列，但有 archive_path。
	if _, err := db.Exec(`
		CREATE TABLE emails (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			account_id INTEGER NOT NULL DEFAULT 0,
			uid INTEGER NOT NULL DEFAULT 0,
			folder TEXT NOT NULL DEFAULT 'INBOX',
			archive_path TEXT
		);
	`); err != nil {
		t.Fatalf("create emails: %v", err)
	}

	dir := t.TempDir()
	existing := filepath.Join(dir, "7.eml")
	content := []byte("hello eml")
	if err := os.WriteFile(existing, content, 0644); err != nil {
		t.Fatalf("write eml: %v", err)
	}
	missing := filepath.Join(dir, "missing.eml")

	if _, err := db.Exec(`INSERT INTO emails (account_id, uid, folder, archive_path) VALUES (?,?,?,?)`, 1, 7, "INBOX", existing); err != nil {
		t.Fatalf("insert existing: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO emails (account_id, uid, folder, archive_path) VALUES (?,?,?,?)`, 1, 8, "INBOX", missing); err != nil {
		t.Fatalf("insert missing: %v", err)
	}

	if err := migrateToV17(db); err != nil {
		t.Fatalf("migrateToV17: %v", err)
	}

	var size1, size2 int64
	if err := db.QueryRow(`SELECT eml_size FROM emails WHERE id=1`).Scan(&size1); err != nil {
		t.Fatalf("query id=1 eml_size: %v", err)
	}
	if size1 != int64(len(content)) {
		t.Errorf("id=1 eml_size = %d, want %d", size1, len(content))
	}
	if err := db.QueryRow(`SELECT eml_size FROM emails WHERE id=2`).Scan(&size2); err != nil {
		t.Fatalf("query id=2 eml_size: %v", err)
	}
	if size2 != 0 {
		t.Errorf("id=2 eml_size = %d, want 0 (file missing)", size2)
	}

	// 幂等：再跑一次不报错、不改值。
	if err := migrateToV17(db); err != nil {
		t.Fatalf("migrateToV17 second run: %v", err)
	}
	if err := db.QueryRow(`SELECT eml_size FROM emails WHERE id=1`).Scan(&size1); err != nil {
		t.Fatalf("re-query id=1: %v", err)
	}
	if size1 != int64(len(content)) {
		t.Errorf("after rerun id=1 eml_size = %d, want %d", size1, len(content))
	}
}
