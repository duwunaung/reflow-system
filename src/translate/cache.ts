import { openDB } from 'idb'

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

const DB_NAME = 'reflow'
const DB_VERSION = 1
const STORE = 'translations'

function db() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE)
    },
  })
}

export async function getCachedTranslation(key: string): Promise<TranslationRecord | undefined> {
  try {
    const database = await db()
    return (await database.get(STORE, key)) as TranslationRecord | undefined
  } catch {
    return undefined
  }
}

export async function putCachedTranslation(record: TranslationRecord): Promise<void> {
  try {
    const database = await db()
    await database.put(STORE, record, record.key)
  } catch {
    // IndexedDB can be unavailable (private mode) — the translation still shows for this tap.
  }
}
