package api

import (
	"net/http"
	"testing"
	"time"
)

// 失败结果必须短缓存（自愈），不能与成功共用 24h TTL，
// 否则一次瞬时源站故障会把头像锁死为 404 首字回退一整天。
func TestAvatarEntryTTL(t *testing.T) {
	ok := avatarEntry{status: http.StatusOK, fetchedAt: time.Now()}
	if got := avatarEntryTTL(ok); got != avatarCacheTTL {
		t.Fatalf("success TTL = %v, want %v", got, avatarCacheTTL)
	}

	fail := avatarEntry{status: http.StatusNotFound, fetchedAt: time.Now()}
	if got := avatarEntryTTL(fail); got != avatarCacheFailTTL {
		t.Fatalf("failure TTL = %v, want %v", got, avatarCacheFailTTL)
	}
	if avatarEntryTTL(fail) >= avatarEntryTTL(ok) {
		t.Fatalf("failure TTL (%v) must be shorter than success TTL (%v)", avatarEntryTTL(fail), avatarEntryTTL(ok))
	}
}
