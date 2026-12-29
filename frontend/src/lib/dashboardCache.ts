// 仪表盘数据缓存：localStorage + SWR（先显示缓存，后台拉新后回写）。
// 所有读写都 try/catch 静默降级：配额满 / 隐私模式 / SSR（无 window）时退化为无缓存，绝不抛错。

const PREFIX = 'lzmail_dash_v1'

/** 视为「新鲜」的毫秒数：此窗口内跳过重复请求，快速往返导航省请求。 */
export const FRESH_MS = 60_000

interface CacheEntry<T> {
  data: T
  ts: number
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export interface CacheResult<T> {
  data: T
  ts: number
}

/** 读取缓存；无缓存 / 解析失败 / 无 localStorage 时返回 null。 */
export function readCache<T>(key: string): CacheResult<T> | null {
  const ls = storage()
  if (!ls) return null
  try {
    const raw = ls.getItem(`${PREFIX}_${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CacheEntry<T>
    if (!parsed || parsed.data === undefined) return null
    return { data: parsed.data, ts: parsed.ts || 0 }
  } catch {
    return null
  }
}

/** 写入缓存；失败静默降级（配额满 / 隐私模式）。 */
export function writeCache<T>(key: string, data: T): void {
  const ls = storage()
  if (!ls) return
  try {
    ls.setItem(`${PREFIX}_${key}`, JSON.stringify({ data, ts: Date.now() } as CacheEntry<T>))
  } catch {
    // 静默：无法写入时退化为无缓存
  }
}

/** 清空缓存。不传 keys 时清空本命名空间下所有键（如 SSE 新邮件到达时全量失效）。 */
export function clearCache(keys?: string[]): void {
  const ls = storage()
  if (!ls) return
  try {
    if (!keys) {
      const toRemove: string[] = []
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i)
        if (k && k.startsWith(`${PREFIX}_`)) toRemove.push(k)
      }
      toRemove.forEach(k => ls.removeItem(k))
    } else {
      keys.forEach(k => ls.removeItem(`${PREFIX}_${k}`))
    }
  } catch {
    // 静默
  }
}

/** 缓存是否仍在「新鲜」窗口内。 */
export function isFresh(ts: number, freshMs: number = FRESH_MS): boolean {
  return Date.now() - ts < freshMs
}
