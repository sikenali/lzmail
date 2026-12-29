'use client'
import { useState } from 'react'
import { cacheBustedAvatar } from '@/lib/avatar'

// 取名字首字：中文取首个汉字，英文取首字母大写，其余取首个字符。
export function firstChar(name?: string): string {
  const s = (name || '').trim()
  if (!s) return '?'
  return s[0].toUpperCase()
}

// 邮件发件人/收件人头像：有真实头像 URL 则显示图片；没有或加载失败时
// 回退为「首字圆形」（中文首字 / 英文首字母）。
export function EmailAvatar({
  url,
  name,
  brandColor,
  size,
  rounded = true,
}: {
  url?: string
  name?: string
  brandColor?: string
  size: number | string
  rounded?: boolean
}) {
  const [failed, setFailed] = useState(false)
  // 头像 URL 变化时重置失败标记：正文详情面板会跨邮件复用同一个
  // EmailAvatar 实例，若某个发件人头像加载失败（如无 logo → 代理 404），
  // 不重置会让后续所有邮件都永久停留在首字回退，即使其头像真实可用。
  const [prevUrl, setPrevUrl] = useState(url)
  if (prevUrl !== url) {
    setPrevUrl(url)
    setFailed(false)
  }
  const color = brandColor && brandColor.startsWith('#') ? brandColor : '#00D4AA'
  const px = typeof size === 'number' ? `${size}px` : size
  const radiusClass = rounded ? 'rounded-full' : 'rounded-[8px]'
  const fontSize = typeof size === 'number' ? Math.max(11, Math.round(size * 0.42)) : '14px'
  const src = cacheBustedAvatar(url)

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        className={`${radiusClass} shrink-0 object-cover`}
        style={{ width: px, height: px }}
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <div
      className={`${radiusClass} shrink-0 flex items-center justify-center font-semibold`}
      style={{
        width: px,
        height: px,
        backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
        color,
        fontSize,
        boxShadow: `inset 0 0 0 0.6px color-mix(in srgb, ${color} 28%, transparent)`,
      }}
    >
      {firstChar(name)}
    </div>
  )
}
