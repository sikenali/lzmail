'use client'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAIConfig } from '@/hooks/useAIConfig'
import { PROVIDER_ENDPOINTS, extractSSEText, resolveApiUrl, scrubSecrets } from '@/lib/ai'
import type { Email } from '@/types'

// 对话式系统提示：多轮上下文，输出直接可用的回复正文
const CHAT_SYSTEM_PROMPT =
  '你是一位专业的中文邮件助手。请根据原邮件内容与对话历史，回答用户的问题，或按用户指示撰写邮件回复草稿。' +
  '当你撰写回复草稿时，只输出回复正文，不要包含主题行、称呼占位符或任何解释。回答保持简洁、得体。'

interface AIChatPanelProps {
  email: Email
  /** 原邮件正文 HTML（EmailDetail 上有，Email 没有），用于组装上下文 */
  bodyHtml?: string
  onInsertReply: (text: string) => void
}

interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
}

async function readErrorDetail(resp: Response): Promise<string> {
  try {
    const text = await resp.text()
    try {
      const j = JSON.parse(text)
      return j?.error?.message || j?.message || text.slice(0, 300)
    } catch {
      return text.slice(0, 300)
    }
  } catch {
    return `请求失败 (${resp.status})`
  }
}

function htmlToText(html: string): string {
  if (!html) return ''
  try {
    const el = document.createElement('div')
    el.innerHTML = html
    return (el.textContent || '').replace(/\s+/g, ' ').trim()
  } catch {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  }
}

export function AIChatPanel({ email, bodyHtml, onInsertReply }: AIChatPanelProps) {
  const { activeKey, temperature, maxTokens } = useAIConfig()
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [input, setInput] = useState('')
  const [generating, setGenerating] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  // 原邮件上下文（只取一次，避免每次发送都重算）
  const ctxRef = useRef<string>('')
  if (!ctxRef.current) {
    const orig = htmlToText(bodyHtml || email.body_preview || '').slice(0, 6000)
    ctxRef.current = [
      '【原邮件】',
      `发件人: ${email.from_name || email.from} <${email.from}>`,
      `主题: ${email.subject || '(无主题)'}`,
      '正文:',
      orig || '(无正文)',
    ].join('\n')
  }

  const scrollBottom = () => {
    requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
    })
  }

  const handleSend = async () => {
    const q = input.trim()
    if (!q || generating) return
    if (!activeKey || !activeKey.key) {
      toast.info('请先在设置中配置 API Key')
      return
    }
    const keyEntry = activeKey
    const isAnthropic = (keyEntry.format || PROVIDER_ENDPOINTS[keyEntry.provider]?.format) === 'anthropic'
    const endpoint = keyEntry.endpoint
      || PROVIDER_ENDPOINTS[keyEntry.provider]?.endpoint
      || (isAnthropic ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')
    const t = Number.isFinite(temperature) ? temperature : 0.7
    const mt = Number.isFinite(maxTokens) ? maxTokens : 1024

    // 历史对话 → prompt（原邮件上下文 + 对话 + 最新问题）
    const history = [...messages, { role: 'user', content: q } as ChatMsg]
    const convo = history
      .map(m => `${m.role === 'user' ? '用户' : '助手'}: ${m.content}`)
      .join('\n')
    const prompt = [
      ctxRef.current,
      '',
      '【对话】',
      convo,
    ].join('\n')

    setMessages(history)
    setInput('')
    setGenerating(true)
    scrollBottom()

    const controller = new AbortController()
    abortRef.current = controller
    let acc = ''
    const patchAssistant = (text: string) => {
      setMessages(prev => {
        const next = [...prev]
        const last = next[next.length - 1]
        if (last?.role === 'assistant') next[next.length - 1] = { role: 'assistant', content: text }
        else next.push({ role: 'assistant', content: text })
        return next
      })
      scrollBottom()
    }
    try {
      if (isAnthropic) {
        const resp = await fetch(resolveApiUrl(endpoint, 'messages'), {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': keyEntry.key,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: keyEntry.model,
            max_tokens: mt,
            temperature: t,
            system: CHAT_SYSTEM_PROMPT,
            messages: history.map(m => ({ role: m.role, content: m.content })),
          }),
        })
        if (!resp.ok) throw new Error(await readErrorDetail(resp))
        const data = await resp.json()
        acc = data?.content?.[0]?.text ?? ''
        if (!acc.trim()) throw new Error('模型未返回内容')
        patchAssistant(acc)
      } else {
        const resp = await fetch(resolveApiUrl(endpoint, 'chat/completions'), {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${keyEntry.key}`,
          },
          body: JSON.stringify({
            model: keyEntry.model,
            messages: [
              { role: 'system', content: CHAT_SYSTEM_PROMPT },
              ...history.map(m => ({ role: m.role, content: m.content })),
            ],
            temperature: t,
            max_tokens: mt,
            stream: true,
          }),
        })
        if (!resp.ok) throw new Error(await readErrorDetail(resp))
        const reader = resp.body?.getReader()
        if (!reader) throw new Error('响应不支持流式读取')
        const decoder = new TextDecoder()
        let buffer = ''
        let done = false
        while (!done) {
          const { value, done: streamDone } = await reader.read()
          if (streamDone) break
          buffer += decoder.decode(value, { stream: true })
          const frames = buffer.split(/\r?\n\r?\n/)
          buffer = frames.pop() ?? ''
          for (const frame of frames) {
            const res = extractSSEText(frame, acc)
            acc = res.acc
            if (res.done) { done = true; break }
          }
          patchAssistant(acc)
        }
        if (!done && buffer.trim()) {
          const res = extractSSEText(buffer, acc)
          acc = res.acc
          patchAssistant(acc)
        }
        if (done) { try { await reader.cancel() } catch { /* ignore */ } }
        if (!acc.trim()) throw new Error('模型未返回内容')
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        patchAssistant('')
        toast.error(scrubSecrets(e?.message || 'AI 生成失败，请重试'))
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setGenerating(false)
      }
    }
  }

  const handleStop = () => abortRef.current?.abort()
  const handleInsert = () => {
    const lastAssistant = [...messages].reverse().find(m => m.role === 'assistant')
    if (lastAssistant?.content.trim()) onInsertReply(lastAssistant.content)
    else toast.info('还没有可插入的回复内容')
  }

  return (
    <div
      className="hidden md:flex flex-col mail-ai-panel card"
      style={{ width: 'clamp(240px, 28vw, 360px)', flexShrink: 0, minHeight: 0 }}
    >
      {/* 标题栏 */}
      <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--tech-cyan)' }} />
          <span className="text-[13px] font-semibold" style={{ color: 'var(--foreground)', fontFamily: 'var(--font-display)' }}>AI 助手</span>
        </div>
        {messages.length > 0 && (
          <button onClick={() => setMessages([])} className="text-[11px]" style={{ color: 'var(--foreground-tertiary)' }}>清空</button>
        )}
      </div>

      {/* 消息列表 */}
      <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3" style={{ minHeight: 0 }}>
        {messages.length === 0 ? (
          <div className="text-center text-[12px] mt-8" style={{ color: 'var(--foreground-tertiary)' }}>
            针对这封邮件提问，或输入指示生成回复草稿
          </div>
        ) : messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className="max-w-[85%] px-3 py-2 rounded-[10px] text-[13px] leading-relaxed whitespace-pre-wrap break-words"
              style={{
                backgroundColor: m.role === 'user' ? 'color-mix(in srgb, var(--tech-cyan) 14%, transparent)' : 'var(--color-bg-secondary)',
                border: '0.6px solid var(--color-border-soft)',
                color: 'var(--foreground)',
              }}
            >
              {m.content}
              {m.role === 'assistant' && m.content && (
                <button
                  onClick={handleInsert}
                  className="mt-2 block text-[11px] font-medium"
                  style={{ color: 'var(--tech-cyan)' }}
                >
                  ↳ 插入到回复框
                </button>
              )}
            </div>
          </div>
        ))}
        {generating && messages[messages.length - 1]?.role === 'user' && (
          <div className="flex justify-start">
            <div className="px-3 py-2 rounded-[10px] text-[12px]" style={{ backgroundColor: 'var(--color-bg-secondary)', color: 'var(--foreground-tertiary)' }}>
              思考中…
            </div>
          </div>
        )}
      </div>

      {/* 输入区 */}
      <div className="flex items-end gap-2 p-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
        <textarea
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              handleSend()
            }
          }}
          rows={2}
          placeholder="提问或输入指示…"
          aria-label="AI 助手输入"
          style={{
            flex: 1, minWidth: 0, resize: 'none', outline: 'none',
            backgroundColor: 'var(--color-bg-secondary)', border: 'none',
            borderRadius: 8, padding: '8px 10px', fontSize: 13, lineHeight: '18px',
            color: 'var(--foreground)', fontFamily: 'var(--font-family-cn)',
          }}
        />
        <button
          type="button"
          onClick={generating ? handleStop : handleSend}
          disabled={generating ? false : !input.trim()}
          aria-label={generating ? '停止' : '发送'}
          title={generating ? '停止' : '发送'}
          className="w-9 h-9 flex items-center justify-center rounded-[8px] shrink-0 transition-opacity disabled:opacity-40"
          style={{ backgroundColor: 'var(--tech-cyan)', color: 'var(--color-on-primary)' }}
        >
          {generating ? <i className="ri-stop-line w-4 h-4" /> : <i className="ri-arrow-up-line w-4 h-4" />}
        </button>
      </div>
    </div>
  )
}
