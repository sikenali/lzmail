package store

import (
	"database/sql"
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/lzmail/backend/internal/archive"
	_ "modernc.org/sqlite"
)

const currentSchemaVersion = 10

func OpenDB(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=foreign_keys(on)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)")
	if err != nil {
		return nil, err
	}
	// SQLite 同一时刻只允许一个写事务。并发写入（如设置页连续保存多个选项）时，
	// 未加锁的连接会立即返回 SQLITE_BUSY；busy_timeout 让写操作自旋等待而非直接失败。
	// _pragma=busy_timeout(...) 由驱动在每个新连接上应用，无需额外连接池限制。
	if err := migrate(db); err != nil {
		return nil, err
	}
	if err := addIndexes(db); err != nil {
		return nil, err
	}
	if err := setupFTS(db); err != nil {
		return nil, err
	}
	return db, nil
}

// setupFTS 创建邮件全文本搜索索引（FTS5 trigram）并用触发器保持与 emails 表同步。
// 幂等：每次启动都会重建/补齐触发器并回填已有数据。
func setupFTS(db *sql.DB) error {
	// 检查 virtual table 是否已存在（避免依赖 CREATE VIRTUAL TABLE IF NOT EXISTS 支持）
	var name string
	err := db.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='emails_fts'`).Scan(&name)
	found := err == nil
	if !found {
		if _, err := db.Exec(`CREATE VIRTUAL TABLE emails_fts USING fts5(subject, from_addr, from_name, body_preview, tokenize='trigram')`); err != nil {
			return fmt.Errorf("create emails_fts: %w", err)
		}
	} else if err != sql.ErrNoRows {
		return err
	}

	for _, trigger := range []string{
		`CREATE TRIGGER IF NOT EXISTS emails_fts_ai AFTER INSERT ON emails BEGIN
			INSERT INTO emails_fts(rowid, subject, from_addr, from_name, body_preview)
			VALUES (new.id, new.subject, new.from_addr, new.from_name, new.body_preview);
		END;`,
		`CREATE TRIGGER IF NOT EXISTS emails_fts_au AFTER UPDATE ON emails
			WHEN new.subject IS NOT old.subject OR new.from_addr IS NOT old.from_addr
			 OR new.from_name IS NOT old.from_name OR new.body_preview IS NOT old.body_preview BEGIN
			UPDATE emails_fts SET subject = new.subject, from_addr = new.from_addr,
				from_name = new.from_name, body_preview = new.body_preview WHERE rowid = old.id;
		END;`,
		`CREATE TRIGGER IF NOT EXISTS emails_fts_ad AFTER DELETE ON emails BEGIN
			DELETE FROM emails_fts WHERE rowid = old.id;
		END;`,
	} {
		if _, err := db.Exec(trigger); err != nil {
			return fmt.Errorf("create fts trigger: %w", err)
		}
	}

	// 回填已有数据（REPLACE 保证幂等，覆盖可能缺失/过时的行）
	if _, err := db.Exec(`
		INSERT OR REPLACE INTO emails_fts(rowid, subject, from_addr, from_name, body_preview)
		SELECT id, subject, from_addr, from_name, body_preview FROM emails
	`); err != nil {
		return fmt.Errorf("backfill emails_fts: %w", err)
	}
	return nil
}

func columnExists(db *sql.DB, table, column string) (bool, error) {
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s)", table))
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dfltValue sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dfltValue, &pk); err != nil {
			return false, err
		}
		if name == column {
			return true, nil
		}
	}
	return false, rows.Err()
}

func migrate(db *sql.DB) error {
	schema := `
	CREATE TABLE IF NOT EXISTS accounts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		email TEXT NOT NULL UNIQUE,
		imap_host TEXT NOT NULL,
		imap_port INTEGER NOT NULL DEFAULT 993,
		smtp_host TEXT NOT NULL,
		smtp_port INTEGER NOT NULL DEFAULT 587,
		auth_type TEXT NOT NULL DEFAULT 'password',
		username TEXT NOT NULL,
		password BLOB,
		auth_method TEXT NOT NULL DEFAULT 'password',
		provider TEXT NOT NULL DEFAULT 'custom',
		oauth2_token TEXT,
		use_idle INTEGER NOT NULL DEFAULT 0,
		brand_color TEXT NOT NULL DEFAULT '#6366f1',
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE IF NOT EXISTS emails (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
		uid INTEGER NOT NULL,
		folder TEXT NOT NULL DEFAULT 'INBOX',
		subject TEXT,
		from_addr TEXT,
		to_addr TEXT,
		cc TEXT,
		bcc TEXT NOT NULL DEFAULT '',
		date DATETIME,
		body_preview TEXT,
		is_read INTEGER NOT NULL DEFAULT 0,
		is_starred INTEGER NOT NULL DEFAULT 0,
		has_attachments INTEGER NOT NULL DEFAULT 0,
		archive_path TEXT,
		message_id TEXT,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(account_id, uid, folder)
	);
	CREATE TABLE IF NOT EXISTS attachments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		email_id INTEGER NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
		filename TEXT NOT NULL,
		mime_type TEXT,
		size INTEGER DEFAULT 0,
		path TEXT
	);
	CREATE TABLE IF NOT EXISTS contacts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT,
		email TEXT NOT NULL,
		account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(email, account_id)
	);
	CREATE INDEX IF NOT EXISTS idx_emails_account ON emails(account_id, date DESC);
	CREATE INDEX IF NOT EXISTS idx_emails_search ON emails(subject, from_addr, body_preview);
	CREATE TABLE IF NOT EXISTS settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL DEFAULT ''
	);
	CREATE TABLE IF NOT EXISTS scheduled_emails (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
		to_addr TEXT NOT NULL,
		cc TEXT,
		bcc TEXT,
		subject TEXT,
		body_text TEXT,
		body_html TEXT,
		attachments_json TEXT,
		send_at DATETIME NOT NULL,
		status TEXT NOT NULL DEFAULT 'pending',
		attempts INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	`
	_, err := db.Exec(schema)
	if err != nil {
		return err
	}
	if err := migrateToV2(db); err != nil {
		return err
	}
	if err := migrateToV3(db); err != nil {
		return err
	}
	if err := migrateToV4(db); err != nil {
		return err
	}
	if err := migrateToV5(db); err != nil {
		return err
	}
	if err := migrateToV6(db); err != nil {
		return err
	}
	if err := migrateToV7(db); err != nil {
		return err
	}
	if err := migrateToV8(db); err != nil {
		return err
	}
	if err := migrateToV9(db); err != nil {
		return err
	}
	if err := migrateToV10(db); err != nil {
		return err
	}
	if err := migrateToV11(db); err != nil {
		return err
	}
	if err := migrateToV12(db); err != nil {
		return err
	}
	if err := migrateToV13(db); err != nil {
		return err
	}
	if err := migrateToV14(db); err != nil {
		return err
	}
	if err := migrateToV15(db); err != nil {
		return err
	}
	if err := migrateToV16(db); err != nil {
		return err
	}
	if err := migrateToV17(db); err != nil {
		return err
	}
	return nil
}

// migrateToV17 为 emails 表添加 eml_size 列（幂等），并回填存量 .eml 文件大小，
// 使「存储统计」能反映 .eml 的真实磁盘占用（此前只统计附件，.eml 未计入）。
func migrateToV17(db *sql.DB) error {
	exists, err := columnExists(db, "emails", "eml_size")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE emails ADD COLUMN eml_size INTEGER NOT NULL DEFAULT 0`); err != nil {
			return fmt.Errorf("add column eml_size: %w", err)
		}
		log.Println("[migrate] added emails.eml_size")
	}
	return backfillEmlSize(db)
}

// backfillEmlSize 对已存 archive_path 但 eml_size 仍为 0 的邮件，按文件实际大小回填。
// 每次启动执行（幂等、自愈），文件缺失时保留 0。
func backfillEmlSize(db *sql.DB) error {
	rows, err := db.Query(`SELECT id, archive_path FROM emails WHERE archive_path IS NOT NULL AND archive_path != '' AND (eml_size IS NULL OR eml_size = 0)`)
	if err != nil {
		return fmt.Errorf("query emails for eml_size backfill: %w", err)
	}
	defer rows.Close()
	type row struct {
		id   int64
		path string
	}
	var pending []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.path); err != nil {
			return fmt.Errorf("scan email for eml_size backfill: %w", err)
		}
		pending = append(pending, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(pending) == 0 {
		return nil
	}
	stmt, err := db.Prepare(`UPDATE emails SET eml_size = ? WHERE id = ?`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	updated := 0
	for _, r := range pending {
		info, err := os.Stat(r.path)
		if err != nil {
			continue // 文件不存在（已删/移动），保留 0
		}
		if _, err := stmt.Exec(info.Size(), r.id); err != nil {
			return fmt.Errorf("update email %d eml_size: %w", r.id, err)
		}
		updated++
	}
	log.Printf("[migrate] backfilled eml_size for %d emails", updated)
	return nil
}

// migrateToV16 为 QQ 邮箱应用「发件人/收件人 QQ 个人头像」：
//  1. 既有 QQ 邮件的头像从「域名企鹅 logo」改写为「发件人/收件人的 QQ 个人头像」；
//  2. 既有 QQ 账号的 avatar_url 从 Gravatar（QQ 无 gravatar，必 404）改写为 QQ 个人头像。
func migrateToV16(db *sql.DB) error {
	if err := backfillAvatarURLs(db, `from_addr LIKE '%@qq.com' OR to_addr LIKE '%@qq.com'`); err != nil {
		return err
	}
	return backfillAccountAvatars(db, `email LIKE '%@qq.com'`)
}

// backfillAccountAvatars 对满足 where 条件的账号重算 avatar_url 为「QQ 个人头像」，
// 仅在能解析出 QQ 号且原值为空/QQ 域 logo/Gravatar 占位时覆盖。
func backfillAccountAvatars(db *sql.DB, where string) error {
	rows, err := db.Query(`SELECT id, email, avatar_url FROM accounts WHERE ` + where)
	if err != nil {
		return fmt.Errorf("query accounts for avatar backfill: %w", err)
	}
	defer rows.Close()
	type acctRow struct {
		id        int64
		email     string
		avatarURL string
	}
	var updates []acctRow
	for rows.Next() {
		var r acctRow
		if err := rows.Scan(&r.id, &r.email, &r.avatarURL); err != nil {
			return fmt.Errorf("scan account for avatar backfill: %w", err)
		}
		updates = append(updates, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, r := range updates {
		u := archive.QQAvatarURL(r.email)
		if u == "" {
			continue
		}
		// 仅当原值为空、QQ 域企鹅 logo 或 gravatar 占位时才覆盖，保留用户手动设置的头像
		if r.avatarURL != "" && !strings.HasPrefix(r.avatarURL, "/api/v1/avatar/qq.com") &&
			!strings.Contains(r.avatarURL, "gravatar.com") {
			continue
		}
		if r.avatarURL != u {
			if _, err := db.Exec(`UPDATE accounts SET avatar_url=? WHERE id=?`, u, r.id); err != nil {
				return fmt.Errorf("update account %d avatar: %w", r.id, err)
			}
		}
	}
	return nil
}

// migrateToV15 对既有邮件中头像 URL 为空（sender_avatar_url/recipient_avatar_url 为 ''）
// 的邮件回填为「发件人/收件人域名 → 真实品牌 logo」（经后端代理），
// 使旧邮件也能显示真实头像，而不是回退 logo 图标。
func migrateToV15(db *sql.DB) error {
	return backfillAvatarURLs(db, `(sender_avatar_url = '' OR sender_avatar_url IS NULL) OR (recipient_avatar_url = '' OR recipient_avatar_url IS NULL)`)
}

// migrateToV5 为 contacts 表添加 phone、company、title 列（幂等）
func migrateToV5(db *sql.DB) error {
	cols := []struct {
		column    string
		statement string
	}{
		{"phone", `ALTER TABLE contacts ADD COLUMN phone TEXT DEFAULT ''`},
		{"company", `ALTER TABLE contacts ADD COLUMN company TEXT DEFAULT ''`},
		{"title", `ALTER TABLE contacts ADD COLUMN title TEXT DEFAULT ''`},
	}
	for _, c := range cols {
		exists, err := columnExists(db, "contacts", c.column)
		if err != nil {
			return err
		}
		if !exists {
			if _, err := db.Exec(c.statement); err != nil {
				return fmt.Errorf("add column %s: %w", c.column, err)
			}
		}
	}
	return nil
}

// migrateToV3 重建 emails 表，把唯一键从 (account_id, uid) 扩展为
// (account_id, uid, folder)，避免不同文件夹的 UID 互相覆盖（幂等）。
func migrateToV3(db *sql.DB) error {
	var ddl string
	if err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE type='table' AND name='emails'`).Scan(&ddl); err != nil {
		return err
	}
	if strings.Contains(ddl, "uid, folder") {
		return nil
	}
	log.Println("[migrate] rebuilding emails table with folder-aware unique index")
	// 先备份旧表，防止重建过程中数据丢失
	_, err := db.Exec("CREATE TABLE IF NOT EXISTS emails_backup AS SELECT * FROM emails")
	if err != nil {
		log.Printf("[migrate] backup emails failed: %v", err)
	}
	_, err = db.Exec(`
		ALTER TABLE emails RENAME TO emails_old;
		CREATE TABLE emails (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
			uid INTEGER NOT NULL,
			folder TEXT NOT NULL DEFAULT 'INBOX',
			subject TEXT,
			from_addr TEXT,
			to_addr TEXT,
			cc TEXT,
			date DATETIME,
			body_preview TEXT,
			is_read INTEGER NOT NULL DEFAULT 0,
			is_starred INTEGER NOT NULL DEFAULT 0,
			has_attachments INTEGER NOT NULL DEFAULT 0,
			archive_path TEXT,
			message_id TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			UNIQUE(account_id, uid, folder)
		);
	`)
	if err != nil {
		// 重建失败，尝试恢复
		db.Exec("DROP TABLE IF EXISTS emails")
		db.Exec("ALTER TABLE emails_old RENAME TO emails")
		return fmt.Errorf("create emails table: %w", err)
	}
	// 插入数据，冲突时忽略（保留已存在的行）
	_, err = db.Exec(`
		INSERT OR IGNORE INTO emails (id, account_id, uid, folder, subject, from_addr, to_addr, cc, date, body_preview, is_read, is_starred, has_attachments, archive_path, message_id, created_at)
			SELECT id, account_id, uid, folder, subject, from_addr, to_addr, cc, date, body_preview, is_read, is_starred, has_attachments, archive_path, message_id, created_at FROM emails_old;
	`)
	if err != nil {
		log.Printf("[migrate] insert emails failed: %v, data may be incomplete", err)
	}
	_, err = db.Exec("DROP TABLE emails_old")
	if err != nil {
		log.Printf("[migrate] drop emails_old failed: %v", err)
	}
	// 清理备份
	db.Exec("DROP TABLE IF EXISTS emails_backup")
	return nil
}

// migrateToV4 为 emails 表添加 from_name 列（发件人显示名）
func migrateToV4(db *sql.DB) error {
	exists, err := columnExists(db, "emails", "from_name")
	if err != nil {
		return err
	}
	if !exists {
		_, err := db.Exec(`ALTER TABLE emails ADD COLUMN from_name TEXT DEFAULT ''`)
		return err
	}
	return nil
}

// migrateToV2 为已有数据库补充 OAuth2 相关列（幂等）
func migrateToV2(db *sql.DB) error {
	cols := []struct {
		column    string
		statement string
	}{
		{"auth_method", `ALTER TABLE accounts ADD COLUMN auth_method TEXT NOT NULL DEFAULT 'password'`},
		{"provider", `ALTER TABLE accounts ADD COLUMN provider TEXT NOT NULL DEFAULT 'custom'`},
		{"oauth2_token", `ALTER TABLE accounts ADD COLUMN oauth2_token TEXT`},
	}
	for _, c := range cols {
		exists, err := columnExists(db, "accounts", c.column)
		if err != nil {
			return err
		}
		if !exists {
			if _, err := db.Exec(c.statement); err != nil {
				return fmt.Errorf("add column %s: %w", c.column, err)
			}
		}
	}
	return nil
}

func migrateToV6(db *sql.DB) error {
	exists, err := columnExists(db, "scheduled_emails", "attempts")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE scheduled_emails ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0`); err != nil {
			return fmt.Errorf("add column attempts: %w", err)
		}
	}
	return nil
}

func migrateToV7(db *sql.DB) error {
	// 创建标签表
	if _, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS tags (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			UNIQUE(name, account_id)
		)
	`); err != nil {
		return fmt.Errorf("create tags table: %w", err)
	}
	// 创建邮件-标签关联表
	if _, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS email_tags (
			email_id INTEGER NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
			tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
			PRIMARY KEY (email_id, tag_id)
		)
	`); err != nil {
		return fmt.Errorf("create email_tags table: %w", err)
	}
	// 创建索引
	for _, idx := range []string{
		`CREATE INDEX IF NOT EXISTS idx_tags_account ON tags(account_id)`,
		`CREATE INDEX IF NOT EXISTS idx_email_tags_tag ON email_tags(tag_id)`,
	} {
		if _, err := db.Exec(idx); err != nil {
			return fmt.Errorf("create index: %w", err)
		}
	}
	return nil
}

func migrateToV8(db *sql.DB) error {
	exists, err := columnExists(db, "emails", "sender_avatar_url")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE emails ADD COLUMN sender_avatar_url TEXT DEFAULT ''`); err != nil {
			return fmt.Errorf("add column sender_avatar_url: %w", err)
		}
	}
	return nil
}

func migrateToV9(db *sql.DB) error {
	exists, err := columnExists(db, "emails", "recipient_avatar_url")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE emails ADD COLUMN recipient_avatar_url TEXT DEFAULT ''`); err != nil {
			return fmt.Errorf("add column recipient_avatar_url: %w", err)
		}
	}
	return nil
}

// migrateToV10 为 emails 表增加 bcc 列（草稿/已发送邮件的密送地址），幂等。
func migrateToV10(db *sql.DB) error {
	exists, err := columnExists(db, "emails", "bcc")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE emails ADD COLUMN bcc TEXT DEFAULT ''`); err != nil {
			return fmt.Errorf("add column bcc: %w", err)
		}
	}
	return nil
}

// migrateToV11 为 accounts 表增加 avatar_url 列（账号头像，Gravatar 等），幂等。
func migrateToV11(db *sql.DB) error {
	exists, err := columnExists(db, "accounts", "avatar_url")
	if err != nil {
		return err
	}
	if !exists {
		if _, err := db.Exec(`ALTER TABLE accounts ADD COLUMN avatar_url TEXT DEFAULT ''`); err != nil {
			return fmt.Errorf("add column avatar_url: %w", err)
		}
	}
	return nil
}

// migrateToV12 回填既有邮件的发件人/收件人头像为「域名 → 真实 logo」（Google favicon）。
// 仅替换旧的 Gravatar d=retro 占位（非真实头像），保留 X-Gravatar-Hash 的个人头像。
func migrateToV12(db *sql.DB) error {
	return backfillAvatarURLs(db, `sender_avatar_url LIKE '%d=retro%' OR recipient_avatar_url LIKE '%d=retro%'`)
}

// migrateToV13 对既有邮件重新应用「域名 → 真实 logo」映射（覆盖 migrateToV12 之后新增的
// 域名映射，如 rails.com.cn → 12306.cn）。仅重算 Google favicon URL，不动个人 Gravatar。
func migrateToV13(db *sql.DB) error {
	return backfillAvatarURLs(db, `sender_avatar_url LIKE 'https://www.google.com/s2/favicons%' OR recipient_avatar_url LIKE 'https://www.google.com/s2/favicons%'`)
}

// migrateToV14 将既有的 Google favicon / Gravatar d=retro 头像 URL 改写为后端
// favicon 代理 URL（/api/v1/avatar/{domain}），使客户端无需直连第三方服务。
func migrateToV14(db *sql.DB) error {
	return backfillAvatarURLs(db, `sender_avatar_url LIKE 'https://www.google.com/s2/favicons%' OR recipient_avatar_url LIKE 'https://www.google.com/s2/favicons%' OR sender_avatar_url LIKE '%d=retro%' OR recipient_avatar_url LIKE '%d=retro%'`)
}

// backfillAvatarURLs 对满足 where 条件的邮件重算发件人/收件人头像为「域名 → 真实 logo」。
// 重算结果非空时才覆盖，无法解析域名时保留原值。
func backfillAvatarURLs(db *sql.DB, where string) error {
	rows, err := db.Query(`SELECT id, from_addr, to_addr, sender_avatar_url, recipient_avatar_url FROM emails WHERE ` + where)
	if err != nil {
		return fmt.Errorf("query emails for avatar backfill: %w", err)
	}
	defer rows.Close()

	type avatarRow struct {
		id           int64
		fromAddr     string
		toAddr       string
		senderURL    string
		recipientURL string
	}
	var updates []avatarRow
	for rows.Next() {
		var r avatarRow
		if err := rows.Scan(&r.id, &r.fromAddr, &r.toAddr, &r.senderURL, &r.recipientURL); err != nil {
			return fmt.Errorf("scan email for avatar backfill: %w", err)
		}
		updates = append(updates, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	for _, r := range updates {
		newSender, newRecipient := r.senderURL, r.recipientURL
		if u := archive.SenderAvatarURL(r.fromAddr); u != "" {
			newSender = u
		}
		first := r.toAddr
		if i := strings.Index(first, ","); i >= 0 {
			first = first[:i]
		}
		if u := archive.SenderAvatarURL(strings.TrimSpace(first)); u != "" {
			newRecipient = u
		}
		if newSender != r.senderURL || newRecipient != r.recipientURL {
			if _, err := db.Exec(`UPDATE emails SET sender_avatar_url=?, recipient_avatar_url=? WHERE id=?`, newSender, newRecipient, r.id); err != nil {
				return fmt.Errorf("update email %d avatar: %w", r.id, err)
			}
		}
	}
	return nil
}

func addIndexes(db *sql.DB) error {
	indexes := []string{
		`CREATE INDEX IF NOT EXISTS idx_emails_is_read ON emails(account_id, is_read)`,
		// 全局未读计数（统一视图/仪表盘 stats 的 unread 子查询）只按 is_read 过滤、不带 account_id，
		// 上述 account_id 前导列的索引用不上，会退化为全表扫描。is_read=0 通常是少数行，走该索引高效。
		`CREATE INDEX IF NOT EXISTS idx_emails_read ON emails(is_read)`,
		`CREATE INDEX IF NOT EXISTS idx_emails_is_starred ON emails(account_id, is_starred)`,
		`CREATE INDEX IF NOT EXISTS idx_emails_folder ON emails(account_id, folder, date DESC)`,
		// 全局（跨账号）索引：统一视图 ListAll/Count 的 WHERE 只按 folder（或仅按 date）过滤、
		// 不带 account_id，因此上述以 account_id 为前导列的索引用不上，会退化为全表扫描+排序。
		// 实测 12 万封时，切换收件箱/发件箱/垃圾箱等文件夹的列表查询由 ~27ms 降至 ~0.07ms（约 380 倍）。
		`CREATE INDEX IF NOT EXISTS idx_emails_folder_date ON emails(folder, date DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_emails_date ON emails(date DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_scheduled_send_at ON scheduled_emails(status, send_at)`,
		`CREATE INDEX IF NOT EXISTS idx_contacts_account ON contacts(account_id)`,
		`CREATE INDEX IF NOT EXISTS idx_attachments_email ON attachments(email_id)`,
	}
	for _, idx := range indexes {
		if _, err := db.Exec(idx); err != nil {
			return err
		}
	}
	return nil
}
