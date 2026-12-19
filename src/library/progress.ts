/** Per-book reading position, stored on this device (localStorage keyed by book id). */
export interface BookProgress {
  sectionIndex: number
  page: number
  percent: number
}

export type ReaderView = 'full' | 'brief'

/** Full text and the Briefs edition keep separate reading positions. */
export interface BookProgressByView {
  full: BookProgress
  brief?: BookProgress
}

const DEFAULT_PROGRESS: BookProgress = { sectionIndex: 0, page: 0, percent: 0 }

function storageKey(bookId: string): string {
  return `reflow.progress.${bookId}`
}

function parseProgress(raw: unknown): BookProgress | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const parsed = raw as Partial<BookProgress>
  if (typeof parsed.sectionIndex !== 'number' && typeof parsed.page !== 'number') return undefined
  const sectionIndex =
    Number.isInteger(parsed.sectionIndex) && (parsed.sectionIndex as number) >= 0 ? (parsed.sectionIndex as number) : 0
  const page = Number.isInteger(parsed.page) && (parsed.page as number) >= 0 ? (parsed.page as number) : 0
  const percent = Number.isFinite(parsed.percent) ? Math.min(100, Math.max(0, Math.round(parsed.percent as number))) : 0
  return { sectionIndex, page, percent }
}

/**
 * Loads both view positions. An older flat `{ sectionIndex, page, percent }` record is read as
 * the Full text position so existing reading progress survives the upgrade.
 */
export function loadBookProgress(bookId: string): BookProgressByView {
  try {
    const raw = localStorage.getItem(storageKey(bookId))
    if (!raw) return { full: DEFAULT_PROGRESS }
    const data = JSON.parse(raw) as Record<string, unknown>
    const full = parseProgress(data.full) ?? parseProgress(data) ?? DEFAULT_PROGRESS
    const brief = parseProgress(data.brief)
    return brief ? { full, brief } : { full }
  } catch {
    return { full: DEFAULT_PROGRESS }
  }
}

export function saveBookProgress(bookId: string, view: ReaderView, progress: BookProgress): void {
  try {
    const existing = loadBookProgress(bookId)
    const next: BookProgressByView = { ...existing, [view]: progress }
    localStorage.setItem(storageKey(bookId), JSON.stringify(next))
  } catch {
    // storage can be unavailable — progress just won't persist
  }
}

export function clearBookProgress(bookId: string): void {
  try {
    localStorage.removeItem(storageKey(bookId))
  } catch {
    // ignore
  }
}
