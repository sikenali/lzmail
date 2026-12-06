'use client'
import { Glassify } from '@/components/liquid-glass/glassify'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useCallback } from 'react'
import { api } from '@/lib/api'
import { useSSE } from '@/hooks/useSSE'
import { MAIL_NAV_ITEMS, sidebarIconColor } from './mailNavItems'

function isActive(href: string, currentPathname: string, currentSearchParams: URLSearchParams): boolean {
  if (currentPathname === href) return true
  if (href.startsWith('/mail') && currentPathname.startsWith('/mail')) {
    const hFolder = new URL(href, 'http://x').searchParams.get('folder')
    const cFolder = currentSearchParams.get('folder')
    if (hFolder && cFolder && hFolder === cFolder) return true
    if (!hFolder && !cFolder) return true
  }
  return false
}

export function Sidebar() {
  const router = useRouter()
  const [inboxUnread, setInboxUnread] = useState(0)
  const [unreadTotal, setUnreadTotal] = useState(0)
  const [pathname, setPathname] = useState('')
  const [searchParams, setSearchParams] = useState(new URLSearchParams())

  useEffect(() => {
    setPathname(window.location.pathname)
    setSearchParams(new URLSearchParams(window.location.search))
    const onPop = () => {
      setPathname(window.location.pathname)
      setSearchParams(new URLSearchParams(window.location.search))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const fetchCounts = useCallback(() => {
    api.mails.counts().then(d => {
      if (d) {
        setInboxUnread(d.inbox_unread ?? 0)
        setUnreadTotal(d.unread ?? 0)
      }
    }).catch(() => {})
  }, [])

  useSSE(fetchCounts, fetchCounts)
  useEffect(() => { fetchCounts() }, [fetchCounts])

  const handleClick = (href: string) => {
    router.push(href)
  }

  return (
    <aside className="sidebar" style={{ width: 64, flexShrink: 0, display: 'flex', flexDirection: 'column', backgroundColor: 'rgba(var(--bg-rgb), 0.88)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', borderRight: '0.6px solid var(--color-border-soft)' }}>
      {/* Logo */}
      <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '14px 0 12px' }}>
        <Glassify><button
          title="首页"
          onClick={() => router.push('/')}
          style={{
            width: 40, height: 40, borderRadius: 10,
            border: 'none', cursor: 'pointer',
            backgroundColor: 'transparent',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'background-color var(--t-fast) ease',
          }}
          onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.08)')}
          onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
        >
          <img src="/logo.png" alt="懒猫微邮" style={{ width: 22, height: 22, display: 'block', opacity: 0.9 }} />
        </button></Glassify>
      </div>

      {/* Nav items — rail style */}
      <nav style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, overflowY: 'auto', padding: '0 8px' }}>
        {MAIL_NAV_ITEMS.map(item => {
          const active = isActive(item.href, pathname, searchParams)
          const unreadBadge = item.href === '/mail?folder=INBOX' && inboxUnread > 0
          return (
            <Glassify key={item.href}><button
              key={item.href}
              onClick={() => handleClick(item.href)}
              title={item.label}
              style={{
                width: 48,
                height: 48,
                borderRadius: 8,
                border: 'none',
                backgroundColor: active ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                transition: 'background-color var(--t-fast) ease, color var(--t-fast) ease',
                position: 'relative',
                flexShrink: 0,
              }}
              onMouseEnter={e => { if (!active) e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.06)' }}
              onMouseLeave={e => { if (!active) e.currentTarget.style.backgroundColor = 'transparent' }}
            >
              <i className={item.icon} style={{ fontSize: 19, width: 19, height: 19, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: active ? 'var(--tech-cyan)' : sidebarIconColor(item.color, false), transition: 'color var(--t-fast) ease' }} />
              <span style={{ fontSize: 10, lineHeight: '1', color: active ? 'var(--tech-cyan)' : 'var(--color-text-secondary)', whiteSpace: 'nowrap', fontWeight: active ? 600 : 400, fontFamily: 'var(--font-display)', transition: 'color var(--t-fast) ease' }}>{item.label}</span>
              {unreadBadge && (
                <span style={{
                  position: 'absolute', top: 3, right: 3,
                  minWidth: 16, height: 16, padding: '0 4px', borderRadius: 9999,
                  backgroundColor: 'var(--color-primary)', color: 'var(--color-on-primary)',
                  fontSize: 9, fontWeight: 700,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {inboxUnread > 99 ? '99+' : inboxUnread}
                </span>
              )}
            </button></Glassify>
          )
        })}
      </nav>

      {/* Footer */}
      <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px 0 14px' }}>
        <span style={{
          fontSize: 9, lineHeight: '1.2', color: 'var(--color-text-muted)',
          whiteSpace: 'nowrap', cursor: 'default',
          fontFamily: 'var(--font-mono)',
        }}>
          {unreadTotal > 0 ? `${unreadTotal} 未读` : ''}
        </span>
      </div>
    </aside>
  )
}
