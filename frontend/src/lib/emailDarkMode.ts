'use client'
import { useEffect, useState } from 'react'

/* ============================================================
   深色主题 · 邮件正文「近中性色重映射」
   ------------------------------------------------------------
   问题：邮件原始 HTML 的 inline 样式被 DOMPurify 保留（sanitize.ts
   刻意保留 style/bgcolor），导致深色主题下：
     · 行内黑字（#000/#333/#666）落在深色卡片上 → 几乎不可见
     · 行内白底（#fff/#fafafa）/ bgcolor="#ffffff" → 深色界面里刺眼白块
   本模块只对「近中性」颜色做重映射（黑/白/灰），品牌色与图片原样保留，
   从而在不动功能、不破坏发件人品牌色的前提下修复深色可读性。

   规则（关键的不对称）：
     · 文字：仅当显式设置且接近纯黑（明度低）→ 重映射为浅色主题文字
     · 背景：仅当显式设置且接近纯白（明度高、不透明）→ 重映射为深色主题表面
     · 背景图片：邮件正文 inline 的 background:url(...) 通常是浅色/装饰性页面背景（如 12306 邮件的白色水印图），深色下会成刺眼白块；深色时剥掉背景图并落到深色表面。
   绝不触碰：近黑背景、近白文字、中间色、品牌色、图片/视频/iframe、布局。
   ============================================================ */

export interface RemapEntry {
  el: HTMLElement
  style: string | null
  colorAttr: string | null
  bgcolorAttr: string | null
}

type RGB = { r: number; g: number; b: number; a: number }

// 常用命名字符色（仅覆盖「近中性」判定需要用到的常见值；其余命名色返回 null 跳过）
const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  darkgray: [169, 169, 169],
  darkgrey: [169, 169, 169],
  lightgray: [211, 211, 211],
  lightgrey: [211, 211, 211],
  gainsboro: [220, 220, 220],
  whitesmoke: [245, 245, 245],
  snow: [255, 250, 250],
  ghostwhite: [248, 248, 255],
  floralwhite: [255, 250, 240],
  aliceblue: [240, 248, 255],
}

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

/** 解析 CSS 颜色字符串（hex / rgb / rgba / 常用命名色）；解析失败或透明返回 null */
export function parseColor(input: string | null | undefined): RGB | null {
  if (!input) return null
  const s = input.trim().toLowerCase()
  if (!s || s === 'transparent' || s === 'none') return null

  // #RGB / #RRGGBB / #RRGGBBAA
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)
  if (hex) {
    let h = hex[1]
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('')
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    return { r, g, b, a }
  }

  // rgb() / rgba()
  const rgb = /^rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*(?:[,/ ]\s*([\d.]+%?)\s*)?\)$/.exec(s)
  if (rgb) {
    const to255 = (v: string) => (v.endsWith('%') ? (parseFloat(v) / 100) * 255 : parseFloat(v))
    const r = clamp255(to255(rgb[1]))
    const g = clamp255(to255(rgb[2]))
    const b = clamp255(to255(rgb[3]))
    const aRaw = rgb[4]
    const a = aRaw ? (aRaw.endsWith('%') ? parseFloat(aRaw) / 100 : parseFloat(aRaw)) : 1
    return { r, g, b, a }
  }

  const named = NAMED[s]
  if (named) return { r: named[0], g: named[1], b: named[2], a: 1 }

  return null
}

/** WCAG 相对明度（0 黑 – 1 白） */
export function luminance(c: RGB): number {
  const f = (v: number) => {
    const c1 = v / 255
    return c1 <= 0.03928 ? c1 / 12.92 : Math.pow((c1 + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
}

const DARK_TEXT_LUM = 0.45 // 近黑文字（含 #000~#aaa 中性灰；品牌色由色度门槛保护）
const LIGHT_BG_LUM = 0.62 // 近白/浅灰背景（含 #fff~#d0d0d0；品牌色由色度门槛保护）
const MIN_ALPHA = 0.5 // 忽略半透明背景（避免误伤叠加层）
// 近中性判定用色度阈值：黑/白/灰的 max(r,g,b)-min(r,g,b) ≈ 0，
// 而品牌色（如红色 #d32f2f 明度虽低但色度高达 164）需原样保留，不被误改。
const MAX_CHROMA = 48

function chroma(c: RGB): number {
  return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)
}

function isNearBlackText(c: RGB): boolean {
  return c.a >= MIN_ALPHA && luminance(c) < DARK_TEXT_LUM && chroma(c) < MAX_CHROMA
}

function isNearWhiteBg(c: RGB): boolean {
  return c.a >= MIN_ALPHA && luminance(c) > LIGHT_BG_LUM && chroma(c) < MAX_CHROMA
}

/** 读取元素「显式」设置的前景色（inline style 或 <font color>） */
function explicitFg(el: HTMLElement): RGB | null {
  return parseColor(el.style.color) ?? parseColor(el.getAttribute('color'))
}

/** 读取元素「显式」设置的背景色（inline background-color/background 或 bgcolor 属性） */
function explicitBg(el: HTMLElement): RGB | null {
  return (
    parseColor(el.style.backgroundColor) ??
    parseColor(el.style.background) ??
    parseColor(el.getAttribute('bgcolor'))
  )
}

/** 读取元素「显式」设置的背景图片（inline background-image，含 background 简写里的 url） */
function explicitBgImage(el: HTMLElement): string | null {
  const bi = el.style.backgroundImage
  if (bi && bi !== 'none') return bi
  return null
}

/** 近黑纯色背景：元素已有深色底色（设计过的深色区块），其背景图应保留不动 */
function isNearDarkBg(c: RGB): boolean {
  return c.a >= MIN_ALPHA && luminance(c) < 0.5 && chroma(c) < MAX_CHROMA
}

/** 在深色主题下对正文容器做近中性色重映射，返回可还原的变更记录 */
export function applyEmailDarkRemap(root: HTMLElement): RemapEntry[] {
  const entries: RemapEntry[] = []
  const elements: HTMLElement[] = [root]
  const descendants = root.querySelectorAll<HTMLElement>('*')
  for (let i = 0; i < descendants.length; i++) elements.push(descendants[i])

  for (const el of elements) {
    const fg = explicitFg(el)
    const bg = explicitBg(el)
    const fgDark = fg && isNearBlackText(fg)
    const bgLight = bg && isNearWhiteBg(bg)
    const bgImage = explicitBgImage(el)
    const bgDark = bg && isNearDarkBg(bg)
    if (!fgDark && !bgLight && !bgImage) continue

    entries.push({
      el,
      style: el.getAttribute('style'),
      colorAttr: el.getAttribute('color'),
      bgcolorAttr: el.getAttribute('bgcolor'),
    })

    // 文字：近黑 → 主题浅色（保证在深色表面上可读）
    if (fgDark) el.style.color = 'var(--color-text-primary)'
    // 背景：近白 → 主题深色表面（消除深色界面里的刺眼白块）
    if (bgLight) el.style.backgroundColor = 'var(--color-bg-main)'
    // 背景图片：inline 的 background:url(...) 通常是浅色/装饰性页面背景（如 12306 邮件的
    // 白色水印图），深色下会成刺眼白块。无近黑底色时剥掉背景图并落到深色表面；
    // 已有近黑底色（设计过的深色区块）则保留其背景图。
    if (bgImage && !bgDark) {
      el.style.backgroundImage = 'none'
      if (!bgLight) el.style.backgroundColor = 'var(--color-bg-main)'
    }
  }

  return entries
}

/** 还原此前所有重映射（切回浅色 / 切换邮件时调用） */
export function resetEmailDarkRemap(entries: RemapEntry[]): void {
  for (const e of entries) {
    if (!e.el.isConnected) continue
    if (e.style !== null) e.el.setAttribute('style', e.style)
    else e.el.removeAttribute('style')
    if (e.colorAttr !== null) e.el.setAttribute('color', e.colorAttr)
    else e.el.removeAttribute('color')
    if (e.bgcolorAttr !== null) e.el.setAttribute('bgcolor', e.bgcolorAttr)
    else e.el.removeAttribute('bgcolor')
  }
}

/** 观察 <html data-theme> 是否为深色（跟随 useSettings / 系统偏好切换） */
export function useIsDark(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') === 'dark'
      : false,
  )

  useEffect(() => {
    const update = () => setIsDark(document.documentElement.getAttribute('data-theme') === 'dark')
    update()
    const obs = new MutationObserver(update)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  return isDark
}
