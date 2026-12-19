import type { Block } from '../book/types'

export type RawBlock = Omit<Block, 'id'>

/**
 * Convert the model's HTML subset into text blocks. No model HTML is ever rendered raw:
 * only textContent of recognised block tags is kept, everything else is flattened.
 */
export function htmlToBlocks(html: string): RawBlock[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const output: RawBlock[] = []
  let loose = ''

  const clean = (value: string) => value.replace(/\s+/g, ' ').trim()
  const flushLoose = () => {
    const text = clean(loose)
    loose = ''
    if (text.length > 1) output.push({ type: 'paragraph', text })
  }
  const push = (type: Block['type'], text: string, level?: 1 | 2 | 3) => {
    const value = clean(text)
    if (value) output.push({ type, text: value, ...(level ? { level } : {}) })
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      loose += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()

    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IMG' || tag === 'SVG' || tag === 'IFRAME' || tag === 'NOSCRIPT') return
    if (tag === 'BR') {
      loose += ' '
      return
    }
    if (/^H[1-6]$/.test(tag)) {
      flushLoose()
      push('heading', el.textContent ?? '', Math.min(3, Number(tag[1])) as 1 | 2 | 3)
      return
    }
    if (tag === 'P') {
      flushLoose()
      push('paragraph', el.textContent ?? '')
      return
    }
    if (tag === 'LI') {
      flushLoose()
      push('listItem', el.textContent ?? '')
      return
    }
    if (tag === 'BLOCKQUOTE') {
      flushLoose()
      push('quote', el.textContent ?? '')
      return
    }
    if (tag === 'HR') {
      flushLoose()
      return
    }

    for (const child of Array.from(el.childNodes)) walk(child)
    if (['DIV', 'SECTION', 'ARTICLE', 'TABLE', 'TR', 'TD', 'TH', 'UL', 'OL', 'FIGURE'].includes(tag)) {
      loose += ' '
    }
  }

  for (const child of Array.from(doc.body.childNodes)) walk(child)
  flushLoose()
  return output
}
