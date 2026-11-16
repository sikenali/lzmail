'use client'
import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { useSSE } from '@/hooks/useSSE'
import { api } from '@/lib/api'
import type { Account } from '@/types'
import type { SyncStatusData } from '@/hooks/useSSE'
import {
  Trash2, User, Eye, EyeOff, RefreshCw, Plus, ArrowLeft, Edit,
} from '@/lib/icons'
import { AccountAvatar } from '@/components/account/AccountAvatar'
import { Modal } from '@/components/layout/Modal'
import { DeleteConfirm } from '@/components/DeleteConfirm'
import { useIsMobile } from '@/hooks/useIsMobile'

// 彩色品牌 logo（复刻参考图添加账号列表）：Gmail 四色 M、163/126 品牌色粗体、
// QQ「Moil」蓝、Outlook/Exchange 蓝色块状。无外部资源，内联 SVG/文字。
function BrandLogo({ provider, size = 30 }: { provider: string; size?: number }) {
  switch (provider) {
    case 'gmail':
      return (
        <svg viewBox="52 42 88 66" width={size} height={Math.round(size * 0.75)} aria-hidden>
          <path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
          <path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15z" />
          <path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2z" />
          <path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92z" />
          <path fill="#c5221f" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2z" />
        </svg>
      )
    case 'netease163':
      return <span style={{ color: '#c00', fontWeight: 800, fontSize: size * 0.62, letterSpacing: -0.5, lineHeight: 1, fontFamily: 'var(--font-display)' }}>163</span>
    case 'netease126':
      return <span style={{ color: '#2a9d47', fontWeight: 800, fontSize: size * 0.62, letterSpacing: -0.5, lineHeight: 1, fontFamily: 'var(--font-display)' }}>126</span>
    case 'qq':
      // QQ 官方企鹅 logo（@thesvg/static qq/default.svg），内联以避免运行时 CDN 依赖
      return (
        <svg fill="#1EBAFC" role="img" viewBox="0 0 24 24" width={size} height={size} aria-hidden xmlns="http://www.w3.org/2000/svg">
          <path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673" />
        </svg>
      )
    case 'outlook':
      // 官方 Microsoft Outlook logo（@thesvg/static microsoft-outlook/default.svg）
      // 本地静态资源：避免运行时 CDN 依赖，且 <img> 隔离文档无渐变 ID 冲突
      return (
        <img
          src="/brand/outlook.svg"
          alt=""
          aria-hidden
          width={size}
          height={Math.round(size * 0.947)}
          style={{ flexShrink: 0 }}
          draggable={false}
        />
      )
    case 'exchange':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
          <rect x="2" y="3" width="14" height="18" rx="2" fill="#0072c6" />
          <rect x="10" y="7" width="12" height="10" rx="1.5" fill="#28a8ea" />
          <text x="9" y="16.5" fill="#fff" fontSize="11" fontWeight="700" textAnchor="middle" fontFamily="Arial, sans-serif">E</text>
        </svg>
      )
    default:
      return <span style={{ color: '#5b6abf', fontWeight: 700, fontSize: size * 0.45 }}>?</span>
  }
}
type ProviderKey = 'auto' | 'gmail' | 'outlook' | 'qq' | 'netease163' | 'netease126' | 'icloud' | 'yahoo' | 'other'

const PROVIDER_CONFIG: Record<Exclude<ProviderKey, 'auto' | 'other'>, {
  label: string; brand: string;
  domains: string[];
  imapHost: string; imapPort: number; smtpHost: string; smtpPort: number;
  nameHint: string; emailHint: string; usernameHint: string; passwordTip: string; guide: string;
}> = {
  gmail: {
    label: 'Gmail', brand: '#ea4335',
    domains: ['gmail.com', 'googlemail.com'],
    imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 587,
    nameHint: 'Gmail 账号', emailHint: 'xxx@gmail.com',
    usernameHint: '完整 Gmail 邮箱地址', passwordTip: '应用专用密码（16位）',
    guide: 'Gmail 需开启「两步验证」，再到 Google 账号 → 安全 → 应用专用密码生成 16 位密码，输入该应用密码而非登录密码。',
  },
  outlook: {
    label: 'Outlook', brand: '#0078d4',
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'],
    imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp-mail.outlook.com', smtpPort: 587,
    nameHint: 'Outlook / Hotmail 账号', emailHint: 'xxx@outlook.com',
    usernameHint: '使用完整邮箱地址', passwordTip: '微软账号密码或应用密码',
    guide: 'Outlook 即可使用微软账号密码；若开启双重验证，请在账号安全设置中创建应用密码后使用。',
  },
  qq: {
    label: 'QQ邮箱', brand: '#12b7f5',
    domains: ['qq.com'],
    imapHost: 'imap.qq.com', imapPort: 993, smtpHost: 'smtp.qq.com', smtpPort: 465,
    nameHint: 'QQ 邮箱账号', emailHint: 'xxx@qq.com',
    usernameHint: 'QQ 邮箱完整地址', passwordTip: '授权码（非QQ密码）',
    guide: '进入 QQ 邮箱 → 设置 → 账户，开启「IMAP/SMTP 服务」后生成授权码，此处填写授权码而非 QQ 登录密码。',
  },
   netease163: {
      label: '网易163', brand: '#e53e3e',
     domains: ['163.com', 'vip.163.com'],
     imapHost: 'imap.163.com', imapPort: 993, smtpHost: 'smtp.163.com', smtpPort: 465,
     nameHint: '网易163邮箱账号', emailHint: 'xxx@163.com',
     usernameHint: '网易163邮箱完整地址', passwordTip: '客户端授权码（非登录密码）',
     guide: '登录网易163邮箱 → 设置 → POP3/SMTP/IMAP，开启服务并生成客户端授权码，此处填写授权码而非登录密码。',
   },
   netease126: {
      label: '网易126', brand: '#e53e3e',
     domains: ['126.com', 'vip.126.com', 'yeah.net'],
     imapHost: 'imap.163.com', imapPort: 993, smtpHost: 'smtp.163.com', smtpPort: 465,
     nameHint: '网易126邮箱账号', emailHint: 'xxx@126.com',
     usernameHint: '网易126邮箱完整地址', passwordTip: '客户端授权码（非登录密码）',
     guide: '登录网易126邮箱 → 设置 → POP3/SMTP/IMAP，开启服务并生成客户端授权码，此处填写授权码而非登录密码。',
   },
  icloud: {
    label: 'iCloud', brand: '#7c9a5f',
    domains: ['icloud.com', 'me.com'],
    imapHost: 'imap.mail.me.com', imapPort: 993, smtpHost: 'smtp.mail.me.com', smtpPort: 587,
    nameHint: 'iCloud 账号', emailHint: 'xxx@icloud.com',
    usernameHint: 'iCloud 完整邮箱地址', passwordTip: 'App 专用密码',
    guide: 'iCloud 需在 appleid.apple.com → 登录与安全 → App 专用密码 生成专用密码，再用它而非 iCloud 登录密码。',
  },
  yahoo: {
    label: 'Yahoo', brand: '#721c90',
    domains: ['yahoo.com', 'ymail.com', 'yahoo.co.jp', 'yahoo.co.uk', 'yahoo.de', 'yahoo.fr'],
    imapHost: 'imap.mail.yahoo.com', imapPort: 993, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 587,
    nameHint: 'Yahoo 账号', emailHint: 'xxx@yahoo.com',
    usernameHint: '完整 Yahoo 邮箱地址', passwordTip: 'Yahoo 应用密码（非登录密码）',
    guide: 'Yahoo 需生成「应用密码」：登录 Yahoo 账号 → 账户信息 → 账户安全 → 应用密码，生成后输入此处。',
  },
}

// 初始化界面：图标+文字卡片（参考设计图，共 7 行）
const INIT_CARDS: Array<{ key: ProviderKey | 'custom'; title: string; subtitle?: string; titleColor: string }> = [
  { key: 'qq', title: 'QQ邮箱', subtitle: 'mail.qq.com', titleColor: '#1E88E5' },
  { key: 'netease163', title: '网易免费邮', subtitle: 'mail.163.com', titleColor: 'var(--color-text-primary)' },
  { key: 'netease126', title: '网易免费邮', subtitle: 'www.126.com', titleColor: 'var(--color-text-primary)' },
  { key: 'gmail', title: 'Gmail', subtitle: 'mail.google.com', titleColor: '#5f6368' },
  { key: 'outlook', title: 'Outlook', subtitle: 'outlook.live.com', titleColor: '#0072c6' },
  { key: 'other', title: 'Exchange', subtitle: '支持同步日历、联系人', titleColor: '#0072c6' },
  { key: 'custom', title: '其他邮箱', titleColor: '#1E88E5' },
]

type AccountFormState = {
  name: string; email: string; imap_host: string; imap_port: number;
  smtp_host: string; smtp_port: number; username: string; password: string; use_idle: boolean;
  access_token: string; token_type: string; expiry: string; scope: string; provider: string; auth_method: string;
}

type ActiveProvider = (typeof PROVIDER_CONFIG)[Exclude<ProviderKey, 'auto' | 'other'>] | null

// 共享表单字段：添加表单与修改表单复用（不含底部按钮）
function AccountFormFields({
  form, provider, showPassword, isEditing, isMobile,
  setForm, setShowPassword, handleEmailChange, activeProvider, handleOAuthLogin,
}: {
  form: AccountFormState
  provider: ProviderKey
  showPassword: boolean
  isEditing: boolean
  isMobile: boolean
  setForm: React.Dispatch<React.SetStateAction<AccountFormState>>
  setShowPassword: (v: boolean) => void
  handleEmailChange: (v: string) => void
  activeProvider: ActiveProvider
  handleOAuthLogin: (key: Exclude<ProviderKey, 'auto' | 'other'>) => void
}) {
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 12 }}>
         <div style={{ gridColumn: isMobile ? 'auto' : 'span 2' }}>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>账号名称</label>
          <input placeholder={activeProvider ? `账号名称（${activeProvider.label}）` : '账号名称（如：Gmail）'} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
            className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>邮箱地址</label>
          <input placeholder={activeProvider ? `邮箱：${activeProvider.emailHint}` : '邮箱：例如 xxx@example.com'} value={form.email} onChange={e => handleEmailChange(e.target.value)}
            className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>IMAP 服务器</label>
          <input placeholder={activeProvider ? `IMAP：${activeProvider.imapHost}` : 'IMAP 服务器（如 imap.qq.com）'} value={form.imap_host} onChange={e => setForm({ ...form, imap_host: e.target.value })}
            className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>IMAP 端口</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="number" value={form.imap_port} onChange={e => setForm({ ...form, imap_port: Number(e.target.value) })}
              className="h-9 px-3 rounded-lg outline-none text-sm flex-1" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
          </div>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>SMTP 服务器</label>
          <input placeholder={activeProvider ? `SMTP：${activeProvider.smtpHost}` : 'SMTP 服务器（如 smtp.qq.com）'} value={form.smtp_host} onChange={e => setForm({ ...form, smtp_host: e.target.value })}
            className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>SMTP 端口</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="number" value={form.smtp_port} onChange={e => setForm({ ...form, smtp_port: Number(e.target.value) })}
              className="h-9 px-3 rounded-lg outline-none text-sm flex-1" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
          </div>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>用户名</label>
          <input placeholder={activeProvider ? `用户名：${activeProvider.usernameHint}` : '用户名 / 邮箱地址'} value={form.username} onChange={e => setForm({ ...form, username: e.target.value })}
            className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
        </div>
        {form.auth_method !== 'oauth2' && (
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--color-text-secondary)', marginBottom: 4, fontFamily: 'var(--font-family-cn)' }}>密码</label>
            <div style={{ position: 'relative' }}>
              <input type={showPassword ? 'text' : 'password'} placeholder={isEditing ? '留空则不修改密码' : (activeProvider ? `密码：${activeProvider.passwordTip}` : '密码 / 授权码')} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}
                className="h-9 px-3 rounded-lg outline-none text-sm w-full" style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-primary)', paddingRight: 36, fontFamily: 'var(--font-family-cn)', boxSizing: 'border-box' }} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, border: 'none', backgroundColor: 'transparent', cursor: 'pointer' }} aria-label={showPassword ? '隐藏密码' : '显示密码'}>
                {showPassword ? <EyeOff style={{ width: 16, height: 16, color: 'var(--color-text-muted)' }} /> : <Eye style={{ width: 16, height: 16, color: 'var(--color-text-muted)' }} />}
              </button>
            </div>
          </div>
        )}
       {form.auth_method === 'oauth2' && !isEditing && (
         <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, fontSize: 12, backgroundColor: 'var(--color-bg-white)', color: 'var(--color-text-muted)' }}>
           <span>已授权</span>
           <span style={{ marginLeft: 'auto', fontSize: 10, padding: '2px 6px', borderRadius: 4, backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', fontFamily: 'var(--font-mono)' }}>OAuth</span>
         </div>
       )}
       {(provider === 'gmail' || provider === 'outlook') && !isEditing && (
         <button type="button" onClick={() => handleOAuthLogin(provider as Exclude<ProviderKey, 'auto' | 'other'>)}
           style={{ display: 'flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', borderRadius: 8, fontSize: 12, fontWeight: 500, border: '0.6px solid var(--color-border)', color: 'var(--color-text-muted)', backgroundColor: 'var(--color-bg-white)', cursor: 'pointer' }}>
           <svg style={{ width: 14, height: 14 }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>
           OAuth 授权
         </button>
       )}
      </div>
      {activeProvider && (
        <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 12, lineHeight: '20px', display: 'flex', alignItems: 'flex-start', gap: 8, backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', color: 'var(--color-text-secondary)' }}>
          <span style={{ flexShrink: 0, fontWeight: 600, color: activeProvider.brand }}>{activeProvider.label}</span>
          <span style={{ fontFamily: 'var(--font-family-cn)' }}>{activeProvider.guide}</span>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
        <input type="checkbox" id="idle" checked={form.use_idle} onChange={e => setForm({ ...form, use_idle: e.target.checked })} style={{ accentColor: 'var(--color-primary)' }} />
        <label htmlFor="idle" style={{ fontSize: 12, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)', cursor: 'pointer' }}>启用 IMAP IDLE（实时推送）</label>
      </div>
    </>
  )
}

function detectProvider(email: string): ProviderKey {
  const domain = (email || '').split('@')[1]?.toLowerCase().trim() || ''
  if (!domain) return 'auto'
  for (const [key, p] of Object.entries(PROVIDER_CONFIG)) {
    if (p.domains.includes(domain)) return key as ProviderKey
  }
  return 'other'
}

function syncPct(prog?: SyncStatusData): number {
  if (!prog) return 0
  const { folders_total, folders_done, total, processed } = prog
  if (folders_total && folders_total > 0) {
    const folderFrac = total && total > 0 ? Math.min(1, (processed || 0) / total) : 0
    return Math.min(100, Math.round(((folders_done || 0) + folderFrac) / folders_total * 100))
  }
  if (total && total > 0) return Math.min(100, Math.round((processed || 0) / total * 100))
  return 0
}

function SyncProgressBar({ prog }: { prog?: SyncStatusData }) {
  const pct = syncPct(prog)
  // 刚开始（尚未抓取任何正文、未完成任何文件夹）时无确定进度，显示不确定态细条而非假 0%。
  const indeterminate = (prog?.total || 0) <= 0 && (prog?.folders_done || 0) <= 0
  const folderLabel = prog?.folders_total
    ? `文件夹 ${Math.min(prog.folders_total, (prog.folders_done || 0) + 1)}/${prog.folders_total} · ${prog.processed || 0}/${prog.total || 0} 封`
    : `${prog?.processed || 0}/${prog?.total || 0} 封`
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)', marginBottom: 4 }}>
        <span>{indeterminate ? '正在同步…' : folderLabel}</span>
        {!indeterminate && <span style={{ fontFamily: 'var(--font-mono)' }}>{pct}%</span>}
      </div>
      <div style={{ height: 6, borderRadius: 9999, overflow: 'hidden', backgroundColor: 'var(--color-bg-secondary)', position: 'relative' }}>
        {indeterminate ? (
          <div style={{ position: 'absolute', top: 0, bottom: 0, width: '40%', borderRadius: 9999, backgroundColor: 'var(--tech-cyan)', animation: 'indeterminate-slide 1.2s ease-in-out infinite' }} />
        ) : (
          <div style={{ height: '100%', width: `${pct}%`, backgroundColor: 'var(--tech-cyan)', borderRadius: 9999, transition: 'width var(--t-base) ease' }} />
        )}
      </div>
    </div>
  )
}

export function AccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const isMobile = useIsMobile()
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  // 右侧视图：init=初始化(7卡片) / add=添加表单 / edit=账号详情+修改
  const [rightView, setRightView] = useState<'init' | 'add' | 'edit'>('init')
  // 编辑表单默认折叠，点「修改账号」后展开于同步信息下方
  const [showModify, setShowModify] = useState(false)
  const [form, setForm] = useState<AccountFormState>({
     name: '', email: '', imap_host: '', imap_port: 993,
     smtp_host: '', smtp_port: 587, username: '', password: '', use_idle: true,
     access_token: '', token_type: '', expiry: '', scope: '', provider: '', auth_method: 'password',
    })
    const [deleteTarget, setDeleteTarget] = useState<number | null>(null)
    const [saving, setSaving] = useState(false)
    const [provider, setProvider] = useState<ProviderKey>('auto')
    const [showPassword, setShowPassword] = useState(false)
     const [syncStatus, setSyncStatus] = useState<Record<number, string>>({})
     const [syncProgress, setSyncProgress] = useState<Record<number, SyncStatusData>>({})
     const [lastSyncedAt, setLastSyncedAt] = useState<Record<number, number>>({})
     const [errorSince, setErrorSince] = useState<Record<number, number>>({})

     useSSE(undefined, undefined, (data: SyncStatusData) => {
       if (!data.account_id) return
       const id = Number(data.account_id)
        setSyncStatus(prev => ({ ...prev, [id]: data.status }))
        if (data.status === 'syncing') {
          setSyncProgress(prev => ({ ...prev, [id]: data }))
        } else {
          setSyncProgress(prev => { const next = { ...prev }; delete next[id]; return next })
        }
       if (data.last_synced_at) {
         setLastSyncedAt(prev => { const next = { ...prev }; next[id] = data.last_synced_at!; return next })
       }
       if (data.status === 'error') {
         setErrorSince(prev => prev[id] ? prev : { ...prev, [id]: Date.now() })
       } else if (data.status === 'ok') {
         setErrorSince(prev => { const n = { ...prev }; delete n[id]; return n })
       }
     })

   const oauthProviders = ['gmail', 'outlook'] as const

   const configFor = (key: ProviderKey): ActiveProvider =>
     key === 'auto' || key === 'other' ? null : PROVIDER_CONFIG[key]

   const activeProvider = configFor(provider === 'auto' ? detectProvider(form.email) : provider)

   const resetForm = () => {
     setForm({ name: '', email: '', imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 587, username: '', password: '', use_idle: true, access_token: '', token_type: '', expiry: '', scope: '', provider: '', auth_method: 'password' })
     setProvider('auto')
     setShowPassword(false)
   }

    // 回到初始化界面（左下角「添加」按钮 / 添加表单「返回」）
    const goToInit = () => {
      resetForm()
      setSelectedId(null)
      setShowModify(false)
      setRightView('init')
    }

   const handleOAuthLogin = async (key: Exclude<ProviderKey, 'auto' | 'other'>) => {
     try {
       const apiUrl = typeof window !== 'undefined' ? window.location.origin : ''
       const resp = await api.oauth.authUrl(key, `${apiUrl}/oauth/callback`)
       if (!resp?.auth_url) { toast.error('未配置 OAuth 客户端凭据'); return }
       sessionStorage.setItem('oauth_state', resp.state)
       sessionStorage.setItem('oauth_provider', key)
       window.location.href = resp.auth_url
     } catch (e: any) {
       toast.error(e.message || 'OAuth 授权失败')
     }
   }

    const applyProviderHosts = (key: Exclude<ProviderKey, 'auto' | 'other'>) => {
      const p = PROVIDER_CONFIG[key]
      setProvider(key)
      setForm(f => ({
        ...f,
        provider: key,
        imap_host: p.imapHost, imap_port: p.imapPort,
        smtp_host: p.smtpHost, smtp_port: p.smtpPort,
      }))
    }

   const handleEmailChange = (v: string) => {
     const detected = detectProvider(v)
     if (detected !== 'auto' && detected !== 'other' && provider === 'auto') {
       applyProviderHosts(detected)
       setForm(f => ({ ...f, email: v, name: f.name || PROVIDER_CONFIG[detected].nameHint }))
     } else {
       setForm(f => ({ ...f, email: v }))
     }
   }

    const load = async (autoSelect = false): Promise<Account[]> => {
      setLoading(true)
      let list: Account[] = []
      try {
        list = (await api.accounts.list()) ?? []
        setAccounts(list)
        // 打开弹窗时自动选择：有账号→选中第一个+详情；无账号→初始化（仅 open 触发）
        if (autoSelect) {
          if (list.length > 0) {
            setSelectedId(prev => prev ?? list[0].id)
            fillForm(list[0])
            setRightView('edit')
          } else {
            setRightView('init')
          }
        }
      } catch {}
      setLoading(false)
      // 用真实同步状态初始化徽标，避免打开弹窗时一律显示「IDLE·实时」
      api.sync.statusDetail().then(d => {
        setSyncStatus(prev => {
          const next = { ...prev }
          for (const [k, v] of Object.entries(d || {})) {
            const id = Number(k)
            if (id && v && v.status) next[id] = v.status
          }
          return next
        })
      }).catch(() => {})
      return list
    }
   useEffect(() => { if (open) load(true) }, [open])

   // 后端一次同步在 <1s 内发完全部 sync:status 事件（含最终 ok）。若 SSE 恰在重连间隙，
   // 前端可能只收到中间的「syncing」而漏掉「ok」，弹窗会一直停在过期百分比（如 17%）。
   // 打开期间周期性回读真实状态自愈：非 syncing 时清除过期进度，避免卡在旧显示。
   useEffect(() => {
     if (!open) return
     const refetchSync = () => {
       api.sync.statusDetail().then(d => {
         for (const [k, v] of Object.entries(d || {})) {
           const id = Number(k)
           if (!id || !v || !v.status) continue
           setSyncStatus(prev => ({ ...prev, [id]: v.status }))
           if (v.status !== 'syncing') {
             setSyncProgress(prev => { const n = { ...prev }; delete n[id]; return n })
           }
         }
       }).catch(() => {})
     }
     const timer = setInterval(refetchSync, 10000)
     return () => clearInterval(timer)
   }, [open])

   useEffect(() => {
     if (!open) { resetForm(); setSelectedId(null); setShowModify(false); setRightView('init') }
   }, [open])

const handleCreate = async () => {
      if (!form.email || !form.imap_host || !form.smtp_host) { toast.error('请填写邮箱地址和服务器信息'); return }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { toast.error('邮箱格式不正确'); return }
      if (!Number.isInteger(form.imap_port) || form.imap_port < 1 || form.imap_port > 65535) { toast.error('IMAP 端口需为 1-65535 的整数'); return }
      if (!Number.isInteger(form.smtp_port) || form.smtp_port < 1 || form.smtp_port > 65535) { toast.error('SMTP 端口需为 1-65535 的整数'); return }
      if ((form.auth_method || 'password') !== 'oauth2' && !form.username.trim()) { toast.error('请填写用户名'); return }
      setSaving(true)
     try {
       const result = await api.accounts.create({
         name: form.name, email: form.email, imap_host: form.imap_host,
         imap_port: form.imap_port, smtp_host: form.smtp_host, smtp_port: form.smtp_port,
         username: form.username, password: form.password || undefined, use_idle: form.use_idle,
         auth_method: form.auth_method || 'password',
         provider: form.provider || '',
         access_token: form.access_token || undefined,
         token_type: form.token_type || undefined,
         expiry: form.expiry || undefined,
         scope: form.scope || undefined,
       })
       toast.success('账号添加成功，正在同步邮件…')
       const newId = result?.id
       if (newId) {
         setSelectedId(newId)
         setRightView('edit')
         setShowModify(false)
         fillForm(result!)
         setAccounts(prev => prev.some(a => a.id === newId) ? prev : [...prev, result!])
       }
       load()
       const bc = new BroadcastChannel('lzmail_accounts'); bc.postMessage({ type: 'accounts:updated' }); bc.close()
     } catch (e: any) {
       toast.error(e.message || '添加失败')
     } finally {
       setSaving(false)
     }
   }

   const handleDelete = (id: number) => { setDeleteTarget(id) }
    const handleConfirmDelete = async () => {
      if (deleteTarget === null) return
      const deleted = deleteTarget
      const wasSelected = selectedId === deleted
      try {
        await api.accounts.delete(deleted)
        toast.success('账号已删除')
         try { const bc = new BroadcastChannel('lzmail_accounts'); bc.postMessage({ type: 'accounts:updated' }); bc.close() } catch {}
        if (wasSelected) { setSelectedId(null); resetForm() }
        const list = await load()
        if (list.length === 0) {
          goToInit()
        } else if (wasSelected) {
          setSelectedId(list[0].id)
          setRightView('edit')
          setShowModify(false)
          fillForm(list[0])
        }
      } catch (e: any) { toast.error(e.message || '删除失败') }
      finally { setDeleteTarget(null) }
    }

   const fillForm = (a: Account) => {
     setForm({
       name: a.name || '', email: a.email, imap_host: a.imap_host,
       imap_port: a.imap_port, smtp_host: a.smtp_host, smtp_port: a.smtp_port,
       username: a.username, password: '', use_idle: a.use_idle,
       access_token: '', token_type: '', expiry: '', scope: '', provider: a.provider || '', auth_method: a.auth_method || 'password',
     })
     setProvider(detectProvider(a.email))
     setShowPassword(false)
   }

   const handleSelectAccount = (a: Account) => {
     setSelectedId(a.id)
     setRightView('edit')
     setShowModify(false)
     fillForm(a)
   }

   const handleSaveEdit = async () => {
      if (!selectedId || !form.email || !form.imap_host || !form.smtp_host) { toast.error('请填写邮箱地址和服务器信息'); return }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { toast.error('邮箱格式不正确'); return }
      if (!Number.isInteger(form.imap_port) || form.imap_port < 1 || form.imap_port > 65535) { toast.error('IMAP 端口需为 1-65535 的整数'); return }
      if (!Number.isInteger(form.smtp_port) || form.smtp_port < 1 || form.smtp_port > 65535) { toast.error('SMTP 端口需为 1-65535 的整数'); return }
      if ((form.auth_method || 'password') !== 'oauth2' && !form.username.trim()) { toast.error('请填写用户名'); return }
      setSaving(true)
     try {
       await api.accounts.update(selectedId, {
         name: form.name, email: form.email, imap_host: form.imap_host,
         imap_port: form.imap_port, smtp_host: form.smtp_host, smtp_port: form.smtp_port,
         username: form.username, password: form.password || undefined, use_idle: form.use_idle,
         auth_method: form.auth_method || 'password',
         provider: form.provider || undefined,
       })
       load()
       setShowModify(false)
       toast.success('账号已更新')
     } catch (e: any) {
       toast.error(e.message || '保存失败')
     } finally {
       setSaving(false)
     }
   }

   const getSyncBadge = (a: Account, state: string, mode: string) => {
     if (state === 'syncing') return { label: '同步中', color: 'var(--color-warning)', bg: 'var(--color-warning-soft)', dotColor: 'var(--color-warning)' }
     if (state === 'error') return { label: '异常', color: 'var(--color-error)', bg: 'var(--color-error-soft)', dotColor: 'var(--color-error)' }
     if (mode === 'poll') return { label: '轮询 · 1分钟', color: 'var(--color-text-muted)', bg: 'var(--color-bg-secondary)', dotColor: 'var(--color-text-muted)' }
     return { label: 'IDLE · 实时', color: 'var(--color-success)', bg: 'var(--color-success-soft)', dotColor: 'var(--color-success)' }
   }

   const formatLastSync = (ts: number) => {
     if (!ts) return ''
     const d = new Date(ts * 1000)
     const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
     const diff = Math.floor((Date.now() / 1000) - ts)
     let rel: string
     if (diff < 60) rel = '刚刚'
     else if (diff < 3600) rel = `${Math.floor(diff / 60)} 分钟前`
     else if (diff < 86400) rel = `${Math.floor(diff / 3600)} 小时前`
     else rel = `${Math.floor(diff / 86400)} 天前`
     return `${dateStr} · ${rel}`
   }

   useEffect(() => {
     if (open) {
       document.body.style.overflow = 'hidden'
     } else {
       document.body.style.overflow = ''
     }
     return () => { document.body.style.overflow = '' }
   }, [open])

   useEffect(() => {
     const handler = (e: KeyboardEvent) => {
       if (e.key === 'Escape') onClose()
     }
     if (open) window.addEventListener('keydown', handler)
     return () => window.removeEventListener('keydown', handler)
   }, [open, onClose])

   if (!open) return null

   const isEditing = selectedId !== null
   const selectedAccount = accounts.find(a => a.id === selectedId)

   return (
     <Modal
       open={open}
       onClose={onClose}
        icon={<User style={{ fontSize: 26, width: 26, height: 26, color: 'var(--color-primary)' }} />}
       title="账号管理"
       subtitle={rightView === 'edit' && isEditing ? `编辑：${selectedAccount?.name || selectedAccount?.email || ''}` : '添加新的邮箱账号'}
       width={1000}
       height="85vh"
       maxHeight={700}
     >
        {/* Body: Left list + Right form */}
        <div style={{ flex: 1, minHeight: 0, gap: isMobile ? 12 : 20, display: 'flex', flexDirection: isMobile ? 'column' : 'row', padding: isMobile ? '12px 16px' : '20px 24px' }}>
             {/* Left: Account list */}
              <nav style={isMobile
                ? { width: '100%', flexShrink: 0, backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border-soft)', borderRadius: 12, padding: 8, display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'stretch' }
                : { width: 240, flexShrink: 0, backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border-soft)', borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {/* 账号列表（可滚动） */}
                <div style={isMobile
                  ? { display: 'flex', flexDirection: 'row', gap: 8, overflowX: 'auto', flex: 1, minWidth: 0 }
                  : { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 0 }}>
                  {loading && accounts.length === 0 ? (
                    <div style={{ padding: '12px 14px', fontSize: 13, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)', whiteSpace: 'nowrap' }}>加载中...</div>
                  ) : accounts.length === 0 ? (
                    <div style={{ padding: '12px 14px', fontSize: 12, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)', whiteSpace: 'nowrap' }}>暂无账号，点击下方添加</div>
                  ) : (
                accounts.map(a => {
                  const isSelected = selectedId === a.id
                  const state = syncStatus[a.id]
                  const prog = syncProgress[a.id]
                  const syncState = getSyncBadge(a, state, prog?.mode || (a.use_idle ? 'idle' : 'poll'))
                  const isSyncing = state === 'syncing'
                  return (
                    <button
                      key={a.id}
                      onClick={() => handleSelectAccount(a)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        height: 52,
                        padding: isMobile ? '0 10px' : '0 12px',
                        borderRadius: 10,
                        backgroundColor: isSelected ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        width: isMobile ? 'auto' : '100%',
                        flexShrink: 0,
                        textAlign: 'left',
                        transition: 'all var(--transition-base)',
                        boxShadow: isSelected ? 'inset 0 0 0 0.6px rgba(var(--tech-cyan-rgb), 0.25)' : 'none',
                      }}
                    >
                      <AccountAvatar account={a} size={32} />
                      <div style={{ flex: 1, minWidth: 0, maxWidth: isMobile ? 150 : undefined }}>
                        <div style={{ fontSize: 13, fontWeight: 500, color: isSelected ? 'var(--tech-cyan)' : 'var(--color-text-primary)', fontFamily: 'var(--font-display)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {a.name || a.email}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {a.email}
                        </div>
                        {isSyncing && prog && (
                          <div style={{ marginTop: 4, height: 3, borderRadius: 9999, overflow: 'hidden', backgroundColor: 'var(--color-bg-secondary)', position: 'relative' }}>
                            {(prog.total || 0) <= 0 && (prog.folders_done || 0) <= 0 ? (
                              <div style={{ position: 'absolute', top: 0, bottom: 0, width: '40%', borderRadius: 9999, backgroundColor: 'var(--tech-cyan)', animation: 'indeterminate-slide 1.2s ease-in-out infinite' }} />
                            ) : (
                              <div style={{ height: '100%', width: `${syncPct(prog)}%`, backgroundColor: 'var(--tech-cyan)', borderRadius: 9999 }} />
                            )}
                          </div>
                        )}
                      </div>
                      {!isMobile && (
                        <div style={{ width: 6, height: 6, borderRadius: 9999, backgroundColor: syncState.dotColor, flexShrink: 0, animation: isSyncing ? 'pulse 1.5s ease infinite' : 'none' }}></div>
                      )}
                    </button>
                  )
                })
                  )}
                </div>
                <button onClick={goToInit} type="button"
                  style={isMobile
                    ? { display: 'flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', borderRadius: 8, fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer', border: 'none', flexShrink: 0, fontFamily: 'var(--font-family-cn)', backgroundColor: 'rgba(var(--tech-cyan-rgb), 0.10)', color: 'var(--tech-cyan)', boxShadow: 'inset 0 0 0 0.6px rgba(var(--tech-cyan-rgb), 0.25)' }
                    : { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%', height: 38, borderRadius: 8, fontSize: 13, cursor: 'pointer', border: 'none', flexShrink: 0, fontFamily: 'var(--font-family-cn)', backgroundColor: 'rgba(var(--tech-cyan-rgb), 0.10)', color: 'var(--tech-cyan)', boxShadow: 'inset 0 0 0 0.6px rgba(var(--tech-cyan-rgb), 0.25)', marginTop: 8 }}>
                  <Plus style={{ width: 16, height: 16 }} />
                  添加
                </button>
              </nav>

            {/* Right: Init / Form / Detail */}
            <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', paddingRight: 4 }}>
              {rightView === 'init' ? (
                <div style={{ backgroundColor: 'var(--color-bg-white)', border: '0.6px solid var(--color-border)', borderRadius: 14, padding: 12 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {INIT_CARDS.map((card) => {
                      const isCustom = card.key === 'custom'
                      return (
                        <button
                          key={card.key}
                          type="button"
                          onClick={() => {
                            if (card.key === 'custom' || card.key === 'other') {
                              setProvider('other')
                              setForm(f => ({ ...f, provider: 'other', imap_host: '', smtp_host: '' }))
                            } else {
                              applyProviderHosts(card.key as Exclude<ProviderKey, 'auto' | 'other'>)
                            }
                            setRightView('add')
                          }}
                          style={{
                            gridColumn: isCustom ? '1 / -1' : 'auto',
                            display: 'flex', flexDirection: isCustom ? 'row' : 'column',
                            alignItems: 'center', justifyContent: 'center',
                            gap: isCustom ? 0 : 7,
                            width: '100%',
                            padding: isCustom ? '15px 12px' : '20px 10px',
                            border: '0.6px solid var(--color-border)',
                            borderRadius: 12,
                            cursor: 'pointer',
                            backgroundColor: 'transparent',
                            textAlign: 'center',
                            transition: 'background-color var(--transition-base), border-color var(--transition-base)',
                          }}
                          onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'rgba(var(--tech-cyan-rgb), 0.04)'; e.currentTarget.style.borderColor = 'rgba(var(--tech-cyan-rgb), 0.25)' }}
                          onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.borderColor = 'var(--color-border)' }}
                        >
                          {isCustom ? (
                            <span style={{ fontSize: 17, fontWeight: 600, color: card.titleColor, fontFamily: 'var(--font-display)' }}>{card.title}</span>
                          ) : (
                            <>
                              <span className="shrink-0 flex items-center justify-center" style={{ width: 48, height: 48, flexShrink: 0 }}>
                                <BrandLogo provider={card.key === 'other' ? 'exchange' : card.key} size={42} />
                              </span>
                              <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, alignItems: 'center' }}>
                                <span style={{ fontSize: 16, fontWeight: 600, color: card.titleColor, fontFamily: 'var(--font-display)', lineHeight: 1.2 }}>{card.title}</span>
                                {card.subtitle && (
                                  <span style={{ fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)' }}>{card.subtitle}</span>
                                )}
                              </span>
                            </>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : rightView === 'add' ? (
              <div className="p-1" style={{ paddingBottom: 16 }}>
                <div className="p-5 rounded-[12px]" style={{ backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border-soft)' }}>
                  <AccountFormFields
                    form={form}
                    provider={provider}
                    showPassword={showPassword}
                    isEditing={false}
                    isMobile={isMobile}
                    setForm={setForm}
                    setShowPassword={setShowPassword}
                    handleEmailChange={handleEmailChange}
                    activeProvider={activeProvider}
                    handleOAuthLogin={handleOAuthLogin}
                  />
                  <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
                    <button onClick={goToInit} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 16px', height: 40, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-family-cn)' }}>
                      <ArrowLeft style={{ width: 14, height: 14 }} />
                      返回
                    </button>
                    <button onClick={() => resetForm()} style={{ padding: '0 16px', height: 40, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-family-cn)' }}>
                      重置
                    </button>
                    <button onClick={handleCreate} disabled={saving}
                      style={{ padding: '0 16px', height: 40, backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: 'none', opacity: saving ? 0.5 : 1, fontFamily: 'var(--font-display)', boxShadow: '0 4px 18px rgba(var(--tech-cyan-rgb), 0.25)' }}>
                      {saving ? '保存中...' : '保存账号'}
                    </button>
                  </div>
                </div>
              </div>
              ) : isEditing && selectedAccount ? (
              <div className="p-1" style={{ paddingBottom: 16 }}>
                {/* 账号详情：同步状态 + 信息 + 立即同步/修改账号/删除账号 */}
                <div className="p-5 rounded-[12px]" style={{ backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border-soft)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--color-border-soft)' }}>
                    <div style={{ width: 6, height: 6, borderRadius: 9999, backgroundColor: syncStatus[selectedAccount.id] === 'syncing' ? 'var(--color-warning)' : syncStatus[selectedAccount.id] === 'error' ? 'var(--color-error)' : 'var(--color-success)', animation: syncStatus[selectedAccount.id] === 'syncing' ? 'pulse 1.5s ease infinite' : 'none' }}></div>
                    <span style={{ fontSize: 13, color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)' }}>
                      {syncStatus[selectedAccount.id] === 'syncing' ? '同步中' : syncStatus[selectedAccount.id] === 'error' ? '连接异常' : `已同步 ${formatLastSync(lastSyncedAt[selectedAccount.id] || 0)}`}
                    </span>
                  </div>
                  {syncStatus[selectedAccount.id] === 'syncing' && syncProgress[selectedAccount.id] && (
                    <div style={{ marginBottom: 16 }}>
                      <SyncProgressBar prog={syncProgress[selectedAccount.id]} />
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 12 }}>
                    {[
                      { label: '认证方式', value: selectedAccount.auth_method === 'oauth2' ? 'OAuth 2.0' : '授权码' },
                      { label: 'IMAP 服务器', value: `${selectedAccount.imap_host}:${selectedAccount.imap_port}` },
                      { label: 'SMTP 服务器', value: `${selectedAccount.smtp_host}:${selectedAccount.smtp_port}` },
                      { label: '同步模式', value: syncProgress[selectedAccount.id]?.mode === 'poll' ? 'Poll · 1分钟' : 'IDLE 实时' },
                    ].map(item => (
                      <div key={item.label} style={{ borderRadius: 8, padding: '10px 12px', backgroundColor: 'var(--color-bg-white)' }}>
                        <div style={{ fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-family-cn)' }}>{item.label}</div>
                        <div style={{ fontSize: 13, fontWeight: 500, marginTop: 2, color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)' }}>{item.value}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                    <button onClick={() => api.sync.account(selectedAccount.id).then(() => toast.success('同步已启动')).catch(e => toast.error(e.message || '同步失败'))}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 14px', height: 36, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)' }}>
                      <RefreshCw style={{ width: 14, height: 14 }} />
                      立即同步
                    </button>
                    <button onClick={() => setShowModify(true)}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 14px', height: 36, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)' }}>
                      <Edit style={{ width: 14, height: 14 }} />
                      修改账号
                    </button>
                    <button onClick={() => handleDelete(selectedAccount.id)}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 14px', height: 36, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-error-soft)', border: '0.6px solid color-mix(in srgb, var(--color-error) 30%, transparent)', color: 'var(--color-error)', fontFamily: 'var(--font-display)' }}>
                      <Trash2 style={{ width: 14, height: 14 }} />
                      删除账号
                    </button>
                  </div>
                </div>

                {/* 修改账号表单：显示在同步信息下方，默认折叠 */}
                {showModify && (
                  <div className="p-5 rounded-[12px] mt-4" style={{ backgroundColor: 'var(--color-bg-secondary)', border: '0.6px solid var(--color-border-soft)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-primary)', fontFamily: 'var(--font-family-cn)', marginBottom: 12 }}>修改账号</div>
                    <AccountFormFields
                      form={form}
                      provider={provider}
                      showPassword={showPassword}
                      isEditing={true}
                      isMobile={isMobile}
                      setForm={setForm}
                      setShowPassword={setShowPassword}
                      handleEmailChange={handleEmailChange}
                      activeProvider={activeProvider}
                      handleOAuthLogin={handleOAuthLogin}
                    />
                    <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
                      <button onClick={() => setShowModify(false)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 16px', height: 40, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-family-cn)' }}>
                        <ArrowLeft style={{ width: 14, height: 14 }} />
                        返回
                      </button>
                      <button onClick={() => selectedAccount && fillForm(selectedAccount)} style={{ padding: '0 16px', height: 40, borderRadius: 8, fontSize: 13, cursor: 'pointer', backgroundColor: 'var(--color-bg-white)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)', fontFamily: 'var(--font-family-cn)' }}>
                        重置
                      </button>
                      <button onClick={handleSaveEdit} disabled={saving}
                        style={{ padding: '0 16px', height: 40, backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: 'none', opacity: saving ? 0.5 : 1, fontFamily: 'var(--font-display)', boxShadow: '0 4px 18px rgba(var(--tech-cyan-rgb), 0.25)' }}>
                        {saving ? '保存中...' : '保存修改'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              ) : null}
           </div>
         </div>

         <DeleteConfirm
           open={deleteTarget !== null}
           title="删除账号"
           message={selectedAccount ? `确定删除账号「${selectedAccount.name || selectedAccount.email}」吗？本地已同步的邮件仍会保留，但该账号将不再同步。` : '确定删除该账号吗？'}
           confirmText="删除"
           onConfirm={handleConfirmDelete}
           onCancel={() => setDeleteTarget(null)}
         />
     </Modal>
   )
}