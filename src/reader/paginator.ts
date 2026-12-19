import type { Block, Section } from '../book/types'
import { FONT_STACKS, type ReadingFont } from './prefs'

/** Horizontal gap between CSS multi-column pages — also the distance a flipped page travels. */
export const COLUMN_GAP = 48

/* Shared copy so the hidden measurer and the visible React card have identical geometry. */
export const TR_CAPTION_SHOWN = '✦ AI draft · cached · tap to hide'
export const TR_CAPTION_LOADING = 'Translating this paragraph…'
export const TR_ERROR_TITLE = "⚠ Couldn't translate this paragraph"
export const TR_ERROR_HINT = 'Tap to retry'

export interface MeasureCardState {
  status: 'loading' | 'shown' | 'hidden' | 'error'
  text?: string
}

export interface MeasureOptions {
  font: ReadingFont
  fontSize: number
  lineHeight: number
  gap?: number
  /** True while rendering the Briefs edition (disables the chapter drop cap, like the reader). */
  brief?: boolean
  trMode?: boolean
  trBlocks?: Record<string, MeasureCardState | undefined>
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

/** Builds the same DOM structure as <TranslationCard> so card heights match the visible page. */
function buildCard(card: MeasureCardState, blockId: string): HTMLElement {
  const aside = document.createElement('aside')
  aside.setAttribute('data-tr-for', blockId)

  if (card.status === 'loading') {
    aside.className = 'tr-card tr-card--loading'
    const skeleton = document.createElement('div')
    skeleton.className = 'tr-skel'
    for (const width of ['94%', '88%', '56%']) {
      const bar = document.createElement('i')
      bar.style.width = width
      skeleton.appendChild(bar)
    }
    aside.appendChild(skeleton)
    const caption = document.createElement('div')
    caption.className = 'tr-cap'
    const spinner = document.createElement('span')
    spinner.className = 'spinner tr-spin'
    caption.append(spinner, document.createTextNode(TR_CAPTION_LOADING))
    aside.appendChild(caption)
    return aside
  }

  if (card.status === 'error') {
    aside.className = 'tr-card tr-card--error'
    const title = document.createElement('div')
    title.className = 'tr-err'
    title.textContent = TR_ERROR_TITLE
    aside.appendChild(title)
    const caption = document.createElement('div')
    caption.className = 'tr-cap'
    caption.textContent = TR_ERROR_HINT
    aside.appendChild(caption)
    return aside
  }

  aside.className = 'tr-card'
  const burmese = document.createElement('p')
  burmese.className = 'tr-my'
  burmese.lang = 'my'
  burmese.textContent = card.text ?? ''
  aside.appendChild(burmese)
  const caption = document.createElement('div')
  caption.className = 'tr-cap'
  caption.textContent = TR_CAPTION_SHOWN
  aside.appendChild(caption)
  return aside
}

/**
 * Count the pages of one section without React, using a hidden DOM node styled exactly
 * like the visible `.reader-columns` element (same class names, same inline geometry and
 * font). CSS multi-column with a fixed height produces overflow columns; `scrollWidth`
 * therefore equals `pages * width + (pages - 1) * gap`.
 *
 * When translate mode is on, inline translation cards are appended after their source
 * paragraphs (same DOM as the reader) so page counts reflect the extra blocks.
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
    if (options.trMode) {
      const card = options.trBlocks?.[block.id]
      if (card && card.status !== 'hidden') host.appendChild(buildCard(card, block.id))
    }
  }

  document.body.appendChild(host)
  const pages = Math.max(1, Math.round((host.scrollWidth + gap) / (width + gap)))
  host.remove()
  return pages
}
