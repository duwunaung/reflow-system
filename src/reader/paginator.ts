import type { Block, Section } from '../book/types'
import { FONT_STACKS, type ReadingFont } from './prefs'

/** Horizontal gap between CSS multi-column pages — also the distance a flipped page travels. */
export const COLUMN_GAP = 48

export interface MeasureOptions {
  font: ReadingFont
  fontSize: number
  lineHeight: number
  gap?: number
  /** True while rendering the Briefs edition (disables the chapter drop cap, like the reader). */
  brief?: boolean
}

/** Same element/class structure as the React renderer for each block type. */
function buildBlockElement(block: Block): HTMLElement {
  let element: HTMLElement
  if (block.type === 'heading') {
    element = document.createElement('h3')
    element.className = 'r-h'
  } else if (block.type === 'quote') {
    element = document.createElement('blockquote')
    element.className = 'r-quote'
  } else if (block.type === 'listItem') {
    element = document.createElement('p')
    element.className = 'r-li'
  } else {
    element = document.createElement('p')
  }
  element.setAttribute('data-block-id', block.id)
  element.textContent = block.type === 'listItem' ? `• ${block.text}` : block.text
  return element
}

/**
 * Count the pages of one section without React, using a hidden DOM node styled exactly
 * like the visible `.reader-columns` element (same class names, same inline geometry and
 * font). CSS multi-column with a fixed height produces overflow columns; `scrollWidth`
 * therefore equals `pages * width + (pages - 1) * gap`.
 *
 * The dictionary card is an overlay and never enters this flow, so page counts are unaffected by it.
 */
export function measureSectionPages(
  section: Section,
  chapterNumber: number,
  width: number,
  height: number,
  options: MeasureOptions,
): number {
  const gap = options.gap ?? COLUMN_GAP
  const host = document.createElement('div')
  host.className = options.brief ? 'reader-columns reader-columns--brief' : 'reader-columns'
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    'visibility:hidden',
    'pointer-events:none',
    `width:${width}px`,
    `height:${height}px`,
    `column-width:${width}px`,
    `column-gap:${gap}px`,
    'column-fill:auto',
    `font-family:${FONT_STACKS[options.font]}`,
    `font-size:${options.fontSize}px`,
    `line-height:${options.lineHeight}`,
  ].join(';')

  const opener = document.createElement('header')
  opener.className = 'chapter-opener'
  const eyebrow = document.createElement('div')
  eyebrow.className = 'chapter-eyebrow'
  eyebrow.textContent = `Chapter ${chapterNumber}`
  const title = document.createElement('h2')
  title.className = 'chapter-title'
  title.textContent = section.title
  const rule = document.createElement('span')
  rule.className = 'chapter-rule'
  opener.append(eyebrow, title, rule)
  host.appendChild(opener)

  for (const block of section.blocks) {
    host.appendChild(buildBlockElement(block))
  }

  document.body.appendChild(host)
  const pages = Math.max(1, Math.round((host.scrollWidth + gap) / (width + gap)))
  host.remove()
  return pages
}
