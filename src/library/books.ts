import type { BookRecord } from '../book/types'
import { DEMO_BOOK } from '../demo/book'
import { getDb } from './db'

const STORE = 'books'
const DEMO_SEEDED_FLAG = 'reflow.demoSeeded'

export function newBookId(prefix = 'book'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return `${prefix}-${random}`
}

export async function listBooks(): Promise<BookRecord[]> {
  const db = await getDb()
  const books = (await db.getAll(STORE)) as BookRecord[]
  return books.sort((a, b) => b.addedAt - a.addedAt)
}

export async function getBookRecord(id: string): Promise<BookRecord | undefined> {
  const db = await getDb()
  return (await db.get(STORE, id)) as BookRecord | undefined
}

export async function saveBook(record: BookRecord): Promise<void> {
  const db = await getDb()
  await db.put(STORE, record, record.id)
}

export async function deleteBookRecord(id: string): Promise<void> {
  const db = await getDb()
  await db.delete(STORE, id)
  await db.delete('briefs', id).catch(() => undefined)
}

/** Seed the bundled public-domain demo book once (localStorage flag), so deleting it sticks. */
export async function ensureDemoBook(): Promise<void> {
  try {
    if (localStorage.getItem(DEMO_SEEDED_FLAG) === '1') return
  } catch {
    // storage unavailable — still seed in-memory DB for this session
  }
  const db = await getDb()
  const existing = await db.get(STORE, DEMO_BOOK.id)
  if (!existing) {
    const record: BookRecord = { id: DEMO_BOOK.id, doc: DEMO_BOOK, addedAt: 0 }
    await db.put(STORE, record, DEMO_BOOK.id)
  }
  try {
    localStorage.setItem(DEMO_SEEDED_FLAG, '1')
  } catch {
    // ignore
  }
}
