import type { Block, BookDoc, Section } from '../book/types'
import type { ChapterBrief } from './types'

/**
 * Build the flippable "Briefs edition": one synthetic section per original chapter
 * (same order and titles so chapter numbers stay aligned), made from its brief.
 * Chapters without a brief yet get a friendly placeholder.
 */
export function buildBriefDoc(book: BookDoc, briefs: Record<string, ChapterBrief>): BookDoc {
  const sections: Section[] = book.sections.map((section) => {
    const brief = briefs[section.id]
    const blocks: Block[] = []
    const push = (type: Block['type'], text: string) => {
      blocks.push({ id: `brief:${section.id}:${blocks.length}`, type, text })
    }

    if (!brief) {
      push('paragraph', 'This chapter has not been summarised yet. Open ✦ Summarise to generate its brief.')
    } else {
      push('paragraph', `TL;DR — ${brief.tldr}`)
      for (const point of brief.keyPoints) push('listItem', point)
      if (brief.quote) push('quote', `“${brief.quote.text}”`)
      if (brief.terms.length > 0) {
        push('paragraph', `Key terms: ${brief.terms.map((term) => `${term.term} — ${term.definition}`).join(' · ')}`)
      }
    }

    return {
      id: `brief-${section.id}`,
      title: section.title,
      blocks,
      words: blocks.reduce((total, block) => total + block.text.split(/\s+/).filter(Boolean).length, 0),
    }
  })

  return {
    ...book,
    id: `${book.id}::briefs`,
    sections,
  }
}
