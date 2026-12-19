import type { BookBriefsRecord, ChapterBrief } from '../summary/types'
import { getDb } from './db'

const STORE = 'briefs'

export async function getBriefs(bookId: string): Promise<Record<string, ChapterBrief>> {
  try {
    const db = await getDb()
    const record = (await db.get(STORE, bookId)) as BookBriefsRecord | undefined
    return record?.entries ?? {}
  } catch {
    return {}
  }
}

export async function saveBriefs(bookId: string, entries: Record<string, ChapterBrief>): Promise<void> {
  try {
    const db = await getDb()
    const record: BookBriefsRecord = { bookId, entries, updatedAt: Date.now() }
    await db.put(STORE, record, bookId)
  } catch {
    // briefs stay in memory for this session if IndexedDB is unavailable
  }
}
