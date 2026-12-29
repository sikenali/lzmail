/**
 * AI 纯函数与常量 —— 从 lzeditor 逐字移植（ModelSettingsTab / apiUrl / useAI / shared/types）。
 * 无 React 依赖，可被客户端组件与纯 context 共同引用。
 */

export interface ApiKeyEntry {
  id: string
  provider: string
  model: string
  modelName: string
  key: string
  enabled: boolean
  endpoint?: string
  format?: 'openai' | 'anthropic'
}

/* ── 内置服务商模型（bid-typesetting ModelSettingsView.vue providerModelsMap） ── */
export const PROVIDER_MODELS: Record<string, string[]> = {
  '阿里云': ['qwen-max', 'qwen-plus', 'qwen-turbo', 'qwen-long', 'qwen3-max', 'qwen3-plus', 'qwen-vl-max'],
  '百度': ['ernie-4.0-8k', 'ernie-3.5-8k', 'ernie-speed-128k', 'bloomz-7b'],
  '智谱': ['glm-4.5', 'glm-4.6', 'glm-4-plus', 'glm-4-air', 'glm-4-flash', 'glm-4-long'],
  'DeepSeek': ['deepseek-chat', 'deepseek-reasoner'],
  'Moonshot': ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k', 'kimi-k2-0711-preview', 'kimi-latest'],
  '零一万物': ['yi-large', 'yi-large-turbo', 'yi-medium', 'yi-light'],
  'OpenAI': ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'o3'],
  'Anthropic': ['claude-sonnet-4-5-20250929', 'claude-opus-4-1-20250805', 'claude-haiku-4-5', 'claude-3-5-haiku-20241022'],
  'Google': ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  'Mistral': ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'],
  'Groq': ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'deepseek-r1-distill-llama-70b'],
}

/* 服务商 → 端点 / 协议。密钥落库时写入 key.endpoint、key.format，
   后续发请求依赖这两个字段。端点必须是 OpenAI 兼容的 chat/completions 地址。 */
export const PROVIDER_ENDPOINTS: Record<string, { endpoint: string; format: 'openai' | 'anthropic' }> = {
  '阿里云': { endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1', format: 'openai' },
  // 百度千帆的 OpenAI 兼容口在 qianfan.baidubce.com/v2；aip.baidubce.com 是旧版自定义平台
  '百度': { endpoint: 'https://qianfan.baidubce.com/v2', format: 'openai' },
  '智谱': { endpoint: 'https://open.bigmodel.cn/api/paas/v4', format: 'openai' },
  'DeepSeek': { endpoint: 'https://api.deepseek.com', format: 'openai' },
  'Moonshot': { endpoint: 'https://api.moonshot.cn/v1', format: 'openai' },
  '零一万物': { endpoint: 'https://api.lingyiwanwu.com/v1', format: 'openai' },
  'OpenAI': { endpoint: 'https://api.openai.com/v1', format: 'openai' },
  'Anthropic': { endpoint: 'https://api.anthropic.com/v1', format: 'anthropic' },
  // v1beta/openai 才是 Google 的 OpenAI 兼容前缀，纯 /v1beta 是 Gemini 原生协议
  'Google': { endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', format: 'openai' },
  'Mistral': { endpoint: 'https://api.mistral.ai/v1', format: 'openai' },
  'Groq': { endpoint: 'https://api.groq.com/openai/v1', format: 'openai' },
}

export const PROVIDER_OPTIONS = [
  { value: '阿里云', label: '阿里云', desc: '通义千问', group: '国内' },
  { value: '百度', label: '百度', desc: '文心一言', group: '国内' },
  { value: '智谱', label: '智谱', desc: 'GLM', group: '国内' },
  { value: 'DeepSeek', label: 'DeepSeek', group: '国内' },
  { value: 'Moonshot', label: 'Moonshot', desc: '月之暗面', group: '国内' },
  { value: '零一万物', label: '零一万物', desc: 'Yi', group: '国内' },
  { value: 'OpenAI', label: 'OpenAI', desc: 'GPT', group: '国外' },
  { value: 'Anthropic', label: 'Anthropic', desc: 'Claude', group: '国外' },
  { value: 'Google', label: 'Google', desc: 'Gemini', group: '国外' },
  { value: 'Mistral', label: 'Mistral AI', group: '国外' },
  { value: 'Groq', label: 'Groq', group: '国外' },
]

export const FORMAT_OPTIONS = [
  { value: 'openai', label: 'OpenAI Chat Completions 格式' },
  { value: 'anthropic', label: 'Anthropic Messages 格式' },
]

export const TEMPERATURES = [
  { value: '0', label: '0（结果确定）' },
  { value: '0.2', label: '0.2' },
  { value: '0.4', label: '0.4' },
  { value: '0.7', label: '0.7（默认）' },
  { value: '1.0', label: '1.0' },
  { value: '1.2', label: '1.2（更随机）' },
]

export const MAX_TOKENS = [
  { value: '256', label: '256' },
  { value: '512', label: '512' },
  { value: '1024', label: '1024（默认）' },
  { value: '2048', label: '2048' },
  { value: '4096', label: '4096' },
  { value: '8192', label: '8192' },
]

/* 密钥只存本地且列表始终可见，必须打码 */
export function maskKey(key: string): string {
  if (!key) return '••••'
  if (key.length < 10) return '••••'
  return `${key.slice(0, 6)}…${key.slice(-4)}`
}

/**
 * OpenAI/Anthropic 兼容端点的 URL 拼接。
 *
 * 设置里的厂商端点是「API 根」（可能带 `/v1`、`/v2`、`/v4`、`/v1beta/openai`
 * 等版本段），不能假设末尾一定是 `/v1`。直接去掉 `/v1` 再拼 `/v1/...` 会把
 * 百度 `/v2`、智谱 `/v4`、Google `/v1beta/openai` 拼成不存在的地址。
 *
 * 规则：先剥掉用户可能已经写上的具体接口后缀，再拼目标接口；已以目标接口
 * 结尾时原样返回，避免出现 `.../chat/completions/chat/completions`。
 */
const ENDPOINT_SUFFIXES = [
  "/chat/completions",
  "/messages",
  "/models",
];

/** 把「完整接口地址」还原成 API 根；普通根地址原样返回。 */
export function apiRoot(endpoint: string): string {
  let root = String(endpoint || "").trim().replace(/\/+$/, "");
  for (const suffix of ENDPOINT_SUFFIXES) {
    if (root.endsWith(suffix)) {
      root = root.slice(0, -suffix.length);
      break;
    }
  }
  return root;
}

/** 拼接目标接口（如 `chat/completions`、`models`、`messages`）。 */
export function resolveApiUrl(endpoint: string, path: string): string {
  const target = String(path || "").replace(/^\/+/, "");
  const root = apiRoot(endpoint);
  if (!root) return `/${target}`;
  if (root.endsWith(`/${target}`)) return root;
  return `${root}/${target}`;
}

/** Parse one SSE event block and append its text payload. */
export function extractSSEText(frame: string, acc: string): { acc: string; done: boolean } {
  for (const rawLine of frame.split('\n')) {
    const line = rawLine.trim()
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload) continue
    if (payload === '[DONE]') return { acc, done: true }
    try {
      const json = JSON.parse(payload)
      const chunk =
        json.choices?.[0]?.delta?.content ??
        json.choices?.[0]?.message?.content ??
        json.output ??
        json.text
      if (typeof chunk === 'string') acc += chunk
    } catch {
      acc += payload
    }
  }
  return { acc, done: false }
}

/**
 * 上游报错体里可能回显请求头（某些网关/代理会把 Authorization 原样吐回来），
 * 这里在把 detail 展示到 UI 之前先抹掉疑似凭证的片段。
 */
export function scrubSecrets(text: string): string {
  return text
    .replace(/\b(Bearer)\s+[A-Za-z0-9._\-~+/=]+/gi, '$1 ***')
    .replace(/(sk-[A-Za-z0-9_-]{8,})/g, '***')
    .replace(/([A-Za-z0-9]{2,40}[Aa]uthorization|x-api-key|api[-_]?key)["']?\s*[:=]\s*["']([^"']{8,})["']/gi, '$1="***"')
}

/** 从已保存密钥中选出当前生效的一条：选中且启用有值 → 否则第一条启用有值。 */
export function getActiveApiKey(keys: ApiKeyEntry[], selectedId: string): ApiKeyEntry | undefined {
  const usable = keys.filter(k => k.enabled && k.key)
  return usable.find(k => k.id === selectedId) ?? usable[0]
}
