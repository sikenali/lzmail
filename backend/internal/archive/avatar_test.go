package archive

import "testing"

func TestQQAvatarURL(t *testing.T) {
	cases := []struct {
		email string
		want  string
	}{
		{"317773597@qq.com", "/api/v1/qq-avatar/317773597"},
		{"10000@qq.com", "/api/v1/qq-avatar/10000"},
		{" 317773597@qq.com ", "/api/v1/qq-avatar/317773597"},
		{"<317773597@qq.com>", "/api/v1/qq-avatar/317773597"},
		// 非 qq.com / 非纯数字 QQ 号 → 空（回退域名 logo）
		{"foo@qq.com", ""},
		{"no-reply@spaceship.com", ""},
		{"a@b@qq.com", ""},
		{"", ""},
		{"plainstring", ""},
	}
	for _, c := range cases {
		if got := QQAvatarURL(c.email); got != c.want {
			t.Errorf("QQAvatarURL(%q) = %q, want %q", c.email, got, c.want)
		}
	}
}

func TestSenderAvatarURL(t *testing.T) {
	cases := []struct {
		email string
		want  string
	}{
		// QQ 邮箱优先 QQ 个人头像
		{"317773597@qq.com", "/api/v1/qq-avatar/317773597"},
		// 其他域名回退真实品牌 logo
		{"no-reply@spaceship.com", "/api/v1/avatar/spaceship.com"},
		{"support@12306.cn", "/api/v1/avatar/12306.cn"},
		{"", ""},
	}
	for _, c := range cases {
		if got := SenderAvatarURL(c.email); got != c.want {
			t.Errorf("SenderAvatarURL(%q) = %q, want %q", c.email, got, c.want)
		}
	}
}
