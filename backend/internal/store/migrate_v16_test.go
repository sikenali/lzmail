package store

import (
	"database/sql"
	"testing"

	_ "modernc.org/sqlite"
)

// TestMigrateToV16_QQAvatar 验证 QQ 邮箱/账号迁移后使用 QQ 个人头像，非 QQ 地址保持域名 logo。
func TestMigrateToV16_QQAvatar(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	if _, err := db.Exec(`
		CREATE TABLE emails (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			from_addr TEXT,
			to_addr TEXT,
			sender_avatar_url TEXT DEFAULT '',
			recipient_avatar_url TEXT DEFAULT ''
		);
		CREATE TABLE accounts (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			email TEXT,
			avatar_url TEXT DEFAULT ''
		);
	`); err != nil {
		t.Fatalf("create tables: %v", err)
	}

	// QQ 发件人 + 非 QQ 收件人；账号为 QQ 邮箱（旧 gravatar 占位）
	if _, err := db.Exec(`INSERT INTO emails (from_addr, to_addr, sender_avatar_url, recipient_avatar_url) VALUES (?,?,?,?)`,
		"317773597@qq.com", "someone@linakesi.com", "/api/v1/avatar/qq.com", "/api/v1/avatar/linakesi.com"); err != nil {
		t.Fatalf("insert email: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO accounts (email, avatar_url) VALUES (?,?)`,
		"317773597@qq.com", "https://gravatar.com/avatar/141b1e5f?s=200&d=404"); err != nil {
		t.Fatalf("insert account: %v", err)
	}

	if err := migrateToV16(db); err != nil {
		t.Fatalf("migrateToV16: %v", err)
	}

	var sender, recipient string
	if err := db.QueryRow(`SELECT sender_avatar_url, recipient_avatar_url FROM emails WHERE id=1`).Scan(&sender, &recipient); err != nil {
		t.Fatalf("query email: %v", err)
	}
	if sender != "/api/v1/qq-avatar/317773597" {
		t.Errorf("sender_avatar_url = %q, want /api/v1/qq-avatar/317773597", sender)
	}
	if recipient != "/api/v1/avatar/linakesi.com" {
		t.Errorf("recipient_avatar_url = %q, want /api/v1/avatar/linakesi.com", recipient)
	}

	var av string
	if err := db.QueryRow(`SELECT avatar_url FROM accounts WHERE id=1`).Scan(&av); err != nil {
		t.Fatalf("query account: %v", err)
	}
	if av != "/api/v1/qq-avatar/317773597" {
		t.Errorf("account avatar_url = %q, want /api/v1/qq-avatar/317773597", av)
	}
}
