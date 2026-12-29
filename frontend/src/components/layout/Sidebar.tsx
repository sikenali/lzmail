'use client'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useState, useCallback, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { api } from '@/lib/api'
import { useSSE } from '@/hooks/useSSE'
import { useSettings } from '@/hooks/useSettings'
import { AccountAvatar } from '@/components/account/AccountAvatar'
import { Tooltip } from '@/components/Tooltip'
import type { Account } from '@/types'
import { MAIL_NAV_ITEMS, sidebarIconColor } from './mailNavItems'
import type { MailNavItem } from './mailNavItems'

const COLLAPSED_WIDTH = 64
const DEFAULT_EXPANDED_WIDTH = 248
const MIN_EXPANDED_WIDTH = 200
const MAX_EXPANDED_WIDTH = 300
const COLLAPSE_THRESHOLD = 140
const DRAG_MAX_WIDTH = 320
// 旧版本默认展开宽度（284）。存量用户若沿用旧默认（未自定义收窄），
// 在升级后一并收窄到新默认，避免重载后仍停留在过宽的侧栏。
const LEGACY_DEFAULT_EXPANDED_WIDTH = 284

type MailCounts = {
  inbox: number
  inbox_unread: number
  drafts: number
  starred: number
  sent: number
  trash: number
  spam: number
  deferred: number
  unread: number
}

function isActive(href: string, currentPathname: string, currentSearchParams: { get(name: string): string | null }): boolean {
  if (currentPathname === href) return true
  if (href.startsWith('/mail') && currentPathname.startsWith('/mail')) {
    const hFolder = new URL(href, 'http://x').searchParams.get('folder')
    const cFolder = currentSearchParams.get('folder')
    if (hFolder && cFolder && hFolder === cFolder) return true
    if (!hFolder && !cFolder) return true
  }
  return false
}

function folderCount(href: string, counts: MailCounts | null): number {
  if (!counts) return 0
  switch (href) {
    case '/mail?folder=INBOX': return counts.inbox ?? 0
    case '/mail?folder=STARRED': return counts.starred ?? 0
    case '/mail?folder=DEFERRED': return counts.deferred ?? 0
    case '/mail?folder=Sent': return counts.sent ?? 0
    case '/mail?folder=Drafts': return counts.drafts ?? 0
    case '/mail?folder=Trash': return counts.trash ?? 0
    case '/mail?folder=SPAM': return counts.spam ?? 0
    default: return 0
  }
}

function badgeText(n: number): string {
  // 显示实际数量（不折叠为 99+）
  return String(n)
}

function parseAccountId(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined
  const n = parseInt(raw, 10)
  return Number.isNaN(n) ? undefined : n
}

export function Sidebar({
  onOpenSettings,
  onOpenAddAccount,
}: {
  onOpenSettings?: () => void
  onOpenAddAccount?: () => void
}) {
  const router = useRouter()
  const pathname = usePathname() || ''
  const searchParams = useSearchParams()
  const { settings, setSetting } = useSettings()

  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountUnread, setAccountUnread] = useState<Record<number, number>>({})
  const [mailCounts, setMailCounts] = useState<MailCounts | null>(null)

  // 侧边栏宽度：收起 64，展开宽度由设置决定（默认 248，范围 200–300）
  // 「侧边布局」默认开启：侧边栏模式下默认展开，展示头像图标+文字
  const storedCollapsed = settings.nav_sidebar_collapsed === undefined
    ? false
    : settings.nav_sidebar_collapsed !== 'false'
  const parsedWidth = parseInt(settings.nav_sidebar_width || '', 10)
  // 旧默认宽度（284）迁移到新默认（248）；其余自定义宽度仍按 200–300 收敛。
  const rawWidth = Number.isNaN(parsedWidth) ? DEFAULT_EXPANDED_WIDTH : parsedWidth
  const expandedWidth = rawWidth >= LEGACY_DEFAULT_EXPANDED_WIDTH
    ? DEFAULT_EXPANDED_WIDTH
    : Math.max(MIN_EXPANDED_WIDTH, Math.min(MAX_EXPANDED_WIDTH, rawWidth))

  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  const refreshCounts = useCallback(() => {
    api.mails.counts().then(d => {
      if (d) setMailCounts(d)
    }).catch(() => {})
    api.accounts.counts().then(d => {
      if (Array.isArray(d)) {
        const map: Record<number, number> = {}
        for (const c of d) map[c.account_id] = c.unread
        setAccountUnread(map)
      }
    }).catch(() => {})
  }, [])

  const loadAccounts = useCallback(() => {
    api.accounts.list().then(d => {
      if (Array.isArray(d)) setAccounts(d)
    }).catch(() => {})
  }, [])

  useSSE(() => { refreshCounts(); loadAccounts() }, () => { refreshCounts(); loadAccounts() })
  useEffect(() => {
    refreshCounts()
    loadAccounts()
  }, [refreshCounts, loadAccounts])

  useEffect(() => () => { dragCleanupRef.current?.() }, [])

  const currentAccountId = parseAccountId(searchParams?.get('account_id'))

  const handleClick = (href: string) => {
    router.push(href)
  }

  // 切文件夹/导航时保留当前 account_id 过滤
  const withAccountFilter = (href: string): string => {
    const raw = searchParams?.get('account_id')
    if (!raw) return href
    return `${href}${href.includes('?') ? '&' : '?'}account_id=${encodeURIComponent(raw)}`
  }

  const handleCompose = () => {
    window.location.hash = 'compose'
  }

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    dragCleanupRef.current?.()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startWidth = dragWidth ?? (storedCollapsed ? COLLAPSED_WIDTH : expandedWidth)

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(COLLAPSED_WIDTH, Math.min(DRAG_MAX_WIDTH, startWidth + (ev.clientX - startX)))
      setDragWidth(next)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      dragCleanupRef.current = null
    }
    const onUp = (ev: PointerEvent) => {
      cleanup()
      const finalWidth = Math.max(COLLAPSED_WIDTH, Math.min(DRAG_MAX_WIDTH, startWidth + (ev.clientX - startX)))
      setDragWidth(null)
      if (finalWidth < COLLAPSE_THRESHOLD) {
        setSetting('nav_sidebar_collapsed', 'true')
        setSetting('nav_sidebar_width', String(COLLAPSED_WIDTH))
      } else {
        const snapped = Math.max(MIN_EXPANDED_WIDTH, Math.min(MAX_EXPANDED_WIDTH, finalWidth))
        setSetting('nav_sidebar_collapsed', 'false')
        setSetting('nav_sidebar_width', String(snapped))
      }
    }
    const onCancel = () => {
      cleanup()
      // 取消（如指针被系统中断）时还原拖动前的宽度与收起状态，不写设置
      setDragWidth(null)
    }
    dragCleanupRef.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    setDragWidth(startWidth)
  }

  const displayWidth = dragWidth ?? (storedCollapsed ? COLLAPSED_WIDTH : expandedWidth)
  // 拖动过程中越过阈值即预览展开/收起内容
  const showCollapsed = dragWidth !== null ? dragWidth < COLLAPSE_THRESHOLD : storedCollapsed
  const unreadTotal = mailCounts?.unread ?? 0

  const renderNavItem = (item: MailNavItem, variant: 'icon' | 'row') => {
    const active = isActive(item.href, pathname, searchParams)
    const count = folderCount(item.href, mailCounts)
    const isInbox = item.href === '/mail?folder=INBOX'

    if (variant === 'icon') {
      return (
        <Tooltip key={item.href} text={item.label} side="right">
          <button
            onClick={() => handleClick(withAccountFilter(item.href))}
            aria-label={item.label}
            style={{
              width: 48,
              height: 48,
              borderRadius: 8,
              border: 'none',
              backgroundColor: active ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background-color var(--t-fast) ease, color var(--t-fast) ease',
              position: 'relative',
              flexShrink: 0,
            }}
            onMouseEnter={e => { if (!active) e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
            onMouseLeave={e => { if (!active) e.currentTarget.style.backgroundColor = 'transparent' }}
          >
            <i
              className={item.icon}
              style={{
                fontSize: 19,
                width: 19,
                height: 19,
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: sidebarIconColor(item.color, active),
                transition: 'color var(--t-fast) ease',
              }}
            />
          </button>
        </Tooltip>
      )
    }

    return (
      <button
        key={item.href}
        onClick={() => handleClick(withAccountFilter(item.href))}
        aria-current={active ? 'page' : undefined}
        style={{
          width: '100%',
          height: 38,
          borderRadius: 8,
          border: 'none',
          backgroundColor: active ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '0 10px',
          textAlign: 'left',
          transition: 'background-color var(--t-fast) ease, color var(--t-fast) ease',
          flexShrink: 0,
        }}
        onMouseEnter={e => { if (!active) e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
        onMouseLeave={e => { if (!active) e.currentTarget.style.backgroundColor = 'transparent' }}
      >
        <i
          className={item.icon}
          style={{
            fontSize: 17,
            width: 18,
            height: 18,
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: sidebarIconColor(item.color, active),
            transition: 'color var(--t-fast) ease',
          }}
        />
        <span style={{
          flex: '1 1 auto',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: 13,
          lineHeight: 1.2,
          color: active ? 'var(--tech-cyan)' : 'var(--color-text-secondary)',
          fontWeight: active ? 600 : 400,
          fontFamily: 'var(--font-display)',
          transition: 'color var(--t-fast) ease',
        }}>
          {item.label}
        </span>
        <span style={{
          minWidth: 16, height: 16, padding: '0 4px', borderRadius: 9999,
          backgroundColor: isInbox ? 'var(--color-primary)' : 'rgba(var(--tech-cyan-rgb), 0.12)',
          color: isInbox ? 'var(--color-on-primary)' : 'var(--color-text-secondary)',
          fontSize: 9, fontWeight: 700, lineHeight: 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexShrink: 0,
        }}>
          {badgeText(count)}
        </span>
      </button>
    )
  }

  // 账号头像按钮（含未读角标、悬浮提示）——收起/展开两种状态共用
  const renderAccountAvatar = (acc: Account) => {
    const unread = accountUnread[acc.id] ?? 0
    const activeAccount = currentAccountId === acc.id
    const accountTip = acc.name ? `${acc.name} <${acc.email}>` : acc.email
    return (
      <Tooltip key={acc.id} text={accountTip} side="right">
        <button
          onClick={() => {
            const base = '/mail?folder=INBOX'
            // 再次点击当前已激活账号 = 取消账号过滤，回到全部账号视图
            router.push(activeAccount ? base : `${base}&account_id=${acc.id}`)
          }}
          aria-label={acc.name || acc.email}
          style={{
            position: 'relative',
            width: 48,
            height: 48,
            flexShrink: 0,
            padding: 0,
            border: 'none',
            borderRadius: 10,
            cursor: 'pointer',
            backgroundColor: activeAccount ? 'rgba(var(--tech-cyan-rgb), 0.12)' : 'transparent',
            boxShadow: activeAccount ? 'inset 0 0 0 1px rgba(var(--tech-cyan-rgb), 0.35)' : 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'background-color var(--t-fast) ease',
          }}
          onMouseEnter={e => { if (!activeAccount) e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
          onMouseLeave={e => { if (!activeAccount) e.currentTarget.style.backgroundColor = 'transparent' }}
        >
          <AccountAvatar account={acc} size={40} />
          {unread > 0 && (
            <span style={{
              position: 'absolute', top: 2, right: 1,
              minWidth: 16, height: 16, padding: '0 4px', borderRadius: 9999,
              backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)',
              fontSize: 9, fontWeight: 700, lineHeight: 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {badgeText(unread)}
            </span>
          )}
        </button>
      </Tooltip>
    )
  }

  // 左下角「添加账号 + 设置」图标按钮——收起/展开两种状态共用
  const renderAccountActions = () => {
    return (
      <>
        {onOpenAddAccount && (
          <Tooltip text="添加账号" side="right">
            <button
              onClick={onOpenAddAccount}
              aria-label="添加账号"
              style={{
                width: 48, height: 48, flexShrink: 0, padding: 0,
                border: 'none', borderRadius: 10, cursor: 'pointer',
                backgroundColor: 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background-color var(--t-fast) ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
            >
              <i className="ri-add-line" style={{ fontSize: 20, color: 'var(--color-text-secondary)' }} />
            </button>
          </Tooltip>
        )}
        {onOpenSettings && (
          <Tooltip text="设置" side="right">
            <button
              onClick={onOpenSettings}
              aria-label="设置"
              style={{
                width: 48, height: 48, flexShrink: 0, padding: 0,
                border: 'none', borderRadius: 10, cursor: 'pointer',
                backgroundColor: 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background-color var(--t-fast) ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
            >
              <i className="ri-settings-3-line" style={{ fontSize: 20, color: 'var(--color-text-secondary)' }} />
            </button>
          </Tooltip>
        )}
      </>
    )
  }

  return (
    <aside
      className={`sidebar${dragWidth !== null ? ' is-dragging' : ''}`}
      style={{
        width: displayWidth,
        flexShrink: 0,
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'rgba(var(--bg-rgb), 0.88)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderRight: '0.6px solid var(--color-border-soft)',
      }}
    >
      {/* 右侧 6px 拖动热区 */}
      <div
        className="sidebar-resize-handle"
        onPointerDown={handleResizeStart}
        title="拖动调整侧边栏宽度"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          width: 6,
          cursor: 'col-resize',
          zIndex: 10,
          backgroundColor: dragWidth !== null ? 'rgba(var(--tech-cyan-rgb), 0.35)' : 'transparent',
          transition: 'background-color var(--t-fast) ease',
        }}
      />

      {showCollapsed ? (
        <nav style={{
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          overflowY: 'auto',
          padding: '12px 8px',
        }}>
          {/* 收起态：顶部头像、中部文件夹图标、底部添加/设置（有账号才显示） */}
          {accounts.length > 0 && (
            <div style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
              flexShrink: 0, paddingBottom: 10, marginBottom: 4, width: '100%',
              borderBottom: '0.6px solid var(--color-border-soft)',
            }}>
              {accounts.map(renderAccountAvatar)}
            </div>
          )}
          <div style={{
            flex: '1 1 auto', minHeight: 0,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 12,
          }}>
            {MAIL_NAV_ITEMS.map(item => renderNavItem(item, 'icon'))}
          </div>
          {/* 收起态：底部添加/设置（无账号也显示，保证侧边栏模式有入口） */}
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
            flexShrink: 0, paddingTop: 10, marginTop: 4, width: '100%',
            borderTop: '0.6px solid var(--color-border-soft)',
          }}>
            {renderAccountActions()}
          </div>
        </nav>
      ) : (
        <>
          <div style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', overflow: 'hidden' }}>
            {/* 最左 64px 账号图标列（无账号不渲染） */}
            {accounts.length > 0 && (
              <div style={{
                width: 64,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                padding: '10px 0',
                overflowY: 'auto',
                borderRight: '0.6px solid var(--color-border-soft)',
              }}>
                {accounts.map(renderAccountAvatar)}
                {/* 底部：添加账号 + 设置 */}
                <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, paddingTop: 10 }}>
                  {renderAccountActions()}
                </div>
              </div>
            )}

            {/* 右侧文件夹列表 */}
            <div style={{ flex: '1 1 auto', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <nav style={{
                flex: '1 1 auto',
                minHeight: 0,
                overflowY: 'auto',
                // 顶部与邮件面板顶边对齐（写邮件按钮顶边 ≈ 16px，与列表/详情卡片顶边同一水平线）
                padding: '16px 8px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}>
                {/* 写邮件（收件箱上方） */}
                <button
                  onClick={handleCompose}
                  style={{
                    width: '100%',
                    height: 38,
                    marginBottom: 6,
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: 'var(--color-primary)',
                    color: 'var(--color-on-primary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    fontFamily: 'var(--font-display)',
                    fontSize: 13,
                    fontWeight: 600,
                    boxShadow: 'var(--glow-xs)',
                    transition: 'box-shadow var(--t-fast) ease, transform var(--t-fast) ease',
                    flexShrink: 0,
                  }}
                  onMouseEnter={e => { e.currentTarget.style.boxShadow = 'var(--glow-sm)' }}
                  onMouseLeave={e => { e.currentTarget.style.boxShadow = 'var(--glow-xs)' }}
                >
                  <i className="ri-quill-pen-line" style={{ fontSize: 16, lineHeight: 1 }} />
                  <span>写邮件</span>
                </button>
                {MAIL_NAV_ITEMS.map(item => renderNavItem(item, 'row'))}
              </nav>

              <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px 0 10px' }}>
                <span style={{
                  fontSize: 10, lineHeight: '1.2', color: 'var(--color-text-muted)',
                  whiteSpace: 'nowrap', cursor: 'default', fontFamily: 'var(--font-mono)',
                }}>
                  {unreadTotal > 0 ? `${unreadTotal} 未读` : ''}
                </span>
              </div>
            </div>
          </div>

          {/* 无账号时：底部并排显示「添加账号 + 设置」，避免侧边栏模式没有入口 */}
          {accounts.length === 0 && (
            <div style={{
              flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 8, padding: '8px 8px 12px', borderTop: '0.6px solid var(--color-border-soft)',
            }}>
              {renderAccountActions()}
            </div>
          )}
        </>
      )}
    </aside>
  )
}
