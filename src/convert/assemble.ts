import type { Block, BookDoc, Section } from '../book/types'
import type { OutlineEntry } from './pdfjs'
import type { RawBlock } from './html'
import type { PageType } from './vision'

export interface PageOutcome {
  index: number
  status: 'done' | 'fallback' | 'failed'
  blocks: RawBlock[]
  pageType?: PageType
  chapterTitle?: string | null
  error?: string
}

export interface AssembleInput {
  id: string
  title: string
  author?: string
  language?: string
  pageCount: number
  pages: Array<PageOutcome | undefined>
  outline: OutlineEntry[]
}

interface RawSection {
  title: string
  start: number
  end: number
}

function wordsOf(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/**
 * Pages → chapters (PDF outline → model chapter-start hints → automatic ~10-page parts).
 * Blocks get stable ids `${sectionIndex}:${blockIndex}` and a leading heading that merely
 * repeats the chapter title is dropped (the reader renders its own chapter opener).
 */
export function assemblePdfBook(input: AssembleInput): BookDoc {
  const pageCount = input.pageCount
  const pages: PageOutcome[] = Array.from(
    { length: pageCount },
    (_, index) => input.pages[index] ?? { index, status: 'failed', blocks: [] },
  )

  let rawSections: RawSection[] = []

  // 1. PDF outline
  const outline = input.outline.filter((entry) => entry.pageIndex >= 0 && entry.pageIndex < pageCount)
  if (outline.length >= 2) {
    for (let index = 0; index < outline.length; index += 1) {
      const start = outline[index].pageIndex
      const end = index + 1 < outline.length ? outline[index + 1].pageIndex - 1 : pageCount - 1
      if (end >= start) rawSections.push({ title: outline[index].title, start, end })
    }
    if (rawSections.length > 0 && rawSections[0].start > 0) {
      // Pages before the first outlined chapter: drop them if they are only front matter
      // (cover, contents, blank/image pages); otherwise keep them with chapter 1.
      const leading = pages.slice(0, rawSections[0].start)
      const onlyFurniture = leading.every((page) =>
        ['front-matter', 'toc', 'blank', 'image'].includes(page.pageType ?? ''),
      )
      if (!onlyFurniture) rawSections[0] = { ...rawSections[0], start: 0 }
    }
  }

  // 2. Model chapter-start hints
  if (rawSections.length < 2) {
    const starts = pages
      .map((page, index) => ({ page, index }))
      .filter(({ page }) => page.pageType === 'chapter-start' && page.chapterTitle)
    if (starts.length >= 2) {
      rawSections = starts.map(({ page, index }, position) => ({
        title: page.chapterTitle as string,
        start: index,
        end: position + 1 < starts.length ? starts[position + 1].index - 1 : pageCount - 1,
      }))
      if (rawSections[0].start > 0) rawSections[0] = { ...rawSections[0], start: 0 }
    }
  }

  // 3. Auto parts of ~10 pages
  if (rawSections.length < 2) {
    rawSections = []
    const PART = 10
    for (let start = 0; start < pageCount; start += PART) {
      rawSections.push({
        title: `Part ${rawSections.length + 1}`,
        start,
        end: Math.min(pageCount - 1, start + PART - 1),
      })
    }
  }

  const sections: Section[] = []
  for (const raw of rawSections) {
    const rawBlocks: RawBlock[] = []
    for (let pageIndex = raw.start; pageIndex <= raw.end; pageIndex += 1) {
      rawBlocks.push(...pages[pageIndex].blocks)
    }
    const cleaned = rawBlocks
      .map((block) => ({ ...block, text: block.text.replace(/\s+/g, ' ').trim() }))
      .filter((block) => block.text.length > 0)
    if (cleaned.length === 0) continue

    if (cleaned[0].type === 'heading' && cleaned[0].text.toLowerCase() === raw.title.toLowerCase()) {
      cleaned.shift()
    }
    if (cleaned.length === 0) continue

    const sectionIndex = sections.length
    const blocks: Block[] = cleaned.map((block, blockIndex) => ({
      id: `${sectionIndex}:${blockIndex}`,
      type: block.type,
      text: block.text,
      ...(block.level ? { level: block.level } : {}),
    }))
    sections.push({
      id: `s-${String(sectionIndex + 1).padStart(3, '0')}`,
      title: raw.title,
      blocks,
      words: blocks.reduce((total, block) => total + wordsOf(block.text), 0),
    })
  }

  return {
    id: input.id,
    title: input.title,
    author: input.author,
    language: input.language ?? 'en',
    source: 'pdf',
    attribution: 'Converted with DeepSeek Vision (deepseek-flash) — AI transcription may contain small errors',
    sections,
  }
}
