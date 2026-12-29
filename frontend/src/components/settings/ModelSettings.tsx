'use client'
import React, { useState } from 'react'
import { toast } from 'sonner'
import {
  type ApiKeyEntry,
  PROVIDER_MODELS,
  PROVIDER_ENDPOINTS,
  PROVIDER_OPTIONS,
  FORMAT_OPTIONS,
  TEMPERATURES,
  MAX_TOKENS,
  maskKey,
  resolveApiUrl,
  scrubSecrets,
} from '@/lib/ai'
import { useAIConfig, type AIConfigPatch } from '@/hooks/useAIConfig'
import { UiSelect } from '@/components/ui/UiSelect'
import { UiInput } from '@/components/ui/UiInput'
import { UiSwitch } from '@/components/ui/UiSwitch'
import { Modal } from '@/components/layout/Modal'
import { Tooltip } from '@/components/Tooltip'

type ConfigTab = 'provider' | 'custom'

/**
 * 设置页签「AI 模型」—— 移植 lzeditor ModelSettingsTab。
 * 所有持久化只经 useAIConfig().saveConfig；表单草稿（选中服务商/模型、
 * 自定义地址/模型 ID、子标签）留在组件本地 state，不落库。
 */
export function ModelSettings() {
  const { keys, selectedModelId, temperature, maxTokens, saveConfig } = useAIConfig()

  const [configTab, setConfigTab] = useState<ConfigTab>('provider')
  const [keyInput, setKeyInput] = useState('')
  const [keyVisible, setKeyVisible] = useState(false)

  const [customApiFormat, setCustomApiFormat] = useState<'openai' | 'anthropic'>('openai')
  const [customEndpoint, setCustomEndpoint] = useState('')
  const [customModelId, setCustomModelId] = useState('')

  const [selectedProvider, setSelectedProvider] = useState('')
  const [selectedModelName, setSelectedModelName] = useState('')

  // 正在编辑的密钥 id（空表示新增）
  const [editingId, setEditingId] = useState('')
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [deletingId, setDeletingId] = useState('')

  const [testingKey, setTestingKey] = useState<string | null>(null)
  const [testSuccess, setTestSuccess] = useState<Record<string, boolean>>({})
  const [testFailed, setTestFailed] = useState<Record<string, boolean>>({})
  const [testError, setTestError] = useState<Record<string, string>>({})

  const currentModels = (selectedProvider ? (PROVIDER_MODELS[selectedProvider] || []) : [])
    .filter((m, i, all) => all.indexOf(m) === i)
    .map(m => ({ value: m, label: m }))

  const resetForm = () => {
    setKeyInput('')
    setKeyVisible(false)
    setSelectedProvider('')
    setSelectedModelName('')
    setCustomEndpoint('')
    setCustomModelId('')
    setEditingId('')
  }

  const handleSave = () => {
    const key = keyInput.trim()
    if (configTab === 'custom') {
      if (!customEndpoint.trim() || !customModelId.trim()) {
        toast.error('请填写自定义地址和模型 ID')
        return
      }
      if (!editingId && !key) { toast.error('请输入 API Key'); return }
      const provider = customApiFormat === 'anthropic' ? 'Anthropic (自定义)' : 'OpenAI (自定义)'
      const payload = { provider, model: customModelId.trim(), modelName: customModelId.trim() }
      if (editingId) {
        const next = keys.map(k => k.id === editingId
          ? { ...k, ...payload, key: key || k.key, endpoint: customEndpoint.trim(), format: customApiFormat }
          : k)
        saveConfig({ keys: next })
        toast.success('自定义配置已更新')
      } else {
        const entry: ApiKeyEntry = {
          id: `custom-${Date.now()}`, ...payload, key, enabled: true,
          endpoint: customEndpoint.trim(), format: customApiFormat,
        }
        saveConfig({ keys: [...keys, entry], selectedModelId: entry.id })
        toast.success('自定义配置已保存')
      }
      resetForm()
      return
    }

    if (!selectedProvider || !selectedModelName) {
      toast.error('请选择服务商和模型')
      return
    }
    if (!editingId && !key) { toast.error('请输入 API Key'); return }
    const endpoint = PROVIDER_ENDPOINTS[selectedProvider]
    const format: 'openai' | 'anthropic' = endpoint?.format ?? 'openai'
    const payload = {
      provider: selectedProvider, model: selectedModelName,
      modelName: `${selectedProvider} · ${selectedModelName}`,
    }
    if (editingId) {
      const next = keys.map(k => k.id === editingId
        ? { ...k, ...payload, key: key || k.key, endpoint: endpoint?.endpoint, format }
        : k)
      saveConfig({ keys: next })
      toast.success(`「${selectedProvider}」配置已更新`)
    } else {
      const entry: ApiKeyEntry = {
        id: `preset-${Date.now()}`, ...payload, key, enabled: true,
        endpoint: endpoint?.endpoint, format,
      }
      saveConfig({ keys: [...keys, entry], selectedModelId: entry.id })
      toast.success(`「${selectedProvider}」API Key 已保存`)
    }
    resetForm()
  }

  const openDelete = (id: string) => {
    setDeletingId(id)
    setShowDeleteDialog(true)
  }

  const confirmDelete = () => {
    if (!deletingId) return
    const remaining = keys.filter(k => k.id !== deletingId)
    const patch: AIConfigPatch = { keys: remaining }
    if (selectedModelId === deletingId) {
      patch.selectedModelId = remaining.find(k => k.enabled && k.key)?.id ?? remaining[0]?.id ?? ''
    }
    saveConfig(patch)
    toast.success('已删除')
    if (editingId === deletingId) resetForm()
    setShowDeleteDialog(false)
    setDeletingId('')
  }

  const toggleEnabled = (id: string) => {
    const next = keys.map(k => k.id === id ? { ...k, enabled: !k.enabled } : k)
    const toggled = next.find(k => k.id === id)
    const patch: AIConfigPatch = { keys: next }
    // 关闭当前选中的 Key 时，自动改选下一个「已启用且填了 Key」的条目
    if (toggled && !toggled.enabled && selectedModelId === id) {
      patch.selectedModelId = next.find(k => k.enabled && k.key)?.id ?? ''
    }
    saveConfig(patch)
  }

  // 连通性测试：OpenAI 兼容口有 GET /models，Anthropic 没有这个端点，
  // 只能发一个 max_tokens:1 的真实请求探活。
  const handleTest = async (key: ApiKeyEntry) => {
    if (testingKey) return
    setTestingKey(key.id)
    setTestSuccess(p => ({ ...p, [key.id]: false }))
    setTestFailed(p => ({ ...p, [key.id]: false }))
    setTestError(p => ({ ...p, [key.id]: '' }))
    try {
      const endpoint = key.endpoint
        || PROVIDER_ENDPOINTS[key.provider]?.endpoint
        || (key.format === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')
      let resp: Response
      if (key.format === 'anthropic') {
        const body = JSON.stringify({
          model: key.model, max_tokens: 1,
          messages: [{ role: 'user', content: 'ping' }],
        })
        resp = await fetch(resolveApiUrl(endpoint, 'messages'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key.key,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body,
        })
      } else {
        resp = await fetch(resolveApiUrl(endpoint, 'models'), {
          headers: { 'Authorization': `Bearer ${key.key}` },
        })
      }
      if (resp.ok) {
        setTestSuccess(p => ({ ...p, [key.id]: true }))
      } else {
        setTestFailed(p => ({ ...p, [key.id]: true }))
        let detail = ''
        try { detail = scrubSecrets((await resp.text()).slice(0, 160)) } catch { /* 忽略 */ }
        setTestError(p => ({ ...p, [key.id]: `服务返回 HTTP ${resp.status}${detail ? ' ' + detail : ''}` }))
      }
    } catch {
      setTestFailed(p => ({ ...p, [key.id]: true }))
      setTestError(p => ({ ...p, [key.id]: '网络错误：端点不可达或被跨域策略拦截' }))
    } finally {
      setTestingKey(null)
    }
  }

  const startEdit = (key: ApiKeyEntry) => {
    setEditingId(key.id)
    setTestSuccess(p => ({ ...p, [key.id]: false }))
    setTestFailed(p => ({ ...p, [key.id]: false }))
    setTestError(p => ({ ...p, [key.id]: '' }))
    // 预设条目落库时也会带 endpoint，不能凭 endpoint 判断是否为自定义配置：
    // 只有服务商有已知预设端点、且条目端点与之匹配（或未填）时才视为预设。
    const presetEndpoint = PROVIDER_ENDPOINTS[key.provider]?.endpoint
    const isPreset = !!presetEndpoint && (!key.endpoint || key.endpoint === presetEndpoint)
    if (isPreset) {
      setConfigTab('provider')
      setSelectedProvider(key.provider)
      setSelectedModelName(key.model)
    } else {
      setConfigTab('custom')
      setCustomApiFormat(key.format || 'openai')
      setCustomEndpoint(key.endpoint || '')
      setCustomModelId(key.model)
    }
    setKeyInput('')
  }

  const testErrorMsg = Object.values(testError).find(v => v)

  return (
    <div className="model-view">
      {/* 子标签：模型制造商 / 自定义配置（本地 state，不落库） */}
      <div className="settings-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={configTab === 'provider'}
          className={`settings-subtab${configTab === 'provider' ? ' active' : ''}`}
          onClick={() => setConfigTab('provider')}
        >
          <i className="ri-server-line" aria-hidden="true" />
          模型制造商
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={configTab === 'custom'}
          className={`settings-subtab${configTab === 'custom' ? ' active' : ''}`}
          onClick={() => setConfigTab('custom')}
        >
          <i className="ri-settings-4-line" aria-hidden="true" />
          自定义配置
        </button>
      </div>

      {/* 配置面板 */}
      <div className="settings-section model-card">
        <div className="settings-section-title settings-section-title--row">
          <span>API Key</span>
          <button type="button" className="page-reset-button" onClick={resetForm}>
            <i className="ri-restart-line" aria-hidden="true" />
            清空表单
          </button>
        </div>

        <div className="config-form">
          {configTab === 'provider' ? (
            <>
              <div className="form-field">
                <label className="form-label">服务商</label>
                <UiSelect
                  value={selectedProvider}
                  onChange={v => { setSelectedProvider(v); setSelectedModelName('') }}
                  options={PROVIDER_OPTIONS}
                  placeholder="请选择服务商"
                />
              </div>
              <div className="form-field">
                <label className="form-label">模型</label>
                <UiSelect
                  value={selectedModelName}
                  onChange={setSelectedModelName}
                  options={currentModels}
                  placeholder="请选择模型"
                />
              </div>
            </>
          ) : (
            <>
              <div className="form-field">
                <label className="form-label">API格式</label>
                <UiSelect
                  value={customApiFormat}
                  onChange={v => setCustomApiFormat(v as 'openai' | 'anthropic')}
                  options={FORMAT_OPTIONS}
                />
              </div>
              <div className="form-field">
                <label className="form-label">自定义地址</label>
                <UiInput
                  value={customEndpoint}
                  onChange={setCustomEndpoint}
                  placeholder="https://api.example.com/v1"
                  clearable
                />
              </div>
              <div className="form-field">
                <label className="form-label">模型ID</label>
                <UiInput
                  value={customModelId}
                  onChange={setCustomModelId}
                  placeholder="例如: gpt-4o"
                  clearable
                />
              </div>
            </>
          )}

          <div className="form-field">
            <label className="form-label">API Key</label>
            <div className="form-input-row">
              <UiInput
                value={keyInput}
                onChange={setKeyInput}
                type={keyVisible ? 'text' : 'password'}
                placeholder={editingId ? '留空则保留原密钥，输入则更换' : 'sk-...'}
                suffix={
                  <button
                    type="button"
                    className="form-key-toggle"
                    onClick={() => setKeyVisible(v => !v)}
                    aria-label={keyVisible ? '隐藏密钥' : '显示密钥'}
                  >
                    <i className={keyVisible ? 'ri-eye-line' : 'ri-eye-off-line'} aria-hidden="true" />
                  </button>
                }
              />
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn-save" onClick={handleSave}>
            {editingId ? '更新配置' : '保存配置'}
          </button>
        </div>

        {keys.length > 0 && (
          <div className="saved-keys">
            <span className="saved-keys-title">已保存的密钥</span>
            {keys.map(key => (
              <div
                key={key.id}
                className={`saved-key-item${selectedModelId === key.id ? ' active' : ''}`}
                onClick={() => { if (selectedModelId !== key.id) saveConfig({ selectedModelId: key.id }) }}
                title="点击设为当前模型"
              >
                <div className="saved-key-info">
                  <span className="saved-key-provider">{key.provider}</span>
                  <span className="saved-key-model">
                    {key.model}
                    {key.endpoint && <span className="saved-key-endpoint"> · {key.endpoint}</span>}
                  </span>
                </div>
                <div className="saved-key-actions">
                  <span className="saved-key-masked">{maskKey(key.key)}</span>
                  <Tooltip text="测试连接">
                    <button
                      type="button"
                      className="saved-key-test"
                      aria-label="测试连接"
                      onClick={e => { e.stopPropagation(); handleTest(key) }}
                      disabled={!!testingKey}
                    >
                      {testingKey === key.id
                        ? <i className="ri-loader-4-line spinning" aria-hidden="true" />
                        : testSuccess[key.id]
                          ? <i className="ri-check-line success" aria-hidden="true" />
                          : testFailed[key.id]
                            ? <i className="ri-close-circle-line failed" aria-hidden="true" />
                            : <i className="ri-pulse-line" aria-hidden="true" />}
                    </button>
                  </Tooltip>
                  <Tooltip text="编辑">
                    <button
                      type="button"
                      className="saved-key-edit"
                      aria-label="编辑"
                      onClick={e => { e.stopPropagation(); startEdit(key) }}
                    >
                      <i className="ri-edit-line" aria-hidden="true" />
                    </button>
                  </Tooltip>
                  <Tooltip text="删除">
                    <button
                      type="button"
                      className="saved-key-delete"
                      aria-label="删除"
                      onClick={e => { e.stopPropagation(); openDelete(key.id) }}
                    >
                      <i className="ri-delete-bin-line" aria-hidden="true" />
                    </button>
                  </Tooltip>
                  <span
                    className="saved-key-switch"
                    onClick={e => e.stopPropagation()}
                  >
                    <UiSwitch size="sm" checked={key.enabled} onChange={() => toggleEnabled(key.id)} />
                  </span>
                </div>
              </div>
            ))}
            {testErrorMsg && <div className="test-error-msg">{testErrorMsg}</div>}
          </div>
        )}
      </div>

      {/* 生成参数：随每次请求带上 */}
      <div className="settings-section model-card">
        <div className="settings-section-title"><span>生成参数</span></div>
        <div className="config-form">
          <div className="form-field">
            <label className="form-label">Temperature</label>
            <UiSelect
              value={String(temperature)}
              onChange={v => saveConfig({ temperature: Number(v) })}
              options={TEMPERATURES}
            />
          </div>
          <div className="form-field">
            <label className="form-label">最大输出 Token</label>
            <UiSelect
              value={String(maxTokens)}
              onChange={v => saveConfig({ maxTokens: Number(v) })}
              options={MAX_TOKENS}
            />
          </div>
        </div>
      </div>

      {/* 删除密钥确认弹窗 */}
      <Modal
        open={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        icon={<i className="ri-delete-bin-line" style={{ fontSize: 18, color: 'var(--tech-cyan)' }} />}
        title="删除密钥"
        subtitle="删除后使用该密钥的抽取将不可用"
        width={480}
        height="auto"
        footer={
          <div className="confirm-actions">
            <button type="button" className="btn-cancel" onClick={() => setShowDeleteDialog(false)}>取消</button>
            <button type="button" className="btn-confirm" onClick={confirmDelete}>确认删除</button>
          </div>
        }
      >
        <p className="confirm-text" style={{ padding: '20px 24px' }}>确定删除该 API 密钥配置？</p>
      </Modal>
    </div>
  )
}
