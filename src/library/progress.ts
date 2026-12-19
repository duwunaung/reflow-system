/** Per-book reading position, stored on this device (localStorage keyed by book id). */
export interface BookProgress {
  sectionIndex: number
  page: number
  percent: number
}

const DEFAULT_PROGRESS: BookProgress = { sectionIndex: 0, page: 0, percent: 0 }

function storageKey(bookId: string): string {
  return `reflow.progress.${bookId}`
}

export function loadBookProgress(bookId: string): BookProgress {
  try {
    const raw = localStorage.getItem(storageKey(bookId))
    if (!raw) return DEFAULT_PROGRESS
    const parsed = JSON.parse(raw) as Partial<BookProgress>
    const sectionIndex =
      Number.isInteger(parsed.sectionIndex) && (parsed.sectionIndex as number) >= 0 ? (parsed.sectionIndex as number) : 0
    const page = Number.isInteger(parsed.page) && (parsed.page as number) >= 0 ? (parsed.page as number) : 0
    const percent = Number.isFinite(parsed.percent) ? Math.min(100, Math.max(0, Math.round(parsed.percent as number))) : 0
    return { sectionIndex, page, percent }
  } catch {
    return DEFAULT_PROGRESS
  }
}

export function saveBookProgress(bookId: string, progress: BookProgress): void {
  try {
    localStorage.setItem(storageKey(bookId), JSON.stringify(progress))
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
