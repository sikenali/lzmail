'use client'
import { useCallback, useMemo } from 'react'
import { useSettings } from '@/hooks/useSettings'
import { type ApiKeyEntry, getActiveApiKey } from '@/lib/ai'

const DEFAULT_TEMPERATURE = 0.7
const DEFAULT_MAX_TOKENS = 1024

function parseKeys(raw?: string): ApiKeyEntry[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export interface AIConfigPatch {
  keys?: ApiKeyEntry[]
  selectedModelId?: string
  temperature?: number
  maxTokens?: number
}

export function useAIConfig() {
  const { settings, setSetting } = useSettings()

  const keys = useMemo(() => parseKeys(settings.ai_api_keys), [settings.ai_api_keys])
  const selectedModelId = settings.ai_selected_model ?? ''
  const temperature = Number(settings.ai_temperature ?? DEFAULT_TEMPERATURE)
  const maxTokens = Number(settings.ai_max_tokens ?? DEFAULT_MAX_TOKENS)
  const activeKey = useMemo(
    () => getActiveApiKey(keys, selectedModelId),
    [keys, selectedModelId],
  )

  const saveConfig = useCallback(
    (patch: AIConfigPatch) => {
      if (patch.keys !== undefined) {
        setSetting('ai_api_keys', JSON.stringify(patch.keys))
      }
      if (patch.selectedModelId !== undefined) {
        setSetting('ai_selected_model', patch.selectedModelId)
      }
      if (patch.temperature !== undefined) {
        setSetting('ai_temperature', String(patch.temperature))
      }
      if (patch.maxTokens !== undefined) {
        setSetting('ai_max_tokens', String(patch.maxTokens))
      }
    },
    [setSetting],
  )

  return { keys, selectedModelId, temperature, maxTokens, activeKey, saveConfig }
}
