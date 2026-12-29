package api

import (
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

// favicon 代理：浏览器只请求应用自身 /api/v1/avatar/{domain}，
// 由后端依次从多个源抓取真实 logo 并缓存。这样即使客户端/部署网络无法直连
// www.google.com（如国内网络屏蔽 Google），也能显示真实发件人 logo。
const avatarCacheTTL = 24 * time.Hour

// avatarCacheFailTTL 失败的缓存时长。此前失败与成功共用 24h TTL：
// 一旦某次抓取瞬时失败（源站抽风/网络抖动），404 会被缓存一整天，
// 即使源站很快恢复也一直回退首字（如 12306@rails.com.cn 的头像）。
// 失败只短缓存，几分钟后自动重试，瞬时故障自愈。
const avatarCacheFailTTL = 5 * time.Minute

// avatarEntryTTL 返回缓存条目有效期：成功 24h，失败短缓存以便快速自愈。
func avatarEntryTTL(e avatarEntry) time.Duration {
	if e.status == http.StatusOK {
		return avatarCacheTTL
	}
	return avatarCacheFailTTL
}

var (
	avatarMu    sync.Mutex
	avatarCache = map[string]avatarEntry{}
)

type avatarEntry struct {
	data        []byte
	contentType string
	status      int
	fetchedAt   time.Time
}

var avatarClient = &http.Client{Timeout: 6 * time.Second}

// 仅允许合法域名（字母数字、点、连字符，且至少一个点，非 IP），防止异常输入。
var domainRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)

// handleAvatar 处理 GET /api/v1/avatar/{domain}。
func handleAvatar(w http.ResponseWriter, r *http.Request) {
	domain := strings.ToLower(strings.TrimSpace(r.PathValue("domain")))
	if len(domain) > 253 || !domainRe.MatchString(domain) || net.ParseIP(domain) != nil {
		http.Error(w, "bad domain", http.StatusBadRequest)
		return
	}

	avatarMu.Lock()
	entry, ok := avatarCache[domain]
	avatarMu.Unlock()
	if !ok || time.Since(entry.fetchedAt) > avatarEntryTTL(entry) {
		entry = fetchAvatar(domain)
		avatarMu.Lock()
		avatarCache[domain] = entry
		avatarMu.Unlock()
	}

	if entry.status != http.StatusOK {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", entry.contentType)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(entry.data)
}

// fetchAvatar 依次尝试多个 favicon 源，返回第一个成功的真实 logo（含缓存条目）。
// 跳过 SVG 响应：favicon.im / unavatar.io 对无 logo 域名返回 SVG 占位图标（如灰底"f"），
// 真实品牌 logo 为 PNG/ICO/JPG。全部为占位/失败时返回 404，前端回退为首字。
//
// 对「仅发件、无独立网站」的子域名（如 email.meta.com / mail.d.qq.com），
// 子域名取不到真实 logo 时，向上回退到父域名（meta.com / qq.com）再试，
// 以显示主站的真实品牌 logo；父域名也无 logo（如滴滴 mailgate.xiaojukeji.com、
// 诺诺发票 info.nuonuo.com 的父域无 logo）则保持回退首字。
func fetchAvatar(domain string) avatarEntry {
	for d := domain; ; {
		if entry, ok := fetchAvatarDirect(d); ok {
			return entry
		}
		// 去掉最左侧一级，直到只剩两级（如 meta.com / qq.com）为止，避免回退到 .com/.cn。
		parts := strings.Split(d, ".")
		if len(parts) <= 2 {
			break
		}
		d = strings.Join(parts[1:], ".")
	}
	return avatarEntry{status: http.StatusNotFound, fetchedAt: time.Now()}
}

// fetchAvatarDirect 仅从多个 favicon 源尝试指定域名，跳过 SVG 占位与 text/* 错误页。
// favicon.im 会对部分域名（经 CDN 重定向，如 spaceship.com → a.favicon.im）
// 因 Go 客户端 TLS 指纹被 403，故加 DuckDuckGo 源兜底（Go+国内网络均可达，真实 logo 返回 200）。
// 最后尝试域名自身 /favicon.ico（如 126.com 未收录进第三方索引但官网有真实 logo）。
func fetchAvatarDirect(domain string) (avatarEntry, bool) {
	sources := []struct {
		u  string
		ct string
	}{
		{"https://favicon.im/" + domain, "image/vnd.microsoft.icon"},
		{"https://unavatar.io/" + domain, "image/png"},
		{"https://icons.duckduckgo.com/ip3/" + domain + ".ico", "image/vnd.microsoft.icon"},
		{"https://" + domain + "/favicon.ico", "image/vnd.microsoft.icon"},
	}
	for _, src := range sources {
		resp, err := avatarClient.Get(src.u)
		if err != nil {
			continue
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		if readErr != nil || resp.StatusCode != http.StatusOK || len(body) == 0 {
			continue
		}
		ct := resp.Header.Get("Content-Type")
		// HTML/纯文本 = 登录页/404 页等错误响应，跳过而非当作图片
		if strings.HasPrefix(ct, "text/") {
			continue
		}
		if ct == "" || !strings.Contains(ct, "/") {
			ct = src.ct
		}
		// SVG = 占位图标，视为无真实 logo
		if strings.Contains(strings.ToLower(ct), "svg") {
			continue
		}
		return avatarEntry{data: body, contentType: ct, status: http.StatusOK, fetchedAt: time.Now()}, true
	}
	return avatarEntry{}, false
}

// qqNumRe 校验 QQ 号（纯数字，4~12 位）。
var qqNumRe = regexp.MustCompile(`^[0-9]{4,12}$`)

// handleQQAvatar 处理 GET /api/v1/qq-avatar/{qqnum}。
// QQ 邮箱（如 317773597@qq.com）的 local part 即 QQ 号，头像取自 q1.qlogo.cn（腾讯 CDN），
// 经后端代理同源返回并缓存，避免客户端直连第三方。无头像时 QQ 会返回默认占位图，
// 仍按 200 返回（QQ 默认头像优于回退 logo 图标）。
func handleQQAvatar(w http.ResponseWriter, r *http.Request) {
	qqnum := strings.TrimSpace(r.PathValue("qqnum"))
	if !qqNumRe.MatchString(qqnum) {
		http.Error(w, "bad qq number", http.StatusBadRequest)
		return
	}
	cacheKey := "qq:" + qqnum
	avatarMu.Lock()
	entry, ok := avatarCache[cacheKey]
	avatarMu.Unlock()
	if !ok || time.Since(entry.fetchedAt) > avatarEntryTTL(entry) {
		entry = fetchQQAvatar(qqnum)
		avatarMu.Lock()
		avatarCache[cacheKey] = entry
		avatarMu.Unlock()
	}
	if entry.status != http.StatusOK {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", entry.contentType)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(entry.data)
}

// fetchQQAvatar 从 q1.qlogo.cn 抓取指定 QQ 号的个人头像。
func fetchQQAvatar(qqnum string) avatarEntry {
	u := "https://q1.qlogo.cn/g?b=qq&nk=" + qqnum + "&s=640"
	resp, err := avatarClient.Get(u)
	if err != nil {
		return avatarEntry{status: http.StatusNotFound, fetchedAt: time.Now()}
	}
	body, readErr := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	resp.Body.Close()
	if readErr != nil || resp.StatusCode != http.StatusOK || len(body) == 0 {
		return avatarEntry{status: http.StatusNotFound, fetchedAt: time.Now()}
	}
	ct := resp.Header.Get("Content-Type")
	if ct == "" || strings.HasPrefix(ct, "text/") || !strings.Contains(ct, "/") {
		ct = "image/jpeg"
	}
	return avatarEntry{data: body, contentType: ct, status: http.StatusOK, fetchedAt: time.Now()}
}
