import { DEFAULT_BASE_URL, DEFAULT_MODEL } from '../config'
import { AiError } from './deepseek'

export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'original' | 'auto' } }

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ChatContentPart[]
}

export interface ChatCompletionParams {
  apiKey: string
  baseUrl?: string
  model?: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens: number
  json?: boolean
  thinking?: 'enabled' | 'disabled'
  signal?: AbortSignal
}

/**
 * Shared DeepSeek chat-completions call (OpenAI-compatible endpoint) with our error taxonomy.
 * Documents that abort via `signal` throw a DOMException('AbortError') so callers can tell a
 * user cancellation apart from a provider timeout.
 */
export async function chatCompletion(params: ChatCompletionParams): Promise<string> {
  const base = (params.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const body: Record<string, unknown> = {
    model: params.model ?? DEFAULT_MODEL,
    thinking: { type: params.thinking ?? 'disabled' },
    temperature: params.temperature ?? 0.2,
    max_tokens: params.maxTokens,
    messages: params.messages,
  }
  if (params.json) body.response_format = { type: 'json_object' }

  let response: Response
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: params.signal,
    })
  } catch (error) {
    if (params.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new AiError('timeout', 'DeepSeek took too long to answer. Try again.')
    }
    throw new AiError('network', "Couldn't reach DeepSeek. Check your connection and try again.")
  }

  if (response.status === 401) {
    throw new AiError('invalid_key', "That key isn't valid. Check it on platform.deepseek.com.", 401)
  }
  if (response.status === 402) {
    throw new AiError('insufficient_balance', 'This key has no remaining balance. Top up on platform.deepseek.com.', 402)
  }
  if (response.status === 429) {
    throw new AiError('rate_limited', 'DeepSeek is rate-limiting requests right now. Try again in a moment.', 429)
  }
  if (response.status >= 500) {
    throw new AiError('provider_down', 'DeepSeek is having trouble right now. Try again shortly.', response.status)
  }
  if (!response.ok) {
    throw new AiError('bad_response', `DeepSeek returned an unexpected response (HTTP ${response.status}).`, response.status)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new AiError('bad_response', 'DeepSeek returned an unreadable response. Try again.')
  }
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> }).choices
  const content = choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new AiError('bad_response', 'DeepSeek returned an empty response. Try again.')
  }
  return content.trim()
}

/** Parse a JSON object returned by the model (JSON mode). */
export function parseJsonObject(content: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new AiError('bad_response', 'DeepSeek returned unreadable json. Try again.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiError('bad_response', 'DeepSeek returned an unexpected json shape. Try again.')
  }
  return parsed as Record<string, unknown>
}
