'use client'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
type Side = 'top' | 'bottom' | 'left' | 'right'

export function Tooltip({
  children,
  text,
  side = 'top',
  delay = 120,
}: {
  children: React.ReactNode
  text?: React.ReactNode
  side?: Side
  delay?: number
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLSpanElement | null>(null)
  const bubbleRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const show = useCallback(() => {
    if (!text) return
    if (typeof window === 'undefined') return
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    clearTimer()
    timerRef.current = window.setTimeout(() => setOpen(true), delay)
  }, [text, delay, clearTimer])

  const hide = useCallback(() => {
    clearTimer()
    setOpen(false)
  }, [clearTimer])

  useEffect(() => clearTimer, [clearTimer])

  useEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    const trigger = triggerRef.current
    const bubble = bubbleRef.current
    if (!trigger || !bubble) return
    const gap = 8
    const margin = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    const t = trigger.getBoundingClientRect()
    const b = bubble.getBoundingClientRect()

    let place: Side = side
    if (place === 'top' && t.top - gap - b.height < 0) place = 'bottom'
    else if (place === 'bottom' && t.bottom + gap + b.height > vh) place = 'top'
    else if (place === 'left' && t.left - gap - b.width < 0) place = 'right'
    else if (place === 'right' && t.right + gap + b.width > vw) place = 'left'

    let top: number
    let left: number
    if (place === 'top' || place === 'bottom') {
      top = place === 'top' ? t.top - gap - b.height : t.bottom + gap
      left = t.left + t.width / 2 - b.width / 2
    } else {
      left = place === 'left' ? t.left - gap - b.width : t.right + gap
      top = t.top + t.height / 2 - b.height / 2
    }
    left = Math.min(Math.max(margin, left), Math.max(margin, vw - b.width - margin))
    top = Math.min(Math.max(margin, top), Math.max(margin, vh - b.height - margin))
    setPos({ top, left })
  }, [open, side, text])

  useEffect(() => {
    if (!open) return
    const onScrollResize = () => hide()
    window.addEventListener('scroll', onScrollResize, true)
    window.addEventListener('resize', onScrollResize)
    return () => {
      window.removeEventListener('scroll', onScrollResize, true)
      window.removeEventListener('resize', onScrollResize)
    }
  }, [open, hide])

  if (!text) return <>{children}</>

  // 将 Tooltip 文案作为包裹控件的可访问名称透传（图标按钮通常无文字），
  // 供屏幕阅读器朗读；已有 aria-label 时保留原值不覆盖。
  const label = typeof text === 'string' ? text : undefined
  const child =
    label && React.isValidElement(children)
      ? React.cloneElement(children as React.ReactElement<{ 'aria-label'?: string }>, {
          'aria-label': (children as React.ReactElement<{ 'aria-label'?: string }>).props['aria-label'] ?? label,
        })
      : children

  return (
    <>
      <span
        ref={triggerRef}
        className="inline-flex"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocusCapture={show}
        onBlurCapture={hide}
      >
        {child}
      </span>
      {open && createPortal(
        <div
          ref={bubbleRef}
          role="tooltip"
          style={{
            position: 'fixed',
            top: pos?.top ?? 0,
            left: pos?.left ?? 0,
            zIndex: 9999,
            pointerEvents: 'none',
            backgroundColor: 'var(--color-bg-card)',
            color: 'var(--color-text-primary)',
            border: '0.6px solid rgba(var(--tech-cyan-rgb), 0.25)',
            padding: '5px 9px',
            borderRadius: 7,
            fontSize: 11,
            fontWeight: 500,
            lineHeight: 1.2,
            whiteSpace: 'nowrap',
            fontFamily: 'var(--font-display)',
            boxShadow: 'var(--shadow-md), 0 0 12px rgba(var(--tech-cyan-rgb), 0.12)',
            opacity: pos ? 1 : 0,
            transition: 'opacity 120ms ease',
          }}
        >
          {text}
        </div>,
        document.body
      )}
    </>
  )
}
