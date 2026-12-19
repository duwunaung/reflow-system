import { getDb } from '../library/db'

/** Paragraph-level translation cache record (ARCHITECTURE.md §4.2 / §6.7). */
export interface TranslationRecord {
  key: string
  sourceText: string
  translation: string
  model: string
  promptVersion: string
  createdAt: number
  /** True when produced by the local demo fixtures instead of DeepSeek. */
  demo?: boolean
}

const STORE = 'translations'

export async function getCachedTranslation(key: string): Promise<TranslationRecord | undefined> {
  try {
    const database = await getDb()
    return (await database.get(STORE, key)) as TranslationRecord | undefined
  } catch {
    return undefined
  }
}

export async function putCachedTranslation(record: TranslationRecord): Promise<void> {
  try {
    const database = await getDb()
    await database.put(STORE, record, record.key)
  } catch {
    // IndexedDB can be unavailable (private mode) — the translation still shows for this tap.
  }
}
