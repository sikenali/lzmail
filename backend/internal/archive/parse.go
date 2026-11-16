package archive

import (
	"bytes"
	"crypto/md5"
	"encoding/base64"
	"fmt"
	"html"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"net/textproto"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/simplifiedchinese"
)

// Attachment 是邮件中提取出的附件
type Attachment struct {
	Filename string
	MimeType string
	Size     int64
	Content  []byte
}

// InlineImage 是邮件中内嵌的图片资源
type InlineImage struct {
	ContentID string
	MimeType  string
	Content   []byte
}
// Parsed 是从 RFC822 原始邮件解析出的正文与附件信息
type Parsed struct {
	Preview        string
	Date           time.Time
	HasAttachments bool
	Attachments    []Attachment
	InlineImages   map[string]InlineImage // ContentID -> InlineImage
	SenderAvatarID int64                  // 发件人头像图片的 attachments.id，0 表示无头像
	SenderAvatarURL     string // 发件人头像 URL（gravatar 等）
	RecipientAvatarURL  string // 收件人头像 URL（gravatar 等，取第一个收件人）
}

var htmlTagRe = regexp.MustCompile(`(?i)<(script|style)[^>]*>.*?</(script|style)>|<[^>]+>`)

// Parse 解析 RFC822 原始邮件，提取正文预览与附件。
func Parse(raw []byte, senderEmail string) (*Parsed, error) {
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}

	p := &Parsed{Date: time.Now().UTC(), InlineImages: make(map[string]InlineImage)}
	if d, err := msg.Header.Date(); err == nil {
		p.Date = d
	}

	// 提取发件人头像 URL
	p.SenderAvatarURL = extractSenderAvatar(mail.Header(msg.Header), senderEmail)

	// 提取收件人头像（取第一个 To 地址）
	if recipients, _ := msg.Header.AddressList("To"); len(recipients) > 0 {
		p.RecipientAvatarURL = extractSenderAvatar(mail.Header(msg.Header), recipients[0].Address)
	}

	var plainParts, htmlParts []string

	var walk func(r io.Reader, header map[string][]string, contentType, boundary string) error
	walk = func(r io.Reader, header map[string][]string, contentType, boundary string) error {
		if strings.HasPrefix(contentType, "multipart/") && boundary != "" {
			mr := multipart.NewReader(r, boundary)
			for {
				part, err := mr.NextPart()
				if err == io.EOF {
					break
				}
				if err != nil {
					return err
				}
				ct := part.Header.Get("Content-Type")
				mediaType, params, perr := mime.ParseMediaType(ct)
				if perr != nil {
					mediaType = ct
					params = map[string]string{}
				}
				partBytes, err := io.ReadAll(part)
				if err != nil {
					continue
				}

				if strings.HasPrefix(mediaType, "multipart/") {
					if err := walk(bytes.NewReader(partBytes), part.Header, mediaType, params["boundary"]); err != nil {
						return err
					}
					continue
				}

				disp := part.Header.Get("Content-Disposition")
				_, dispParams, _ := mime.ParseMediaType(disp)
				isAttachment := strings.EqualFold(strings.SplitN(disp, ";", 2)[0], "attachment")

					if isAttachment || isBinaryPart(mediaType) {
					wd := mime.WordDecoder{}
					filename, _ := wd.DecodeHeader(dispParams["filename"])
					if filename == "" {
						filename = params["name"]
					}
					if filename == "" {
						filename = "attachment"
					}
					// 尝试解码非RFC 2047编码的GBK文件名（部分旧邮件客户端使用）
					if filename != "attachment" && !isValidUTF8(filename) {
						if decoded, err := simplifiedchinese.GBK.NewDecoder().Bytes([]byte(filename)); err == nil {
							filename = string(decoded)
						}
					}
					content := decodePart(part.Header.Get("Content-Transfer-Encoding"), "", partBytes)
					p.Attachments = append(p.Attachments, Attachment{
						Filename: filename,
						MimeType: mediaType,
						Size:     int64(len(content)),
						Content:  content,
					})
					p.HasAttachments = true
					continue
				}

				// 收集内嵌图片（有 Content-ID 且非 attachment）
				if contentID := part.Header.Get("Content-ID"); contentID != "" && isBinaryPart(mediaType) {
					contentID = strings.Trim(contentID, "<>")
					if contentID != "" {
						imageContent := decodePart(part.Header.Get("Content-Transfer-Encoding"), "", partBytes)
						p.InlineImages[contentID] = InlineImage{
							ContentID: contentID,
							MimeType:  mediaType,
							Content:   imageContent,
						}
					}
					continue
				}

				text := decodePart(part.Header.Get("Content-Transfer-Encoding"), params["charset"], partBytes)
				switch {
				case mediaType == "text/plain":
					plainParts = append(plainParts, string(text))
				case mediaType == "text/html":
					htmlParts = append(htmlParts, string(text))
				}
			}
			return nil
		}

		// 非 multipart：整体作为正文
		data, _ := io.ReadAll(r)
		partMedia, partParams, _ := mime.ParseMediaType(contentType)
		text := decodePart(textproto.MIMEHeader(header).Get("Content-Transfer-Encoding"), partParams["charset"], data)
		switch {
		case strings.HasPrefix(partMedia, "text/plain"):
			plainParts = append(plainParts, string(text))
		case strings.HasPrefix(partMedia, "text/html"):
			htmlParts = append(htmlParts, string(text))
		default:
			plainParts = append(plainParts, string(text))
		}
		return nil
	}

	contentType, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if err != nil {
		contentType = "text/plain"
		params = map[string]string{}
	}
	if err := walk(msg.Body, msg.Header, contentType, params["boundary"]); err != nil {
		return nil, err
	}

	p.Preview = buildPreview(plainParts, htmlParts)
	return p, nil
}

// isBinaryPart 判断非文本的独立部分（如 pdf、图片、压缩包等）是否应作为附件保存
func isBinaryPart(mediaType string) bool {
	if mediaType == "" {
		return false
	}
	if strings.HasPrefix(mediaType, "text/") || strings.HasPrefix(mediaType, "multipart/") || strings.HasPrefix(mediaType, "message/") {
		return false
	}
	return true
}

func decodePart(encoding, charset string, data []byte) []byte {
	var raw []byte
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "base64":
		dst := make([]byte, base64.StdEncoding.DecodedLen(len(data)))
		n, err := base64.StdEncoding.Decode(dst, data)
		if err != nil {
			raw = data
		} else {
			raw = dst[:n]
		}
	case "quoted-printable":
		r := quotedprintable.NewReader(bytes.NewReader(data))
		decoded, err := io.ReadAll(r)
		if err != nil {
			raw = data
		} else {
			raw = decoded
		}
	default:
		raw = data
	}

	out, err := charsetToUTF8(charset, raw)
	if err != nil {
		return raw
	}
	return out
}

func charsetToUTF8(charset string, data []byte) ([]byte, error) {
	cs := strings.ToLower(strings.TrimSpace(charset))
	switch {
	case cs == "gbk" || cs == "gb2312" || cs == "gb18030" || cs == "gb_2312-80":
		return simplifiedchinese.GBK.NewDecoder().Bytes(data)
	case cs == "iso-2022-jp":
		return japanese.ISO2022JP.NewDecoder().Bytes(data)
	case cs == "shift_jis" || cs == "sjis":
		return japanese.ShiftJIS.NewDecoder().Bytes(data)
	case cs == "euc-jp":
		return japanese.EUCJP.NewDecoder().Bytes(data)
	case cs == "big5":
		// 未内置 big5 解码器，保持原字节
		return nil, fmt.Errorf("unsupported charset %q", charset)
	default:
		return data, nil
	}
}

func buildPreview(plainParts, htmlParts []string) string {
	var raw string
	if len(plainParts) > 0 {
		for _, p := range plainParts {
			if strings.TrimSpace(p) != "" {
				raw = p
				break
			}
		}
	}
	if raw == "" && len(htmlParts) > 0 {
		for _, p := range htmlParts {
			if strings.TrimSpace(p) != "" {
				raw = htmlTagRe.ReplaceAllString(p, " ")
				raw = html.UnescapeString(raw)
				break
			}
		}
	}
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	// 折叠空白并截断
	fields := strings.FieldsFunc(strings.TrimSpace(raw), func(r rune) bool {
		return unicode.IsSpace(r)
	})
	joined := strings.Join(fields, " ")
	runes := []rune(joined)
	if len(runes) > 300 {
		joined = string(runes[:300]) + "…"
	}
	return joined
}

// SaveAttachment 保存单个附件到 account/YYYY/MM 目录，返回相对 data 根的存储路径。
func (w *Writer) SaveAttachment(accountID int64, uid uint32, index int, filename string, content []byte) (string, error) {
	dir := filepath.Join(w.baseDir, fmt.Sprintf("%d", accountID), "attachments")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	ext := filepath.Ext(string(filename))
	name := fmt.Sprintf("%d_%d_%d%s", uid, index, time.Now().UnixNano(), sanitizeExt(ext))
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, content, 0644); err != nil {
		return "", err
	}
	return path, nil
}

func sanitizeExt(ext string) string {
	if ext == "" {
		return ""
	}
	var sb strings.Builder
	for _, r := range ext {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' {
			sb.WriteRune(r)
		}
	}
	if sb.Len() > 0 {
		return "." + sb.String()
	}
	return ""
}

// isValidUTF8 检查字符串是否是有效的UTF-8
func isValidUTF8(s string) bool {
	for i := 0; i < len(s); {
		r := rune(s[i])
		switch {
		case r < 0x80:
			i++
		case r < 0xC0:
			return false
		case r < 0xE0:
			i += 2
		case r < 0xF0:
			i += 3
		case r < 0xF8:
			i += 4
		default:
			return false
		}
		if i > len(s) {
			return false
		}
	}
	return true
}

// qqNumRe 校验 QQ 号（纯数字，4~12 位）。
var qqNumRe = regexp.MustCompile(`^[0-9]{4,12}$`)

// QQAvatarURL 由 qq.com 邮箱地址生成该 QQ 号的个人头像 URL（经后端代理
// /api/v1/qq-avatar/{qqnum}）。QQ 邮箱格式为 <QQ号>@qq.com，头像取自
// q1.qlogo.cn（腾讯 CDN）。非 qq.com 邮箱、或 local part 不是纯数字 QQ 号时返回空。
func QQAvatarURL(email string) string {
	if email == "" {
		return ""
	}
	at := strings.LastIndex(email, "@")
	if at < 0 || at >= len(email)-1 {
		return ""
	}
	local := strings.Trim(strings.TrimSpace(email[:at]), "\"<> ")
	domain := strings.ToLower(strings.Trim(strings.TrimSpace(email[at+1:]), "\"<> "))
	if domain != "qq.com" {
		return ""
	}
	if !qqNumRe.MatchString(local) {
		return ""
	}
	return "/api/v1/qq-avatar/" + local
}

// SenderAvatarURL 由邮箱地址生成发件人头像 URL：
// 优先 QQ 个人头像（qq.com 邮箱），否则域名真实品牌 logo（经后端代理）。
func SenderAvatarURL(email string) string {
	if u := QQAvatarURL(email); u != "" {
		return u
	}
	return domainLogoURL(email)
}

// extractSenderAvatar 提取发件人头像 URL：
//  1. 邮件头 X-Gravatar-Hash/X-Mailer-Avatar-Hash → 个人真实 Gravatar（保留）
//  2. QQ 邮箱（如 317773597@qq.com）→ 发件人 QQ 个人头像（经后端代理）
//  3. 发件人域名 → Google favicon 真实品牌 logo（滴滴等企业邮箱可显示真实 logo）
//  4. 兜底 Gravatar retro（仅当无法解析域名）
func extractSenderAvatar(header mail.Header, senderEmail string) string {
	for _, key := range []string{"X-Gravatar-Hash", "X-Mailer-Avatar-Hash"} {
		if v := header.Get(key); v != "" {
			return "https://gravatar.com/avatar/" + v + "?s=200&d=identicon"
		}
	}
	if u := QQAvatarURL(senderEmail); u != "" {
		return u
	}
	if u := domainLogoURL(senderEmail); u != "" {
		return u
	}
	if senderEmail != "" {
		h := md5.New()
		h.Write([]byte(strings.ToLower(strings.TrimSpace(senderEmail))))
		hash := fmt.Sprintf("%x", h.Sum(nil))
		return "https://gravatar.com/avatar/" + hash + "?s=200&d=retro"
	}
	return ""
}

// 部分企业使用仅发件、无网站的域名（如 12306 的 rails.com.cn），
// 将其映射到官方网站域名以获取真实 logo。
var domainLogoOverrides = map[string]string{
	"rails.com.cn": "12306.cn", // 中国铁路 12306：发件域无网站，映射到官网域名取 logo
}

// domainLogoURL 由邮箱地址生成发件人域名的真实品牌 logo URL（Google favicon 服务）。
// 无法解析出域名时返回空字符串。
func domainLogoURL(email string) string {
	if email == "" {
		return ""
	}
	at := strings.LastIndex(email, "@")
	if at < 0 || at >= len(email)-1 {
		return ""
	}
	domain := strings.TrimSpace(email[at+1:])
	// 去掉端口/路径/尖括号/引号等附加字符
	if i := strings.IndexAny(domain, ":/"); i >= 0 {
		domain = domain[:i]
	}
	domain = strings.Trim(domain, "\"<> ")
	if domain == "" {
		return ""
	}
	if mapped, ok := domainLogoOverrides[strings.ToLower(domain)]; ok {
		domain = mapped
	}
	// 后端 favicon 代理：浏览器只访问应用自身，规避客户端/部署网络无法直连
	// www.google.com（如国内网络）导致真实 logo 加载失败。
	return "/api/v1/avatar/" + domain
}

// DomainLogoURL 导出供 store 迁移回填旧邮件头像使用。
func DomainLogoURL(email string) string {
	return domainLogoURL(email)
}

// extractRecipientAvatar 从邮件头部提取收件人头像 URL（Gravatar），取第一个 To 地址。
func extractRecipientAvatar(header mail.Header, recipientEmail string) string {
	return extractSenderAvatar(header, recipientEmail)
}
