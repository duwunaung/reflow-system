import { DEFAULT_BASE_URL, DEFAULT_MODEL, IS_MOCK_AI } from '../config'
import { AiError } from '../ai/deepseek'
import { getCachedTranslation, putCachedTranslation } from './cache'
import { TRANSLATE_PROMPT_VERSION, TRANSLATION_SYSTEM_PROMPT, buildRepairInstruction } from './prompt'
import mockTranslations from './mockTranslations.json'

export interface TranslateOptions {
  apiKey: string
  baseUrl?: string
  model?: string
  signal?: AbortSignal
}

export interface TranslateResult {
  translation: string
  cached: boolean
  /** True when served by local demo fixtures (VITE_AI_MODE=mock). */
  demo: boolean
}

const MOCK_FALLBACK =
  'စမ်းသပ်မုဒ် နမူနာဘာသာပြန်ချက် — ဤစာပိုဒ်ကို DeepSeek ဖြင့် အမှန်တကယ် ဘာသာပြန်ရန် real မုဒ်ကို ဖွင့်ပါ။'

const MOCK_FIXTURES = mockTranslations as Record<string, string>

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** sha-256 (hex, 32 chars) of the normalised text; falls back to FNV-1a when SubtleCrypto is unavailable. */
export async function textHash(text: string): Promise<string> {
  const normalized = normalizeText(text)
  try {
    if (globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized))
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32)
    }
  } catch {
    // fall through to FNV
  }
  let hash = 2166136261
  for (let index = 0; index < normalized.length; index += 1) {
    hash ^= normalized.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export async function translationCacheKey(sourceText: string, model: string = DEFAULT_MODEL): Promise<string> {
  return `${await textHash(sourceText)}:my:${model}:${TRANSLATE_PROMPT_VERSION}`
}

/** Automated checks: non-empty, sane length ratio, mostly Myanmar script. Returns a problem string or null. */
export function checkTranslation(source: string, translation: string): string | null {
  const text = translation.trim()
  if (!text) return 'empty translation'
  const ratio = text.length / Math.max(1, source.length)
  if (ratio < 0.4 || ratio > 3.5) return 'length looks off'
  const letters = text.match(/\p{L}/gu) ?? []
  if (letters.length === 0) return 'no letters'
  const myanmar = letters.filter((char) => /\p{Script=Myanmar}/u.test(char)).length
  if (myanmar / letters.length < 0.85) return 'too little Myanmar script'
  return null
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function callDeepSeek(sourceText: string, options: TranslateOptions, system: string): Promise<string> {
  const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const maxTokens = Math.min(4096, Math.max(512, sourceText.length * 3))
  let response: Response
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? DEFAULT_MODEL,
        thinking: { type: 'disabled' },
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: sourceText },
        ],
      }),
      signal: options.signal,
    })
  } catch (error) {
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
    throw new AiError('bad_response', 'DeepSeek returned an empty translation. Try again.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new AiError('bad_response', 'DeepSeek returned an unreadable translation. Try again.')
  }
  const translation = (parsed as { translation?: unknown })?.translation
  if (typeof translation !== 'string' || !translation.trim()) {
    throw new AiError('bad_response', 'DeepSeek returned an empty translation. Try again.')
  }
  return translation.trim()
}

/**
 * Translate one paragraph EN → မြန်မာ.
 * Order: IndexedDB cache → (mock fixtures | DeepSeek + checks + one repair retry) → cache write.
 */
export async function translateText(sourceText: string, options: TranslateOptions): Promise<TranslateResult> {
  const model = options.model ?? DEFAULT_MODEL
  const key = await translationCacheKey(sourceText, model)

  const cached = await getCachedTranslation(key)
  if (cached?.translation) {
    return { translation: cached.translation, cached: true, demo: Boolean(cached.demo) }
  }

  const normalized = normalizeText(sourceText)

  if (IS_MOCK_AI) {
    const fixture = MOCK_FIXTURES[normalized]
    try {
      // Simulate network latency so loading states are visible in the prototype.
      await delay(420 + Math.min(900, normalized.length * 2), options.signal)
    } catch {
      throw new AiError('timeout', 'Translation took too long. Try again.')
    }
    const translation = fixture ?? MOCK_FALLBACK
    await putCachedTranslation({
      key,
      sourceText: normalized,
      translation,
      model,
      promptVersion: TRANSLATE_PROMPT_VERSION,
      createdAt: Date.now(),
      demo: true,
    })
    return { translation, cached: false, demo: true }
  }

  let translation: string | null = null
  let lastError: unknown = null
  for (let attempt = 0; attempt < 2 && !translation; attempt += 1) {
    try {
      const system = attempt === 0 ? TRANSLATION_SYSTEM_PROMPT : buildRepairInstruction('it did not pass validation')
      const candidate = await callDeepSeek(sourceText, options, system)
      const problem = checkTranslation(sourceText, candidate)
      if (problem) {
        lastError = new AiError('bad_response', 'DeepSeek returned an unusable translation. Try again.')
        continue
      }
      translation = candidate
      lastError = null
    } catch (error) {
      lastError = error
      if (
        error instanceof AiError &&
        ['invalid_key', 'insufficient_balance', 'network', 'timeout', 'rate_limited'].includes(error.code)
      ) {
        break
      }
    }
  }

  if (!translation) {
    throw lastError ?? new AiError('bad_response', 'Translation failed. Try again.')
  }

  await putCachedTranslation({
    key,
    sourceText: normalized,
    translation,
    model,
    promptVersion: TRANSLATE_PROMPT_VERSION,
    createdAt: Date.now(),
    demo: false,
  })
  return { translation, cached: false, demo: false }
}
