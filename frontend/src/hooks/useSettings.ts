'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'

export type Settings = Record<string, string> & {
  api_key?: string
}

const defaults: Settings = {
  language: 'zh-CN',
  font_size: 'small',
  reply_behavior: 'include',
  mail_density: 'comfortable',
  default_inbox: 'unified',
  page_size: '50',
  auto_sync: 'true',
  minimize_to_tray: 'false',
  theme: 'light',
  accent_color: '',
  sidebar_color: '#ffffff',
  layout_density: 'three',
  desktop_notify: 'true',
  sound_notify: 'true',
  daily_digest: 'false',
  new_mail_notify: 'true',
  important_only: 'false',
  sync_fail_alert: 'true',
  send_confirm: 'false',
  notify_timing: 'all_day',
  auto_archive: 'true',
  keep_attachments: 'true',
  compress_attachments: 'false',
  auto_cleanup: 'true',
  auto_cleanup_days: '30',
  animations: 'true',
  nav_mode: 'topbar',
  nav_sidebar_collapsed: 'false',
  archive_path: (() => {
    if (typeof navigator === 'undefined') return ''
    const isWin = navigator.userAgent.includes('Windows')
    const ua = navigator.userAgent
    const winMatch = ua.match(/Windows NT \d+\.\d+;.*?; (.+?)\)/)
    const user = isWin ? (winMatch ? winMatch[1] : 'User') : (typeof process !== 'undefined' && process.env?.USER ? process.env.USER : 'user')
    return isWin ? `C:\\Users\\${user}\\Documents\\lzmail\\archives` : `/home/${user}/lzmail/archives`
  })(),
}

// 已加载设置的进程内缓存：新挂载的 useSettings 实例直接以缓存初始化，
// 避免先渲染默认值再被接口覆盖造成的闪烁（如布局三栏→两栏）。
let settingsCache: Settings | null = null

export const DEFAULT_ACCENT = ''
const LEGACY_DEFAULT_ACCENTS = ['#BE3B2E', '#C43D3D', '#c43d3d']
// 旧暖砂色板 → 星云五色（仅做显示归一化，不写回服务端，保留用户选择语义）
const LEGACY_ACCENT_MAP: Record<string, string> = {
  '#d3a93f': '#FFB347', '#D3A93F': '#FFB347',
  '#3e8c6e': '#00A878', '#3E8C6E': '#00A878',
  '#4a72a8': '#4A9EFF', '#4A72A8': '#4A9EFF',
  '#2f3640': '#4A9EFF', '#2F3640': '#4A9EFF',
}

// 同一页面内可能存在多个 useSettings 实例（如 AppShell 与设置面板），
// 通过全局事件让所有实例实时同步，避免只有发起修改的那一份 state 更新。
export const SETTINGS_EVENT = 'lzmail:settings-changed'

// 归一化强调色：空值 / 旧默认值统一视为「跟随主题」；旧色板映射到星云色板。
export function normalizeAccent(color?: string | null): string {
  if (!color) return DEFAULT_ACCENT
  if (LEGACY_DEFAULT_ACCENTS.includes(color)) return DEFAULT_ACCENT
  return LEGACY_ACCENT_MAP[color] || color
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => settingsCache ?? defaults)
  const [loading, setLoading] = useState(() => settingsCache === null)
  const loaded = useRef(false)

  // Apply theme to document element
  const applyTheme = (theme: string) => {
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
    } else {
      document.documentElement.setAttribute('data-theme', theme)
    }
  }

  // 双轨镜像：同时写入传统 token 与 DESIGN-1 Nebula token，使全站（含电光青发光/焦点环）
  // 跟随强调色。默认色（空）则移除内联覆盖，回落到主题默认主色。
  // 仅负责渲染，不做持久化；持久化只由 setSetting 的显式用户操作触发。
  const applyAccent = (color?: string | null) => {
    const root = document.documentElement
    const value = normalizeAccent(color)
    const hex = value.replace('#', '')
    const rgb = hex.length === 6
      ? [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
      : null
    const lum = rgb ? (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 : 0.7
    const onPrimary = lum > 0.55 ? '#0A1628' : '#FFFFFF'
    const soft = value ? value + '1A' : ''
    const vars: [string, string][] = [
      ['--primary', value],
      ['--primary-light', soft],
      ['--primary-fill', value],
      ['--primary-on', onPrimary],
      ['--color-primary', value],
      ['--color-primary-soft', soft],
      ['--color-on-primary', onPrimary],
      ['--tech-cyan', value],
      ['--tech-cyan-rgb', rgb ? rgb.join(', ') : ''],
      ['--btn-shadow', rgb ? `rgba(${rgb.join(', ')}, 0.30)` : ''],
    ]
    vars.forEach(([name, v]) => {
      if (v) root.style.setProperty(name, v)
      else root.style.removeProperty(name)
    })
  }

  const applyFontSize = (size: string) => {
    // 整体等比缩放（zoom）：让「字体大小」真正作用于全部界面文字、px 尺寸与邮件正文。
    // 之前只改根 font-size，仅缩放 rem 部分；本应用大量用固定 px（text-[15px] 等）与
    // 邮件自身 HTML 字号，不跟随，导致设置看似不生效。zoom 统一缩放，视觉一致。
    // 注意：同时把根 font-size 复位为浏览器默认 16px，避免 rem 部分被二次缩放。
    const zoomMap: Record<string, number> = { small: 0.875, medium: 1, large: 1.125 }
    const z = zoomMap[size] || 1
    document.documentElement.style.fontSize = '16px'
    document.documentElement.style.zoom = String(z)
    localStorage.setItem('lzmail_font_size', size)
  }

  useEffect(() => {
    if (loaded.current) return
    loaded.current = true

    // Initialize theme IMMEDIATELY to prevent flash of wrong theme
    const saved = localStorage.getItem('lzmail_theme')
    const initialTheme = saved && ['light', 'dark', 'system'].includes(saved)
      ? saved
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    applyTheme(initialTheme)

    // Apply saved accent color immediately (only if the user made an explicit choice)
    const savedAccent = localStorage.getItem('lzmail_accent_color')
    if (savedAccent !== null) applyAccent(savedAccent)

    // Apply saved font size immediately
    const savedFontSize = localStorage.getItem('lzmail_font_size')
    if (savedFontSize) applyFontSize(savedFontSize)

    // Apply saved animations state immediately
    const savedAnimations = localStorage.getItem('lzmail_animations')
    if (savedAnimations === 'false') {
      document.body.classList.add('no-animations')
    }

    // System theme: listen for system preference changes
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleSystemThemeChange = (e: MediaQueryListEvent) => {
      const currentTheme = localStorage.getItem('lzmail_theme') || initialTheme
      if (currentTheme === 'system') {
        applyTheme('system')
      }
    }
    mediaQuery.addEventListener('change', handleSystemThemeChange)

    api.settings.get().then((s) => {
      const mergedSettings = { ...defaults, ...s }
      const localStorageTheme = localStorage.getItem('lzmail_theme')
      if (localStorageTheme && ['light', 'dark', 'system'].includes(localStorageTheme)) {
        mergedSettings.theme = localStorageTheme
      }
      settingsCache = mergedSettings
      setSettings(mergedSettings)
      // Apply theme: prefer the user's explicit localStorage choice, fall back to API, then defaults
      const apiTheme = s?.theme
      const lsThemeForApply = localStorage.getItem('lzmail_theme')
      const themeToApply = (lsThemeForApply && ['light', 'dark', 'system'].includes(lsThemeForApply)
        ? lsThemeForApply
        : (apiTheme && ['light', 'dark', 'system'].includes(apiTheme) ? apiTheme : defaults.theme)) as 'light' | 'dark' | 'system'
      applyTheme(themeToApply)
      // Apply accent color (localStorage 的显式选择优先，其次 API，再次默认)
      const lsAccent = localStorage.getItem('lzmail_accent_color')
      applyAccent(lsAccent !== null ? lsAccent : s?.accent_color)
      // Apply animations
      const anims = s?.animations || defaults.animations
      if (anims === 'false') {
        document.body.classList.add('no-animations')
      } else {
        document.body.classList.remove('no-animations')
      }
      // Apply font size: localStorage 的显式选择优先，其次 API，再次默认（避免新设备打开时字体与服务器值不一致）
      const lsFont = localStorage.getItem('lzmail_font_size')
      applyFontSize(lsFont || s?.font_size || defaults.font_size)
    }).catch(() => {
      setSettings(defaults)
      // Use saved theme or system preference on error
      applyTheme(initialTheme)
      // Apply saved accent color
      const savedAccent = localStorage.getItem('lzmail_accent_color')
      if (savedAccent !== null) applyAccent(savedAccent)
      // Apply saved animations
      if (savedAnimations === 'false') {
        document.body.classList.add('no-animations')
      }
    }).finally(() => {
      setLoading(false)
    })

    return () => {
      mediaQuery.removeEventListener('change', handleSystemThemeChange)
    }
  }, [])

  // 监听全局设置变更，实时同步到本实例
  useEffect(() => {
    const handleSettingsChanged = (e: Event) => {
      const detail = (e as CustomEvent<Record<string, string>>).detail
      if (detail && typeof detail === 'object') {
        setSettings((prev) => {
          const next = { ...prev, ...detail }
          settingsCache = next
          return next
        })
      }
    }
    window.addEventListener(SETTINGS_EVENT, handleSettingsChanged)
    return () => window.removeEventListener(SETTINGS_EVENT, handleSettingsChanged)
  }, [])

  const setSetting = useCallback((key: string, value: string) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value }
      settingsCache = next
      return next
    })
    window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: { [key]: value } }))
    api.settings.set({ [key]: value }).catch(() => toast.error('设置保存失败'))

    if (key === 'theme') {
      applyTheme(value)
      localStorage.setItem('lzmail_theme', value)
    }
    if (key === 'accent_color') {
      applyAccent(value)
      localStorage.setItem('lzmail_accent_color', normalizeAccent(value))
    }
    if (key === 'font_size') {
      applyFontSize(value)
    }
    if (key === 'animations') {
      if (value === 'false') {
        document.body.classList.add('no-animations')
      } else {
        document.body.classList.remove('no-animations')
      }
    }
  }, [])

  const setSettingsBatch = useCallback((batch: Record<string, string>) => {
    setSettings((prev) => {
      const next = { ...prev, ...batch }
      settingsCache = next
      return next
    })
    window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: batch }))
    api.settings.set(batch).catch(() => toast.error('设置保存失败'))
    
    if (batch.theme) {
      applyTheme(batch.theme)
      localStorage.setItem('lzmail_theme', batch.theme)
    }
  }, [])

  return { settings, loading, setSetting, setSettingsBatch }
}
