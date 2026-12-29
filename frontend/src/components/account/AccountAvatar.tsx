'use client'
import { useState } from 'react'
import type { Account } from '@/types'
import { cacheBustedAvatar } from '@/lib/avatar'

// 账号头像：优先账号真实头像（avatar_url），失败/没有则用账号邮箱域名的
// 品牌 logo（经后端代理 /api/v1/avatar/{domain}，同源可靠），再失败回退默认应用 Logo。
export function AccountAvatar({
  account,
  size = 32,
  radius = '50%',
}: {
  account: Account
  size?: number
  radius?: string
}) {
  const domain = (account.email || '').split('@')[1]?.trim()
  const domainLogoUrl = domain ? cacheBustedAvatar(`/api/v1/avatar/${domain}`) : ''
  // 候选真实头像源（已滤空）：账号真实头像 → 域名品牌 logo；全部失败/无候选 → 默认应用 Logo。
  // 用候选列表而非固定 stage 映射，避免「有 avatar_url 但无域名」时落到空 src 渲染空白。
  const candidates = [account.avatar_url, domainLogoUrl].filter(Boolean)
  const [stage, setStage] = useState(0)
  const showLogo = stage >= candidates.length
  const src = showLogo ? '' : candidates[stage]

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        flexShrink: 0,
        // 头像加载失败/无头像时用中性底色衬托 Logo，避免与品牌色撞色
        backgroundColor: showLogo ? 'var(--color-bg-secondary)' : (account.brand_color || 'var(--color-bg-secondary)'),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {showLogo ? (
        <img
          src="/logo.png"
          alt={account.name || account.email}
          style={{
            width: '72%',
            height: '72%',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      ) : (
        <img
          src={src}
          alt={account.name || account.email}
          onError={() => setStage(s => s + 1)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      )}
    </div>
  )
}
