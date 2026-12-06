'use client'
import { Glassify } from '@/components/liquid-glass/glassify'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Plus, ChevronDown, Check } from '@/lib/icons'
import { Tooltip } from '@/components/Tooltip'
import type { Contact } from '@/types'

const AVATAR_COLOR_PAIRS = [
  { bg: 'var(--brand-green-soft)', text: 'var(--brand-green)' },
  { bg: 'var(--brand-gold-soft)', text: 'var(--brand-gold-strong)' },
  { bg: 'var(--brand-blue-soft)', text: 'var(--brand-blue)' },
  { bg: 'var(--brand-red-soft)', text: 'var(--brand-red)' },
  { bg: 'var(--color-info-soft)', text: 'var(--color-info)' },
  { bg: 'var(--color-warning-soft)', text: 'var(--color-warning)' },
  { bg: 'var(--color-success-soft)', text: 'var(--color-success)' },
  { bg: 'var(--color-bg-secondary)', text: 'var(--color-text-secondary)' },
]

function getAvatarStyle(name: string) {
  if (!name) return AVATAR_COLOR_PAIRS[0]
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = ((hash << 5) - hash) + name.charCodeAt(i)
    hash |= 0
  }
  const idx = Math.abs(hash) % AVATAR_COLOR_PAIRS.length
  return AVATAR_COLOR_PAIRS[idx]
}

export default function ContactPicker({
  value = '',
  onSelect,
  placeholder = '选择联系人',
  accountId,
}: {
  value?: string
  onSelect?: (emails: string[]) => void
  placeholder?: string
  accountId?: number
}) {
  const [allContacts, setAllContacts] = useState<Contact[]>([])
  const [filtered, setFiltered] = useState<Contact[]>([])
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [manualEmails, setManualEmails] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const MAX_DISPLAY = 10
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchSeq = useRef(0)

  // 解析已有值：能匹配到联系人的进 selected（按 id），未匹配的（如回复对象不是联系人、
  // 或联系人排在已加载名单之外）进 manualEmails，保证任何收件人都能显示为可移除的 chip。
  useEffect(() => {
    if (!value) {
      setSelected(new Set())
      setManualEmails([])
      return
    }
    const emails = value.split(',').map(s => s.trim()).filter(Boolean)
    if (allContacts.length === 0) {
      // 联系人尚未加载完成：先全部作为手输邮箱展示，避免丢失
      setSelected(new Set())
      setManualEmails(emails)
      return
    }
    const ids = new Set<string>()
    const unmanaged: string[] = []
    emails.forEach(email => {
      const c = allContacts.find(cc => cc.email === email)
      if (c) ids.add(String(c.id))
      else unmanaged.push(email)
    })
    setSelected(ids)
    setManualEmails(unmanaged)
  }, [value, allContacts])

  useEffect(() => {
    api.contacts.list(accountId ?? undefined, 50, 0).then(result => {
      if (result && result.items && result.items.length > 0) {
        setAllContacts(result.items)
        setFiltered(result.items.slice(0, MAX_DISPLAY))
      }
    }).catch(() => {})
  }, [accountId])

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      if (searchTimer.current) clearTimeout(searchTimer.current)
    }
  }, [])

  const doSearch = async (q: string) => {
    const seq = ++searchSeq.current
    setQuery(q)
    if (q.trim().length === 0) {
      setFiltered(showAll ? allContacts : allContacts.slice(0, MAX_DISPLAY))
      return
    }
    setLoading(true)
    try {
      const result = await api.contacts.search(q, accountId ?? undefined, 50, 0)
      if (seq !== searchSeq.current) return
      const items = result?.items || []
      // 把搜索结果并入已解析集合，保证搜索选中的联系人在确认时也能解析出邮箱
      setAllContacts(prev => {
        const map = new Map(prev.map(c => [String(c.id), c]))
        for (const c of items) {
          if (c && c.id != null && !map.has(String(c.id))) map.set(String(c.id), c)
        }
        return [...map.values()]
      })
      setFiltered(items)
    } catch {
      if (seq !== searchSeq.current) return
      toast.error('联系人搜索失败')
      setFiltered([])
    }
    setLoading(false)
  }

  const handleInputChange = (q: string) => {
    setQuery(q)
    setOpen(true)
    if (searchTimer.current) clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => doSearch(q), 200)
  }

  const toggleShowAll = () => {
    const next = !showAll
    setShowAll(next)
    if (query.trim().length === 0) {
      setFiltered(next ? allContacts : allContacts.slice(0, MAX_DISPLAY))
    }
  }

  const hasMore = allContacts.length > MAX_DISPLAY && !showAll && query.trim().length === 0 && allContacts.length > 0

  const toggleSelect = (contact: Contact) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(String(contact.id))) next.delete(String(contact.id))
      else next.add(String(contact.id))
      return next
    })
  }

  const addManualEmail = (raw: string) => {
    const email = raw.trim()
    if (!EMAIL_RE.test(email)) return false
    setManualEmails(prev => prev.includes(email) ? prev : [...prev, email])
    setQuery('')
    return true
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return
    if (!EMAIL_RE.test(query.trim())) return
    e.preventDefault()
    addManualEmail(query)
  }

  const handleConfirm = () => {
    const contactEmails = [...selected].map(id => {
      const c = allContacts.find(cc => String(cc.id) === id)
      return c?.email || ''
    }).filter(Boolean)
    const emails = [
      ...manualEmails,
      ...contactEmails.filter(e => !manualEmails.includes(e)),
    ]
    if (emails.length > 0 && onSelect) onSelect(emails)
    setQuery('')
    setOpen(false)
    setSelected(new Set())
    setManualEmails([])
  }

  const selectedCount = selected.size + manualEmails.length

  return (
    <div ref={wrapperRef} className="relative flex-1 min-w-0">
      {/* 输入区域 */}
      <div
        className="flex items-center gap-2 h-[41px] rounded-[8px] px-3 cursor-text"
        style={{ backgroundColor: 'var(--background)', border: '0.6px solid var(--color-border)' }}
        onClick={() => setOpen(true)}
      >
        {/* 已选联系人标签 */}
        {(selectedCount > 0 || manualEmails.length > 0) && (
          <div className="flex flex-wrap gap-1.5 flex-1 min-w-0">
            {manualEmails.map(email => (
              <span
                key={email}
                className="inline-flex items-center gap-1 px-2 h-[22px] rounded-full text-[11px] font-medium shrink-0"
                style={{ backgroundColor: 'rgba(var(--tech-cyan-rgb), 0.08)', color: 'var(--color-text-secondary)' }}
              >
                {email}
                <Glassify><button
                  onClick={e => { e.stopPropagation(); setManualEmails(prev => prev.filter(x => x !== email)) }}
                  className="w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-[rgba(0,212,170,0.12)]"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button></Glassify>
              </span>
            ))}
            {[...selected].map(id => {
              const c = allContacts.find(cc => String(cc.id) === id)
              if (!c) return null
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2 h-[22px] rounded-full text-[11px] font-medium shrink-0"
                  style={{ backgroundColor: 'rgba(var(--tech-cyan-rgb), 0.08)', color: 'var(--color-text-secondary)' }}
                >
                  {c.email}
                  <Glassify><button
                    onClick={e => { e.stopPropagation(); toggleSelect(c) }}
                    className="w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-[rgba(0,212,170,0.12)]"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button></Glassify>
                </span>
              )
            })}
          </div>
        )}

        <input
          value={query}
          onChange={e => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => { if (!open) setOpen(true); if (filtered.length === 0 && allContacts.length > 0) setFiltered(allContacts.slice(0, MAX_DISPLAY)) }}
          placeholder={selectedCount === 0 && manualEmails.length === 0 ? placeholder : ''}
          className="flex-1 min-w-0 outline-none text-[14px] bg-transparent"
          style={{ color: 'var(--foreground)' }}
          autoComplete="off"
          onClick={e => e.stopPropagation()}
        />
        <Tooltip text="选择联系人">
          <Glassify><button
            onClick={e => { e.stopPropagation(); setOpen(true) }}
            className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-all hover:bg-[rgba(var(--tech-cyan-rgb), 0.08)]"
            style={{ color: 'var(--foreground-secondary)' }}
            aria-label="选择联系人"
          >
            <Plus className="w-4 h-4" />
          </button></Glassify>
        </Tooltip>
      </div>

      {/* 弹框 */}
      {open && (
        <div
          className="absolute z-50 top-full mt-1 left-0 rounded-[12px] overflow-hidden"
          style={{
            backgroundColor: 'var(--card)',
            border: '0.6px solid var(--color-border)',
            boxShadow: 'var(--shadow-lg), 0 0 0 0.6px rgba(var(--tech-cyan-rgb), 0.12)',
            minWidth: 300,
            maxWidth: 380,
          }}
        >
          {/* 搜索栏 */}
          <div className="px-3 py-2.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
            <input
              value={query}
              onChange={e => handleInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="搜索姓名或邮箱..."
              className="w-full outline-none text-[13px] bg-transparent"
              style={{ color: 'var(--foreground)' }}
              autoFocus
            />
          </div>

          {/* 手输邮箱提示 */}
          {query.trim().length > 0 && !EMAIL_RE.test(query.trim()) && (
            <div className="px-3 py-2 text-[11px]" style={{ color: 'var(--muted-foreground)' }}>请输入完整邮箱后按回车</div>
          )}

          {/* 联系人列表 */}
          {loading ? (
            <div className="px-4 py-8 text-center text-[13px]" style={{ color: 'var(--muted-foreground)' }}>
              搜索中...
            </div>
          ) : filtered.length === 0 && query.trim().length > 0 ? (
            EMAIL_RE.test(query.trim()) ? (
              <div
                className="px-3 py-2.5 cursor-pointer transition-colors hover:bg-[rgba(var(--tech-cyan-rgb), 0.08)]"
                style={{ color: 'var(--foreground)' }}
                onClick={() => addManualEmail(query)}
              >
                添加 <span className="text-[13px] font-medium">{query.trim()}</span>
              </div>
            ) : (
              <div className="px-4 py-8 text-center text-[13px]" style={{ color: 'var(--muted-foreground)' }}>
                未找到匹配的联系人
              </div>
            )
          ) : (
            <div className="max-h-72 overflow-y-auto py-1">
              {filtered.map(contact => {
                const style = getAvatarStyle(contact.name)
                const isSelected = selected.has(String(contact.id))
                return (
                  <div
                    key={contact.id}
                    className="hover-row-warm flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors"
                    style={{ backgroundColor: isSelected ? 'rgba(var(--tech-cyan-rgb), 0.08)' : 'transparent' }}
                    onClick={() => toggleSelect(contact)}
                  >
                    {/* 勾选框 */}
                    <div
                      className="w-5 h-5 rounded shrink-0 flex items-center justify-center transition-all"
                      style={{
                        border: isSelected ? '1.5px solid var(--tech-cyan)' : '1.5px solid var(--color-border)',
                        backgroundColor: isSelected ? 'var(--tech-cyan)' : 'transparent',
                      }}
                    >
                      {isSelected && <Check className="w-3 h-3 text-white" />}
                    </div>
                    {/* 头像 */}
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-[13px] font-bold"
                      style={{ backgroundColor: style.bg, color: style.text }}
                    >
                      {contact.name?.[0] || '?'}
                    </div>
                    {/* 信息 */}
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium truncate" style={{ color: 'var(--foreground)' }}>{contact.name}</div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--muted-foreground)' }}>{contact.email}</div>
                    </div>
                    {contact.company && (
                      <span className="text-[11px] shrink-0" style={{ color: 'var(--color-text-muted)' }}>{contact.company}</span>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* 更多按钮 */}
          {hasMore && (
            <div
              className="flex items-center gap-1.5 px-4 py-2.5 cursor-pointer transition-colors hover:bg-[rgba(var(--tech-cyan-rgb), 0.08)]"
              style={{ borderTop: '0.6px solid var(--color-border)', color: 'var(--color-text-secondary)', fontSize: 12 }}
              onClick={e => { e.stopPropagation(); toggleShowAll() }}
            >
              <span>查看全部 {allContacts.length} 位联系人</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </div>
          )}

          {/* 搜索结果显示计数 */}
          {query.trim().length > 0 && !loading && (
            <div className="px-4 py-2 text-[11px]" style={{ color: 'var(--muted-foreground)', borderTop: '0.6px solid var(--color-border)' }}>
              找到 {filtered.length} 位联系人
            </div>
          )}

          {/* 底部操作栏 */}
          {selectedCount > 0 && (
            <div
              className="flex items-center justify-end gap-2 px-4 py-2.5"
              style={{ borderTop: '0.6px solid var(--color-border)' }}
              onClick={e => e.stopPropagation()}
            >
              <span className="text-[12px]" style={{ color: 'var(--muted-foreground)' }}>
                已选 {selectedCount} 位
              </span>
              <Glassify><button
                className="px-4 h-[30px] rounded-[8px] text-[13px] font-medium transition-opacity hover:opacity-85"
                style={{ backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', fontFamily: 'var(--font-display)', boxShadow: '0 4px 16px rgba(var(--tech-cyan-rgb), 0.25)' }}
                onClick={handleConfirm}
              >
                确认
              </button></Glassify>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
