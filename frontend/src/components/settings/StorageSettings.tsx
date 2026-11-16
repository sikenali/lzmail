'use client'
import { useState, useEffect, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import { useSettings } from '@/hooks/useSettings'
import { api } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { Seg } from '@/components/ui/Seg'
import { DeleteConfirm } from '@/components/DeleteConfirm'
import type { MailStats, StorageTreeNode } from '@/types'
import { Folder, FileText, RefreshCw, Trash2, Edit, Contact } from '@/lib/icons'

type DirNode = { name: string; is_dir: boolean; path: string; subdirs?: DirNode[] }

function DirTree({ entries, onSelect, selected, depth = 0 }: {
  entries: DirNode[]; onSelect: (path: string) => void; selected: string; depth?: number
}) {
  return (
    <div className="space-y-0.5">
      {entries.map(e => {
        const isSelected = selected === e.path
        return (
          <div key={e.path}>
            <button
              onClick={() => e.is_dir && onSelect(e.path)}
              className="flex items-center gap-2 w-full text-left px-2 py-1.5 rounded-[6px] text-[12px] transition-colors hover:bg-[var(--accent)]"
              style={{
                backgroundColor: isSelected ? 'rgba(var(--tech-cyan-rgb), 0.10)' : 'transparent',
                color: isSelected ? 'var(--tech-cyan)' : 'var(--foreground-secondary)',
                paddingLeft: `${12 + depth * 16}px`,
                cursor: e.is_dir ? 'pointer' : 'default',
              }}
            >
              {e.is_dir ? (
                <Folder className="w-[15px] h-[15px] shrink-0" style={{ color: 'var(--brand-gold-strong)' }} />
              ) : (
                <FileText className="w-[15px] h-[15px] shrink-0" style={{ color: 'var(--foreground-tertiary)' }} />
              )}
              <span className="truncate">{e.name}</span>
            </button>
            {e.subdirs && e.subdirs.length > 0 && (
              <DirTree entries={e.subdirs} onSelect={onSelect} selected={selected} depth={depth + 1} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function StorageTreeView({ root, accounts }: { root: StorageTreeNode; accounts: Array<{ id: number; name?: string; email: string }> }) {
  const accountMap = useMemo(() => new Map(accounts.map(a => [a.id, a])), [accounts])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([root.path]))
  const [files, setFiles] = useState<Record<string, Array<{ name: string; is_dir: boolean; path: string }>>>({})
  const [loading, setLoading] = useState<Record<string, boolean>>({})

  // 根目录变化（切换归档路径 / 刷新）时重置：默认展开根 + 各账号层，年份折叠。
  useEffect(() => {
    const s = new Set<string>([root.path])
    ;(root.children ?? []).forEach(c => s.add(c.path))
    setExpanded(s)
    setFiles({})
    setLoading({})
  }, [root.path])

  const loadMonthFiles = async (path: string) => {
    if (files[path] || loading[path]) return
    setLoading(l => ({ ...l, [path]: true }))
    try {
      const res = await api.storage.list(path)
      const eml = (res.entries ?? []).filter(e => !e.is_dir && e.name.toLowerCase().endsWith('.eml'))
      setFiles(f => ({ ...f, [path]: eml }))
    } catch {
      setFiles(f => ({ ...f, [path]: [] }))
    } finally {
      setLoading(l => ({ ...l, [path]: false }))
    }
  }

  const toggle = (path: string) => setExpanded(prev => {
    const next = new Set(prev)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    return next
  })

  const labelOf = (node: StorageTreeNode, depth: number) => {
    if (depth === 1) {
      const acc = accountMap.get(Number(node.name))
      if (acc) return acc.email || acc.name || node.name
    }
    if (depth === 2) return `${node.name}年`
    if (depth === 3) return `${Number(node.name)}月`
    return node.name
  }

  const sortChildren = (children: StorageTreeNode[], childDepth: number) => {
    // 年份/月份最近在前（降序）；账号层保持升序。
    if (childDepth === 2 || childDepth === 3) {
      return [...children].sort((a, b) => Number(b.name) - Number(a.name))
    }
    return children
  }

  const renderNode = (node: StorageTreeNode, depth: number) => {
    const isDir = node.is_dir
    const isMonth = depth === 3
    const open = expanded.has(node.path)
    const monthFiles = files[node.path]

    return (
      <div key={node.path}>
        <button
          onClick={() => {
            if (!isDir) return
            toggle(node.path)
            if (isMonth && !open) loadMonthFiles(node.path)
          }}
          className="flex items-center gap-2 w-full text-left px-2 py-1.5 rounded-[6px] text-[12px] transition-colors hover:bg-[var(--accent)]"
          style={{
            paddingLeft: `${12 + depth * 20}px`,
            color: isDir ? 'var(--foreground)' : 'var(--foreground-secondary)',
            cursor: isDir ? 'pointer' : 'default',
          }}
        >
          {isDir ? (
            <Folder className="w-[15px] h-[15px] shrink-0" style={{ color: 'var(--brand-gold-strong)' }} />
          ) : (
            <FileText className="w-[15px] h-[15px] shrink-0" style={{ color: 'var(--foreground-tertiary)' }} />
          )}
          <span className="truncate">{labelOf(node, depth)}{isDir ? '/' : ''}</span>
          {isDir && (node.file_count ?? 0) > 0 && (
            <span className="ml-auto shrink-0 text-[11px]" style={{ color: 'var(--foreground-tertiary)' }}>
              · {node.file_count} 封
            </span>
          )}
          {isMonth && loading[node.path] && (
            <span className="ml-auto shrink-0 text-[11px]" style={{ color: 'var(--muted-foreground)' }}>加载中...</span>
          )}
        </button>
        {open && node.children && node.children.length > 0 && (
          <div className="mt-[3px] space-y-[3px]">
            {sortChildren(node.children, depth + 1).map(c => renderNode(c, depth + 1))}
          </div>
        )}
        {open && isMonth && monthFiles && (
          monthFiles.length > 0 ? (
            <div className="mt-[3px] space-y-[3px]">
              {monthFiles.map(f => renderNode({ name: f.name, is_dir: false, path: f.path }, depth + 1))}
            </div>
          ) : (
            <div className="py-1 text-[11px]" style={{ paddingLeft: `${12 + (depth + 1) * 20}px`, color: 'var(--foreground-tertiary)' }}>
              暂无邮件
            </div>
          )
        )}
      </div>
    )
  }

  return renderNode(root, 0)
}

export function StorageSettings() {
  const [stats, setStats] = useState<MailStats | null>(null)
  const { settings, loading: settingsLoading, setSetting } = useSettings()
  const [accounts, setAccounts] = useState<Array<{ id: number; name?: string; email: string }>>([])
  const [editingPath, setEditingPath] = useState(false)
  const [pathInput, setPathInput] = useState('')
  const [dirEntries, setDirEntries] = useState<DirNode[]>([])
  const [dirLoading, setDirLoading] = useState(false)
  const [dirError, setDirError] = useState('')
  const [treeOpen, setTreeOpen] = useState(false)
  const treeRef = useRef<HTMLDivElement>(null)
  const [storageRoot, setStorageRoot] = useState<StorageTreeNode | null>(null)
  const [cleanupAccountId, setCleanupAccountId] = useState<number>(0)
  const [cleanupConfirm, setCleanupConfirm] = useState<{ acc: { id: number; name?: string; email: string }; days: number; count: number } | null>(null)

  const archiveDir = settings.archive_dir || ''
  const archivePath = settings.archive_path || archiveDir || ''
  const hasAccount = accounts.length > 0

  useEffect(() => {
    const loadAccounts = () => {
      api.accounts.list().then(d => setAccounts(d ?? [])).catch(() => {})
    }
    loadAccounts()
    const ch = new BroadcastChannel('lzmail_accounts')
    const handler = (e: MessageEvent) => {
      if (e.data?.type === 'accounts:updated') loadAccounts()
    }
    ch.addEventListener('message', handler)
    return () => ch.close()
  }, [])

  useEffect(() => {
    api.mails.stats().then(d => setStats(d ?? null)).catch(() => {})
  }, [])

  useEffect(() => {
    // 目录树必须在设置（服务端真实归档路径）加载完成后拉取，
    // 否则会用浏览器默认推断路径（/home/user/...）请求导致 400。
    if (settingsLoading) return
    api.storage.tree(archivePath).then(res => setStorageRoot(res.root)).catch(() => setStorageRoot(null))
  }, [archivePath, settingsLoading])

  const pathInputTouched = useRef(false)
  const reloadTree = () => {
    api.storage.tree(archivePath).then(res => setStorageRoot(res.root)).catch(() => setStorageRoot(null))
  }
  useEffect(() => {
    if (archivePath && !pathInputTouched.current) setPathInput(archivePath)
  }, [archivePath])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (treeRef.current && !treeRef.current.contains(e.target as Node)) setTreeOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const loadDirTree = async (path: string) => {
    if (!path) return
    setDirLoading(true); setDirError('')
    try {
      const res = await api.storage.list(path)
      setDirEntries(res.entries ?? []); setTreeOpen(true)
    } catch (e: any) { setDirError(e.message); setDirEntries([]) }
    finally { setDirLoading(false) }
  }

  const handleStartEdit = () => {
    if (!hasAccount) { toast.error('请先添加邮箱账号后再修改归档目录'); return }
    setPathInput(archivePath); setEditingPath(true)
    loadDirTree(archiveDir)
  }
  const handleSavePath = async () => {
    const p = pathInput.trim()
    if (!p) return
    try {
      await api.settings.set({ archive_path: p })
      setSetting('archive_path', p) // 同步本地 settings，立即刷新显示的归档路径与目录树（幂等）
      toast.success('归档目录已更新，重启服务后生效')
      setEditingPath(false)
      setTreeOpen(false)
    } catch (e: any) {
      toast.error(e?.message || '归档目录保存失败')
    }
  }
  const handleCancelEdit = () => { setEditingPath(false); setTreeOpen(false); setDirError('') }
  const handleSelectDir = (path: string) => { setPathInput(path); loadDirTree(path) }

  const storageBytes = stats?.storage_bytes ?? 0
  const emlBytes = stats?.eml_bytes ?? 0
  const totalBytes = storageBytes + emlBytes
  const totalEmails = stats?.total_emails ?? 0
  const storageCap = stats?.storage_limit || 0
  const storagePct = storageCap > 0 ? Math.min((totalBytes / storageCap) * 100, 100) : 0
  const contactCount = stats?.contact_count ?? 0

  const cleanupDays = parseInt(settings.auto_cleanup_days || '30')

  return (
    <div className="settings-view">
      <section className="theme-card">
        <h3 className="card-title">存储管理</h3>
        <div style={{ padding: '0 4px' }}>
        <div style={{ padding: '20px 24px', borderBottom: '0.6px solid var(--color-border-soft)' }}>
          <div className="storage-dir-row">
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--foreground)', fontFamily: 'var(--font-display)' }}>归档根目录</div>
              <div style={{ fontSize: 12, color: 'var(--foreground-tertiary)' }}>邮件 .eml 文件与附件的存储路径</div>
            </div>
            {!editingPath ? (
              <button onClick={handleStartEdit} disabled={!hasAccount} title={!hasAccount ? '请先添加邮箱账号' : '点击修改归档目录'}
                className="storage-dir-btn"
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, fontSize: 13, fontWeight: 500, backgroundColor: 'var(--accent)', border: '0.6px solid var(--color-border)', color: 'var(--foreground-secondary)', opacity: hasAccount ? 1 : 0.5, cursor: hasAccount ? 'pointer' : 'not-allowed', transition: 'all 0.2s' }}>
                <Folder style={{ fontSize: 16, width: 16, height: 16, flexShrink: 0, color: 'var(--gold)' }} />
                <span className="storage-dir-path" style={{ fontFamily: 'monospace' }}>{hasAccount ? archivePath : '添加账号后显示'}</span>
                <Edit style={{ fontSize: 14, width: 14, height: 14, flexShrink: 0, color: 'var(--foreground-tertiary)' }} />
              </button>
            ) : (
              <div className="flex-1 max-w-[600px] ml-8 storage-path-edit">
                <div className="flex items-center gap-2">
                  <input value={pathInput} onChange={e => { pathInputTouched.current = true; setPathInput(e.target.value) }}
                    className="flex-1 h-10 px-3 rounded-lg outline-none text-[13px] font-mono bg-transparent"
                    style={{ border: '0.6px solid var(--color-border)', color: 'var(--foreground)' }}
                    placeholder="输入归档路径，如 ~/lzmail/archives" />
                  <button onClick={handleSavePath} className="px-3 h-10 rounded-lg text-[12px] font-medium transition-all" style={{ backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)', fontFamily: 'var(--font-display)' }}>确定</button>
                  <button onClick={handleCancelEdit} className="px-3 h-10 rounded-lg text-[12px] font-medium transition-all" style={{ border: '0.6px solid var(--color-border)', color: 'var(--foreground-tertiary)' }}>取消</button>
                </div>
                <div className="relative mt-2" ref={treeRef}>
                  {dirLoading && <div className="text-[12px] py-2" style={{ color: 'var(--muted-foreground)' }}>加载中...</div>}
                  {dirError && <div className="text-[12px] py-2" style={{ color: 'var(--danger-text)' }}>{dirError}</div>}
                  {treeOpen && dirEntries.length > 0 && (
                    <div className="rounded-[8px] p-2 max-h-48 overflow-y-auto" style={{ border: '0.6px solid var(--color-border)', backgroundColor: 'var(--background)' }}>
                      <div className="text-[11px] font-semibold px-2 pb-1" style={{ color: 'var(--muted-foreground)' }}>目录层级</div>
                      <DirTree entries={dirEntries} onSelect={handleSelectDir} selected={pathInput} />
                    </div>
                  )}
                  {treeOpen && dirEntries.length === 0 && !dirLoading && !dirError && (
                    <div className="text-[12px] py-2" style={{ color: 'var(--muted-foreground)' }}>空目录</div>
                  )}
                </div>
              </div>
            )}
          </div>
          {editingPath && (
            <div className="mt-3 px-3 py-2 rounded-lg text-[11px] leading-5" style={{ backgroundColor: 'var(--accent)', color: 'var(--foreground-tertiary)' }}>
              修改归档路径后，新建的邮件将存储到新目录。已有邮件仍保留在原路径。重启服务后生效。
            </div>
          )}
        </div>
        <div className="px-6 py-5" style={{ borderBottom: '0.6px solid var(--color-border-soft)' }}>
          <div className="flex items-center justify-between">
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--foreground)', fontFamily: 'var(--font-display)' }}>目录结构</div>
              <div style={{ fontSize: 12, color: 'var(--foreground-tertiary)' }}>当前归档文件的组织方式预览</div>
            </div>
            <button onClick={reloadTree} className="flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium transition-opacity hover:opacity-80" style={{ backgroundColor: 'var(--muted)', color: 'var(--foreground-secondary)' }}>
              <RefreshCw className="w-3.5 h-3.5" /> 刷新
            </button>
          </div>
          <div className="mt-4 rounded-[12px] p-5 max-h-[280px] overflow-auto" style={{ backgroundColor: 'var(--accent)', border: '0.6px solid var(--color-border)' }}>
            {storageRoot ? <StorageTreeView root={storageRoot} accounts={accounts} /> : (
              <div className="text-[12px] py-2" style={{ color: 'var(--muted-foreground)' }}>暂无可预览的目录结构</div>
            )}
          </div>
        </div>
        <div className="px-6 py-5" style={{ borderBottom: '0.6px solid var(--color-border-soft)' }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--foreground)', fontFamily: 'var(--font-display)' }}>存储统计</div>
          <div className="storage-stats">
            <div className="storage-stat"><div className="storage-stat-value" style={{ color: 'var(--foreground)' }}>{formatBytes(storageBytes)}</div><div className="storage-stat-label">附件占用</div></div>
            <div className="storage-stat"><div className="storage-stat-value" style={{ color: 'var(--foreground)' }}>{formatBytes(emlBytes)}</div><div className="storage-stat-label">邮件 .eml</div></div>
            <div className="storage-stat"><div className="storage-stat-value" style={{ color: 'var(--foreground)' }}>{totalEmails.toLocaleString()}</div><div className="storage-stat-label">邮件总数</div></div>
            <div className="storage-stat"><div className="storage-stat-value" style={{ color: 'var(--foreground)' }}>{contactCount.toLocaleString()}</div><div className="storage-stat-label">联系人</div></div>
            <div className="storage-progress">
              <div className="flex items-center justify-between text-xs mb-1.5"><span style={{ color: 'var(--foreground-tertiary)' }}>已使用</span><span style={{ color: 'var(--foreground)', fontFamily: 'var(--font-mono)' }}>{formatBytes(totalBytes)} / {formatBytes(storageCap)}</span></div>
              <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--muted)' }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${storagePct}%`, backgroundColor: 'var(--gold)' }} />
              </div>
            </div>
          </div>
        </div>
        <div className="px-6 py-5">
          <div className="storage-cleanup-row">
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--foreground)', fontFamily: 'var(--font-display)' }}>自动清理</div>
              <div style={{ fontSize: 12, color: 'var(--foreground-tertiary)' }}>定期清理已删除的邮件</div>
            </div>
            <div className="storage-cleanup-controls">
              <Seg<string> value={String(cleanupDays)} size="sm" onChange={(v) => setSetting('auto_cleanup_days', v)}
                options={[{ value: '0', label: '永不' }, { value: '30', label: '30 天' }, { value: '90', label: '90 天' }, { value: '180', label: '180 天' }]} />
              {accounts.length > 1 && (
                <Seg<string> value={cleanupAccountId ? String(cleanupAccountId) : String(accounts[0].id)} size="sm" onChange={(v) => setCleanupAccountId(Number(v))}
                  options={accounts.map(a => ({ value: String(a.id), label: a.name || a.email }))} />
              )}
              {accounts.length > 0 && (
                <button onClick={async () => {
                  const acc = accounts.find(a => a.id === cleanupAccountId) || accounts[0]
                  const d = parseInt(settings.auto_cleanup_days || '30') || 30
                  if (d === 0) { toast.info('自动清理未启用'); return }
                  try {
                    const preview = await api.cleanup.preview(acc.id, d)
                    if (preview.count === 0) { toast.success(`${acc.name || acc.email} 没有需要清理的邮件`); return }
                    setCleanupConfirm({ acc, days: d, count: preview.count })
                  } catch (e: any) { toast.error(e.message || '获取清理预览失败') }
                }} className="flex items-center gap-1.5 px-3 h-9 rounded-lg text-[12px] font-medium transition-all hover:opacity-80" style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', border: '0.6px solid color-mix(in srgb, var(--danger) 30%, transparent)', fontFamily: 'var(--font-display)' }}>
                  <Trash2 className="w-3.5 h-3.5" /> 立即清理
                </button>
              )}
            </div>
          </div>
          <DeleteConfirm
            open={!!cleanupConfirm}
            title="清理过期邮件"
            message={cleanupConfirm ? `将删除「${cleanupConfirm.acc.name || cleanupConfirm.acc.email}」中超过 ${cleanupConfirm.days} 天的 ${cleanupConfirm.count} 封已删除邮件，此操作不可撤销。` : ''}
            confirmText="清理"
            onConfirm={async () => {
              if (!cleanupConfirm) return
              try {
                const res = await api.cleanup.run(cleanupConfirm.acc.id, cleanupConfirm.days)
                toast.success(`${cleanupConfirm.acc.name || cleanupConfirm.acc.email}: ${res.message}`)
                api.mails.stats().then(d => setStats(d ?? null)).catch(() => {})
              } catch (e: any) { toast.error(e.message || '清理失败') }
              finally { setCleanupConfirm(null) }
            }}
            onCancel={() => setCleanupConfirm(null)}
          />
          {accounts.length === 0 && (
            <div className="text-[12px] px-3 py-2 rounded-lg" style={{ backgroundColor: 'var(--accent)', color: 'var(--foreground-tertiary)' }}>请先添加邮箱账号后启用自动清理</div>
          )}
        </div>
        </div>
      </section>
    </div>
  )
}
