// 头像缓存版本：每次发布随版本自增，强制浏览器重新拉取真实 logo，
// 避免旧的/破损的头像图标（旧 chunk 或旧图片缓存）一直残留在界面上。
export const AVATAR_CACHE_VERSION = '1.3.10'

// 给后端头像代理 URL 追加缓存版本参数，使浏览器每次升级后重新获取头像。
// 仅对 /api/v1/avatar/ 与 /api/v1/qq-avatar/ 开头的同源代理 URL 追加；
// 第三方头像（Gravatar 等）原样返回。
export function cacheBustedAvatar(url?: string | null): string {
  if (!url) return ''
  if (url.startsWith('/api/v1/avatar/') || url.startsWith('/api/v1/qq-avatar/')) {
    const sep = url.includes('?') ? '&' : '?'
    return `${url}${sep}v=${AVATAR_CACHE_VERSION}`
  }
  return url
}
