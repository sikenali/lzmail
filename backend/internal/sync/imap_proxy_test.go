package sync

import (
	"testing"

	"github.com/lzmail/backend/internal/models"
)

func clearProxyEnv(t *testing.T) {
	t.Helper()
	for _, k := range []string{"http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY", "no_proxy", "NO_PROXY"} {
		t.Setenv(k, "")
	}
}

func TestGetProxyURL(t *testing.T) {
	clearProxyEnv(t)

	// 未设置任何代理 → nil
	if u := getProxyURL(); u != nil {
		t.Fatalf("empty env: got %v, want nil", u)
	}

	// 仅 all_proxy（小写）→ 应读到（平台常注入 ALL_PROXY）
	t.Setenv("all_proxy", "socks5://127.0.0.1:1080")
	u := getProxyURL()
	if u == nil {
		t.Fatal("all_proxy set: got nil, want URL")
	}
	if u.Scheme != "socks5" || u.Host != "127.0.0.1:1080" {
		t.Fatalf("all_proxy: got %v", u)
	}

	// http_proxy 优先于 all_proxy
	t.Setenv("http_proxy", "http://proxy.local:3128")
	u = getProxyURL()
	if u == nil || u.Scheme != "http" || u.Host != "proxy.local:3128" {
		t.Fatalf("http_proxy priority: got %v", u)
	}

	// HTTPS_PROXY 大写
	clearProxyEnv(t)
	t.Setenv("HTTPS_PROXY", "http://h.local:8443")
	u = getProxyURL()
	if u == nil || u.Host != "h.local:8443" {
		t.Fatalf("HTTPS_PROXY: got %v", u)
	}

	// ALL_PROXY 大写兜底
	clearProxyEnv(t)
	t.Setenv("ALL_PROXY", "socks5h://s.local:1080")
	u = getProxyURL()
	if u == nil || u.Scheme != "socks5h" || u.Host != "s.local:1080" {
		t.Fatalf("ALL_PROXY: got %v", u)
	}
}

func TestDialThroughSOCKS5NoPanic(t *testing.T) {
	// 连接一个不可达的 SOCKS5 代理（127.0.0.1:1 通常拒连），
	// 关键回归：旧实现 dialer.(net.Conn) 会 panic；新实现 dialer.Dial 返回错误。
	acc := &models.Account{IMAPHost: "imap.example.com", IMAPPort: 993, Username: "u", Password: "p"}
	_, err := dialThroughSOCKS5("127.0.0.1:1", "imap.example.com:993", acc)
	if err == nil {
		t.Fatal("unreachable socks5 proxy: want error, got nil")
	}
	t.Logf("got expected error: %v", err)
}

func TestShouldBypassProxy(t *testing.T) {
	clearProxyEnv(t)

	// 未设置 no_proxy → 不绕过
	if shouldBypassProxy("imap.gmail.com:993") {
		t.Fatal("no no_proxy: should not bypass")
	}

	// * 全部绕过
	t.Setenv("no_proxy", "*")
	if !shouldBypassProxy("imap.gmail.com:993") {
		t.Fatal("no_proxy=*: should bypass")
	}

	// 精确 host（含端口剥离）
	clearProxyEnv(t)
	t.Setenv("no_proxy", "127.0.0.1,localhost")
	if !shouldBypassProxy("127.0.0.1:143") {
		t.Fatal("127.0.0.1:143 should bypass")
	}
	if !shouldBypassProxy("localhost:993") {
		t.Fatal("localhost:993 should bypass")
	}
	if shouldBypassProxy("imap.gmail.com:993") {
		t.Fatal("imap.gmail.com should not bypass")
	}

	// host:port 条目
	clearProxyEnv(t)
	t.Setenv("no_proxy", "imap.gmail.com:993")
	if !shouldBypassProxy("imap.gmail.com:993") {
		t.Fatal("host:port exact should bypass")
	}
	if shouldBypassProxy("imap.gmail.com:143") {
		t.Fatal("different port should not bypass")
	}

	// 域名后缀 .example.com 匹配子域
	clearProxyEnv(t)
	t.Setenv("NO_PROXY", ".example.com")
	if !shouldBypassProxy("mail.example.com:993") {
		t.Fatal("mail.example.com should bypass via .example.com")
	}
	if !shouldBypassProxy("example.com:993") {
		t.Fatal("example.com should bypass via .example.com")
	}
	if shouldBypassProxy("example.org:993") {
		t.Fatal("example.org should not bypass")
	}

	// 裸域名匹配自身与子域
	clearProxyEnv(t)
	t.Setenv("no_proxy", "internal.lan")
	if !shouldBypassProxy("internal.lan:143") {
		t.Fatal("internal.lan exact should bypass")
	}
	if !shouldBypassProxy("host.internal.lan:143") {
		t.Fatal("host.internal.lan subdomain should bypass")
	}
	if shouldBypassProxy("other.lan:143") {
		t.Fatal("other.lan should not bypass")
	}

	// IPv6 带方括号
	clearProxyEnv(t)
	t.Setenv("no_proxy", "::1")
	if !shouldBypassProxy("[::1]:993") {
		t.Fatal("IPv6 ::1 should bypass")
	}
}
