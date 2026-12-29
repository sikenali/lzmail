package providers

import (
	"crypto/md5"
	"fmt"
	"strings"

	"github.com/lzmail/backend/internal/archive"
	"github.com/lzmail/backend/internal/models"
	"github.com/lzmail/backend/internal/oauth2"
)

// ProviderSettings 服务商预设的 IMAP/SMTP 端点
type ProviderSettings struct {
	IMAPHost string
	IMAPPort int
	SMTPHost string
	SMTPPort int
	UseTLS   bool
}

var providerDefaults = map[oauth2.Provider]ProviderSettings{
	oauth2.ProviderGmail: {
		IMAPHost: "imap.gmail.com",
		IMAPPort: 993,
		SMTPHost: "smtp.gmail.com",
		SMTPPort: 587,
	},
	oauth2.ProviderOutlook: {
		IMAPHost: "outlook.office365.com",
		IMAPPort: 993,
		SMTPHost: "smtp.office365.com",
		SMTPPort: 587,
	},
}

// Defaults 返回服务商预设端点；未知服务商返回空结构
func Defaults(provider oauth2.Provider) (ProviderSettings, bool) {
	s, ok := providerDefaults[provider]
	return s, ok
}

// providerBrandColor 根据服务商返回品牌色；key 同时用于邮箱域名子串的兜底匹配
var providerBrandColor = map[string]string{
	"gmail":      "#ea4335",
	"outlook":    "#0078d4",
	"hotmail":    "#0078d4",
	"qq":         "#12b7f5",
	"netease":    "#e53e3e",
	"netease126": "#e53e3e",
	"netease163": "#e53e3e",
	"163":        "#e53e3e",
	"126":        "#e53e3e",
	"yeah.net":   "#e53e3e",
	"icloud":     "#7c9a5f",
	"yahoo":      "#721c90",
}

// ApplyDefaults 若账号未填写 IMAP/SMTP 主机或品牌色，则填入服务商预设
func ApplyDefaults(a *models.Account) {
	provider := strings.ToLower(a.Provider)
	// 自动填充品牌色（优先用邮箱域名推断，其次用显式 provider）
	if a.BrandColor == "" {
		if color, ok := providerBrandColor[provider]; ok {
			a.BrandColor = color
		} else {
			// 从邮箱域名推断
			if domain := extractDomain(a.Email); domain != "" {
				for key, color := range providerBrandColor {
					if strings.Contains(domain, key) {
						a.BrandColor = color
						break
					}
				}
			}
		}
	}
	// 账号头像：有则保留（已同步），没有则按邮箱推断：
	// QQ 邮箱用 QQ 个人头像（如用户自己的猫头像），其他邮箱用 Gravatar 作为默认头像。
	if a.AvatarURL == "" {
		if u := archive.QQAvatarURL(a.Email); u != "" {
			a.AvatarURL = u
		} else {
			a.AvatarURL = gravatarURL(a.Email)
		}
	}
	if a.IsOAuth2() {
		p := oauth2.Provider(provider)
		defaults, ok := Defaults(p)
		if !ok {
			return
		}
		if a.IMAPHost == "" {
			a.IMAPHost = defaults.IMAPHost
			a.IMAPPort = defaults.IMAPPort
		}
		if a.SMTPHost == "" {
			a.SMTPHost = defaults.SMTPHost
			a.SMTPPort = defaults.SMTPPort
		}
	}
}

func extractDomain(email string) string {
	for i := len(email) - 1; i >= 0; i-- {
		if email[i] == '@' {
			return email[i+1:]
		}
	}
	return ""
}

// gravatarURL 由邮箱生成 Gravatar 头像 URL；d=404 表示无头像时返回 404，
// 由前端在加载失败时回退为应用 Logo。
func gravatarURL(email string) string {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return ""
	}
	h := md5.New()
	h.Write([]byte(email))
	hash := fmt.Sprintf("%x", h.Sum(nil))
	return "https://gravatar.com/avatar/" + hash + "?s=200&d=404"
}
