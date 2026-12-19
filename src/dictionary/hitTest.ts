export interface WordRect {
  x: number
  y: number
  width: number
  height: number
}

export interface WordHit {
  /** The word exactly as it appears in the text (may include an apostrophe, e.g. "don't"). */
  rawWord: string
  /** Normalised lookup key (lowercase). */
  word: string
  /** Bounding box of the word in viewport coordinates. */
  rect: WordRect
  /** The sentence around the word — used as context for the AI fallback. */
  sentence: string
}

// Latin-script words only (covers accented letters like "Tzŭ", skips CJK / Myanmar runs).
const WORD_RE = /[\p{Script=Latin}][\p{Script=Latin}'’-]*/gu

function findWordRange(text: string, offset: number): { start: number; end: number } | null {
  WORD_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = WORD_RE.exec(text)) !== null) {
    const start = match.index
    const raw = match[0].replace(/['’-]+$/, '')
    const end = start + raw.length
    if (raw.length === 0) continue
    if (offset >= start && offset <= end) return { start, end }
    if (start > offset) break
  }
  return null
}

function sentenceAround(text: string, start: number, end: number): string {
  let from = start
  while (from > 0) {
    const previous = text.slice(Math.max(0, from - 2), from)
    if (/[.!?]\s$/.test(previous)) break
    from -= 1
  }
  let to = end
  while (to < text.length) {
    const next = text.slice(to, to + 2)
    if (/[.!?](\s|$)/.test(next)) {
      to += 1
      break
    }
    to += 1
  }
  return text.slice(from, to).replace(/\s+/g, ' ').trim().slice(0, 320)
}

/**
 * Resolve the word under a viewport point inside the reader's text column.
 * Uses the caret APIs (Chrome/Safari: caretRangeFromPoint, Firefox: caretPositionFromPoint).
 */
export function wordAtPoint(clientX: number, clientY: number, container: HTMLElement): WordHit | null {
  // Firefox implements caretPositionFromPoint; Chromium / WebKit implement caretRangeFromPoint
  // (newer Chromium has both). Guard with typeof because either one can be absent at runtime.
  let node: Node | null = null
  let offset = 0

  if (typeof document.caretPositionFromPoint === 'function') {
    const position = document.caretPositionFromPoint(clientX, clientY)
    if (position) {
      node = position.offsetNode
      offset = position.offset
    }
  }
  if (!node && typeof document.caretRangeFromPoint === 'function') {
    const range = document.caretRangeFromPoint(clientX, clientY)
    if (range) {
      node = range.startContainer
      offset = range.startOffset
    }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null

  const parent = node.parentElement
  if (!parent || !container.contains(parent)) return null
  if (parent.closest('button, a, .dict-popover')) return null

  const text = node.textContent ?? ''
  const bounds = findWordRange(text, offset)
  if (!bounds) return null
  const rawWord = text.slice(bounds.start, bounds.end)
  if (!/[A-Za-z]/.test(rawWord)) return null

  const range = document.createRange()
  try {
    range.setStart(node, bounds.start)
    range.setEnd(node, bounds.end)
  } catch {
    return null
  }
  const box = range.getBoundingClientRect()
  if (box.width === 0 && box.height === 0) return null

  return {
    rawWord,
    word: rawWord.toLowerCase().replace(/[’‘]/g, "'"),
    rect: { x: box.left, y: box.top, width: box.width, height: box.height },
    sentence: sentenceAround(text, bounds.start, bounds.end),
  }
}
