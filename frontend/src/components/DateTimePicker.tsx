'use client'
import { Glassify } from '@/components/liquid-glass/glassify'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calendar, ChevronDown, ChevronRight, ChevronUp, ArrowLeft } from '@/lib/icons'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const pad = (n: number) => String(n).padStart(2, '0')

function parseValue(value: string): Date {
  if (!value) return new Date()
  // value is in local time (formatted with local getHours/getMinutes),
  // but new Date(isoWithoutTz) parses as UTC, causing timezone drift.
  // Parse components manually to preserve local time.
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!match) return new Date()
  const [, yy, mm, dd, hh, mi] = match
  return new Date(parseInt(yy, 10), parseInt(mm, 10) - 1, parseInt(dd, 10), parseInt(hh, 10), parseInt(mi, 10))
}

function TimeStepper({ label, value, step }: { label: string; value: number; step: (d: number) => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex flex-col items-center">
        <Glassify><button type="button" onClick={() => step(1)}
          className="w-7 h-5 flex items-center justify-center rounded hover:bg-[var(--muted)] active:opacity-60 transition-colors" style={{ color: 'var(--foreground-tertiary)' }}>
          <ChevronUp className="w-3.5 h-3.5" />
        </button></Glassify>
        <span className="w-12 text-center text-[15px] font-semibold leading-6 tabular-nums" style={{ color: 'var(--foreground)' }}>{pad(value)}</span>
        <Glassify><button type="button" onClick={() => step(-1)}
          className="w-7 h-5 flex items-center justify-center rounded hover:bg-[var(--muted)] active:opacity-60 transition-colors" style={{ color: 'var(--foreground-tertiary)' }}>
          <ChevronDown className="w-3.5 h-3.5" />
        </button></Glassify>
      </div>
      <span className="text-[11px]" style={{ color: 'var(--muted-foreground)' }}>{label}</span>
    </div>
  )
}

export function DateTimePicker({ value, onChange, className }: {
  value: string
  onChange: (v: string) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [viewDate, setViewDate] = useState(() => {
    const d = parseValue(value)
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = parseValue(value)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  })
  const [hour, setHour] = useState(() => parseValue(value).getHours())
  const [minute, setMinute] = useState(() => parseValue(value).getMinutes())
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const updatePosition = () => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const width = 268
    const margin = 8
    const estHeight = 340
    let left = rect.right - width
    if (left < margin) left = rect.left
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin))
    let top = rect.bottom + 4
    if (top + estHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - estHeight - 4)
    }
    setPos({ top, left })
  }

  useEffect(() => {
    if (open) {
      const d = parseValue(value)
      setViewDate(new Date(d.getFullYear(), d.getMonth(), 1))
      setSelectedDate(new Date(d.getFullYear(), d.getMonth(), d.getDate()))
      setHour(d.getHours())
      setMinute(d.getMinutes())
      updatePosition()
    }
    // 仅在打开面板时用 value 初始化各选区；打开后父级 value 变化不应覆盖用户的输入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t)) return
      if (dropdownRef.current?.contains(t)) return
      setOpen(false)
    }
    const reposition = () => updatePosition()
    document.addEventListener('mousedown', handler)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('mousedown', handler)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open])

  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const firstDay = new Date(year, month, 1).getDay()
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const isToday = (day: number) => {
    const t = new Date()
    return t.getFullYear() === year && t.getMonth() === month && t.getDate() === day
  }
  const isSelected = (day: number) =>
    selectedDate.getFullYear() === year && selectedDate.getMonth() === month && selectedDate.getDate() === day

  const confirm = () => {
    const iso = `${selectedDate.getFullYear()}-${pad(selectedDate.getMonth() + 1)}-${pad(selectedDate.getDate())}T${pad(hour)}:${pad(minute)}`
    onChange(iso)
    setOpen(false)
  }

  const stepHour = (delta: number) => setHour(h => (h + delta + 24) % 24)
  const stepMinute = (delta: number) => setMinute(m => (m + delta + 60) % 60)

  const committed = parseValue(value)
  const display = value
    ? `${committed.getFullYear()}年${pad(committed.getMonth() + 1)}月${pad(committed.getDate())}日 ${pad(committed.getHours())}:${pad(committed.getMinutes())}`
    : '选择时间'

  return (
    <div ref={ref} className={`relative ${className || ''}`}>
      <Glassify><button type="button" onClick={() => setOpen(!open)}
        className="flex items-center gap-2 h-9 px-3 rounded-lg text-sm outline-none transition-colors hover:bg-[var(--muted)] cursor-pointer"
        style={{ backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border)', color: 'var(--foreground)' }}
      >
        <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--foreground-secondary)' }} />
        <span className="text-[12px] font-medium whitespace-nowrap" style={{ color: 'var(--foreground-secondary)' }}>{display}</span>
        <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--foreground-tertiary)' }} />
      </button></Glassify>

      {open && pos && createPortal((
        <div ref={dropdownRef}
          className="rounded-[12px]"
          style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999, backgroundColor: 'var(--color-bg-card)', border: '0.6px solid var(--color-border)', boxShadow: 'var(--shadow-lg), 0 0 0 0.6px rgba(var(--tech-cyan-rgb), 0.12)', width: 268, padding: 12 }}
        >
          <div className="flex items-center justify-between mb-2">
            <Glassify><button type="button" onClick={() => setViewDate(new Date(year, month - 1, 1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[var(--muted)] transition-colors" style={{ color: 'var(--foreground-secondary)' }}>
              <ArrowLeft className="w-4 h-4" />
            </button></Glassify>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--foreground)' }}>{year}年{month + 1}月</span>
            <Glassify><button type="button" onClick={() => setViewDate(new Date(year, month + 1, 1))}
              className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[var(--muted)] transition-colors" style={{ color: 'var(--foreground-secondary)' }}>
              <ChevronRight className="w-4 h-4" />
            </button></Glassify>
          </div>

          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {WEEKDAYS.map((w, i) => (
              <div key={i} className="h-6 flex items-center justify-center text-[11px]"
                style={{ color: i === 0 || i === 6 ? 'var(--danger)' : 'var(--muted-foreground)' }}>{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((day, i) => {
              if (day == null) return <div key={i} className="h-7" />
              const sel = isSelected(day)
              const today = isToday(day)
              return (
                <Glassify key={i}><button key={i} type="button" onClick={() => setSelectedDate(new Date(year, month, day))}
                  className="h-7 flex items-center justify-center rounded-[6px] text-[12px] transition-colors"
                  style={{
                    backgroundColor: sel ? 'var(--tech-cyan)' : today ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
                    color: sel ? 'var(--color-on-primary)' : today ? 'var(--tech-cyan)' : 'var(--foreground)',
                    fontWeight: sel || today ? 600 : 400,
                    border: today && !sel ? '0.6px solid rgba(var(--tech-cyan-rgb), 0.35)' : 'none',
                    boxShadow: sel ? '0 0 10px rgba(var(--tech-cyan-rgb), 0.3)' : 'none',
                  }}
                >{day}</button></Glassify>
              )
            })}
          </div>

          <div className="flex items-center justify-center gap-3 mt-3 pt-3" style={{ borderTop: '0.6px solid var(--color-border-soft)' }}>
            <TimeStepper label="时" value={hour} step={stepHour} />
            <span className="text-base font-semibold" style={{ color: 'var(--foreground-tertiary)' }}>:</span>
            <TimeStepper label="分" value={minute} step={stepMinute} />
          </div>

          <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: '0.6px solid var(--color-border-soft)' }}>
            <Glassify><button type="button" onClick={() => setOpen(false)}
              className="h-8 px-3 rounded-lg text-[12px] transition-colors hover:bg-[var(--muted)]"
              style={{ color: 'var(--foreground-tertiary)' }}>取消</button></Glassify>
            <Glassify><button type="button" onClick={confirm}
              className="h-8 px-4 rounded-lg text-[12px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', fontFamily: 'var(--font-display)' }}>确定</button></Glassify>
          </div>
        </div>
      ), document.body)}
    </div>
  )
}
