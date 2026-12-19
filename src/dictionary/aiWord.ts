import { chatCompletion, parseJsonObject } from '../ai/chat'
import { AiError } from '../ai/deepseek'
import { DICTIONARY_AI_TIMEOUT_MS, IS_MOCK_AI } from '../config'
import { getDb } from '../library/db'

export interface AiWordEntry {
  /** Base form returned by the model (used as the popover headword). */
  word: string
  pos: string
  meanings: string[]
  demo?: boolean
}

export interface AiWordLookupOptions {
  apiKey: string
  baseUrl?: string
  signal?: AbortSignal
}

const STORE = 'dictionary'
const MOCK_NOTE = 'စမ်းသပ်မုဒ် နမူနာ — DeepSeek ဖြင့် တကယ်ရှာရန် real မုဒ်ကို ဖွင့်ပါ။'

const SYSTEM_PROMPT = `You are a concise English-to-Burmese dictionary. You receive one English word and the sentence it appears in. Return one json object with:
- word: the base form of the word
- pos: one short part-of-speech tag such as n, v, adj or adv
- meanings: 1 to 3 short Burmese meanings as separate strings, written in Unicode Myanmar script (never Zawgyi), with the meaning that best fits the sentence first
Output only json.
Example: {"word":"light","pos":"n","meanings":["အလင်း","မီး"]}`

function cacheKey(word: string): string {
  return `ai:${word.toLowerCase()}`
}

/** Abortable delay for the demo-mode sample lookup. */
function mockDelay(ms: number, signal?: AbortSignal): Promise<void> {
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

export async function getCachedAiWord(word: string): Promise<AiWordEntry | undefined> {
  try {
    const db = await getDb()
    return (await db.get(STORE, cacheKey(word))) as AiWordEntry | undefined
  } catch {
    return undefined
  }
}

async function putCachedAiWord(word: string, entry: AiWordEntry): Promise<void> {
  try {
    const db = await getDb()
    await db.put(STORE, entry, cacheKey(word))
  } catch {
    // cache is best-effort
  }
}

/**
 * DeepSeek fallback for words missing from the bundled dictionary.
 * One tiny json call (word + sentence context) → base form, part of speech, 1–3 Burmese meanings.
 * Results are cached in IndexedDB (store `dictionary`) by lowercased word.
 */
export async function lookupWordWithAI(
  word: string,
  sentence: string,
  options: AiWordLookupOptions,
): Promise<AiWordEntry & { cached: boolean }> {
  const cached = await getCachedAiWord(word)
  if (cached) return { ...cached, cached: true }

  if (IS_MOCK_AI) {
    await mockDelay(480, options.signal)
    // Demo mode: no network, no caching (so switching to real mode later starts clean).
    return { word: word.toLowerCase(), pos: 'n', meanings: [MOCK_NOTE], demo: true, cached: false }
  }

  let content: string
  try {
    content = await chatCompletion({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Word: "${word}"\nSentence: "${sentence}"` },
      ],
      temperature: 0.1,
      maxTokens: 220,
      json: true,
      thinking: 'disabled',
      signal: options.signal,
      timeoutMs: DICTIONARY_AI_TIMEOUT_MS,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      // Caller cancelled (card closed / new lookup) → keep it an AbortError so the UI ignores it.
      if (options.signal?.aborted) throw error
      throw new AiError('timeout', 'DeepSeek took too long to answer. Try again.')
    }
    throw error
  }

  const parsed = parseJsonObject(content)
  const meanings = Array.isArray(parsed.meanings)
    ? parsed.meanings
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.replace(/\s+/g, ' ').trim())
        .slice(0, 3)
    : []
  if (meanings.length === 0) {
    throw new AiError('bad_response', 'DeepSeek returned no meanings for this word. Try again.')
  }
  const pos =
    typeof parsed.pos === 'string' ? parsed.pos.replace(/[^a-z. ]/gi, '').trim().slice(0, 12) : ''
  const baseWord =
    typeof parsed.word === 'string' && parsed.word.trim()
      ? parsed.word.trim().toLowerCase()
      : word.toLowerCase()

  const entry: AiWordEntry = { word: baseWord, pos, meanings }
  await putCachedAiWord(word, entry)
  return { ...entry, cached: false }
}
