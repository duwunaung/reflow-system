import { strFromU8, unzipSync } from 'fflate'
import type { Block, BookDoc, Section } from '../book/types'
import { newBookId } from '../library/books'
import { downscaleImage } from '../lib/image'

export class EpubImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EpubImportError'
  }
}

export interface ImportedEpub {
  doc: BookDoc
  coverDataUrl?: string
}

interface RawBlock {
  type: Block['type']
  text: string
  level?: 1 | 2 | 3
}

interface ManifestItem {
  id: string
  href: string
  path: string
  mediaType: string
  properties: string
}

const HTML_MEDIA = /(xhtml|html)/i
const IMAGE_MEDIA = /^image\/(jpeg|png|gif|webp|svg\+xml)$/i
const CONTAINER_TAGS = new Set([
  'div', 'section', 'article', 'header', 'footer', 'aside', 'ul', 'ol', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'main', 'figure', 'figcaption', 'dl', 'dt', 'dd',
])

function parseMarkup(text: string): Document {
  const parser = new DOMParser()
  const xml = parser.parseFromString(text, 'application/xhtml+xml')
  if (xml.getElementsByTagName('parsererror').length === 0) return xml
  return parser.parseFromString(text, 'text/html')
}

function allByLocalName(root: Document | Element, name: string): Element[] {
  const lower = name.toLowerCase()
  return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName.toLowerCase() === lower)
}

function firstByLocalName(root: Document | Element, name: string): Element | undefined {
  return allByLocalName(root, name)[0]
}

function textOf(el: Element | null | undefined): string {
  return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : ''
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function resolveParts(baseDir: string, relative: string): string {
  const clean = relative.split('#')[0].split('?')[0]
  const raw = clean.startsWith('/') ? clean.slice(1) : baseDir ? `${baseDir}/${clean}` : clean
  const parts: string[] = []
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') parts.pop()
    else parts.push(segment)
  }
  return parts.join('/')
}

function decodedHref(href: string): string {
  const clean = href.split('#')[0].split('?')[0]
  try {
    return decodeURIComponent(clean)
  } catch {
    return clean
  }
}

function cleanFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return base || 'Untitled'
}

function normalizeTitle(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Convert one XHTML document's body into simple text blocks (no HTML is ever rendered raw). */
function extractBlocks(body: Element): RawBlock[] {
  const output: RawBlock[] = []
  let loose = ''

  const clean = (value: string) => value.replace(/\s+/g, ' ').trim()
  const flushLoose = () => {
    const text = clean(loose)
    loose = ''
    if (text) output.push({ type: 'paragraph', text })
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      loose += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.localName.toLowerCase()

    if (tag === 'script' || tag === 'style' || tag === 'head' || tag === 'svg' || tag === 'noscript' || tag === 'img') return
    if (tag === 'br') {
      loose += ' '
      return
    }
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      flushLoose()
      const text = clean(el.textContent ?? '')
      if (text) output.push({ type: 'heading', level: Math.min(3, Number(tag[1])) as 1 | 2 | 3, text })
      return
    }
    if (tag === 'p') {
      flushLoose()
      const text = clean(el.textContent ?? '')
      if (text) output.push({ type: 'paragraph', text })
      return
    }
    if (tag === 'li') {
      flushLoose()
      const text = clean(el.textContent ?? '')
      if (text) output.push({ type: 'listItem', text })
      return
    }
    if (tag === 'blockquote') {
      flushLoose()
      const text = clean(el.textContent ?? '')
      if (text) output.push({ type: 'quote', text })
      return
    }
    if (tag === 'pre') {
      flushLoose()
      const text = clean(el.textContent ?? '')
      if (text) output.push({ type: 'paragraph', text })
      return
    }

    for (const child of Array.from(el.childNodes)) walk(child)
    if (CONTAINER_TAGS.has(tag)) loose += ' '
  }

  for (const child of Array.from(body.childNodes)) walk(child)
  flushLoose()
  return output
}

function collectNavTitles(files: Record<string, Uint8Array>, navItem: ManifestItem): Map<string, string> {
  const titles = new Map<string, string>()
  const bytes = files[navItem.path]
  if (!bytes) return titles
  const doc = parseMarkup(strFromU8(bytes))
  const navs = allByLocalName(doc, 'nav')
  const tocNav =
    navs.find((nav) => {
      for (const attr of Array.from(nav.attributes)) {
        if (attr.localName.toLowerCase() === 'type' && attr.value.toLowerCase().includes('toc')) return true
      }
      return false
    }) ?? navs[0]
  const scope = tocNav ?? doc
  const baseDir = dirname(navItem.path)
  for (const anchor of allByLocalName(scope, 'a')) {
    const href = anchor.getAttribute('href')
    const title = textOf(anchor)
    if (!href || !title) continue
    const path = resolveParts(baseDir, decodedHref(href))
    if (path && !titles.has(path)) titles.set(path, title)
  }
  return titles
}

function collectNcxTitles(files: Record<string, Uint8Array>, ncxItem: ManifestItem): Map<string, string> {
  const titles = new Map<string, string>()
  const bytes = files[ncxItem.path]
  if (!bytes) return titles
  const doc = parseMarkup(strFromU8(bytes))
  const baseDir = dirname(ncxItem.path)
  for (const point of allByLocalName(doc, 'navpoint')) {
    const label = textOf(firstByLocalName(point, 'text'))
    const src = firstByLocalName(point, 'content')?.getAttribute('src')
    if (!label || !src) continue
    const path = resolveParts(baseDir, decodedHref(src))
    if (path && !titles.has(path)) titles.set(path, label)
  }
  return titles
}

async function extractCover(
  files: Record<string, Uint8Array>,
  manifest: Map<string, ManifestItem>,
  opfDoc: Document,
): Promise<string | undefined> {
  let cover = Array.from(manifest.values()).find((item) => item.properties.split(/\s+/).includes('cover-image'))
  if (!cover) {
    const meta = allByLocalName(opfDoc, 'meta').find((el) => (el.getAttribute('name') ?? '').toLowerCase() === 'cover')
    const id = meta?.getAttribute('content')
    if (id) cover = manifest.get(id)
  }
  if (!cover) return undefined
  const bytes = files[cover.path]
  if (!bytes || !IMAGE_MEDIA.test(cover.mediaType)) return undefined
  try {
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: cover.mediaType })
    return await downscaleImage(blob, 360)
  } catch {
    return undefined
  }
}

/**
 * Parse a DRM-free EPUB (2 or 3) fully in the browser into a BookDoc.
 * Chapters come from the spine; titles from nav.xhtml / NCX (or the first heading).
 */
export async function parseEpub(fileName: string, data: ArrayBuffer): Promise<ImportedEpub> {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(data))
  } catch {
    throw new EpubImportError("This file isn't a readable EPUB — it may be damaged.")
  }

  if (Object.prototype.hasOwnProperty.call(files, 'META-INF/encryption.xml')) {
    throw new EpubImportError('This EPUB is DRM-protected and cannot be opened.')
  }

  const containerBytes = files['META-INF/container.xml']
  if (!containerBytes) {
    throw new EpubImportError("This EPUB is missing META-INF/container.xml — it may not be a valid EPUB.")
  }

  try {
    const containerDoc = parseMarkup(strFromU8(containerBytes))
    const rootfiles = allByLocalName(containerDoc, 'rootfile')
    const rootfile =
      rootfiles.find((el) => (el.getAttribute('full-path') ?? '').length > 0) ?? rootfiles[0]
    const opfPath = rootfile?.getAttribute('full-path')
    if (!opfPath || !files[opfPath]) {
      throw new EpubImportError("Couldn't find the package document (OPF) inside this EPUB.")
    }

    const opfDir = dirname(opfPath)
    const opfDoc = parseMarkup(strFromU8(files[opfPath]))

    const title = textOf(firstByLocalName(opfDoc, 'title')) || cleanFileName(fileName)
    const author = textOf(firstByLocalName(opfDoc, 'creator')) || undefined
    const language = textOf(firstByLocalName(opfDoc, 'language')) || undefined

    const manifest = new Map<string, ManifestItem>()
    for (const item of allByLocalName(opfDoc, 'item')) {
      const id = item.getAttribute('id')
      const href = item.getAttribute('href')
      if (!id || !href) continue
      manifest.set(id, {
        id,
        href,
        path: resolveParts(opfDir, decodedHref(href)),
        mediaType: item.getAttribute('media-type') ?? '',
        properties: item.getAttribute('properties') ?? '',
      })
    }

    // Table of contents: EPUB3 nav document first, then EPUB2 NCX.
    const tocTitles = new Map<string, string>()
    const navItem = Array.from(manifest.values()).find((item) => item.properties.split(/\s+/).includes('nav'))
    if (navItem) {
      for (const [path, value] of collectNavTitles(files, navItem)) tocTitles.set(path, value)
    }
    if (tocTitles.size === 0) {
      const spineEl = firstByLocalName(opfDoc, 'spine')
      const ncxId = spineEl?.getAttribute('toc')
      const ncxItem =
        (ncxId ? manifest.get(ncxId) : undefined) ??
        Array.from(manifest.values()).find((item) => item.mediaType === 'application/x-dtbncx+xml')
      if (ncxItem) {
        for (const [path, value] of collectNcxTitles(files, ncxItem)) tocTitles.set(path, value)
      }
    }

    const spineEl = firstByLocalName(opfDoc, 'spine')
    const spineIds = spineEl
      ? allByLocalName(spineEl, 'itemref')
          .map((el) => el.getAttribute('idref'))
          .filter((id): id is string => Boolean(id))
      : []

    const sections: Section[] = []
    for (const idref of spineIds) {
      const item = manifest.get(idref)
      if (!item) continue
      if (item.mediaType && !HTML_MEDIA.test(item.mediaType) && !/\.x?html?$/i.test(item.path)) continue
      const bytes = files[item.path]
      if (!bytes) continue

      const doc = parseMarkup(strFromU8(bytes))
      const body = firstByLocalName(doc, 'body') ?? doc.documentElement
      const rawBlocks = extractBlocks(body).filter((block) => block.text.length > 0)
      if (rawBlocks.length === 0) continue

      let sectionTitle = tocTitles.get(item.path) ?? ''
      if (!sectionTitle && rawBlocks[0].type === 'heading') sectionTitle = rawBlocks[0].text
      if (!sectionTitle) sectionTitle = `Section ${sections.length + 1}`

      // Avoid repeating the chapter title right under the reader's chapter opener.
      if (rawBlocks[0].type === 'heading' && normalizeTitle(rawBlocks[0].text) === normalizeTitle(sectionTitle)) {
        rawBlocks.shift()
      }
      if (rawBlocks.length === 0) continue

      const sectionIndex = sections.length
      const blocks: Block[] = rawBlocks.map((block, blockIndex) => ({
        id: `${sectionIndex}:${blockIndex}`,
        type: block.type,
        text: block.text,
        ...(block.level ? { level: block.level } : {}),
      }))
      sections.push({
        id: `s-${String(sectionIndex + 1).padStart(3, '0')}`,
        title: sectionTitle,
        blocks,
        words: blocks.reduce((total, block) => total + block.text.split(/\s+/).filter(Boolean).length, 0),
      })
    }

    if (sections.length === 0) {
      throw new EpubImportError("This EPUB doesn't contain any readable text chapters.")
    }

    const coverDataUrl = await extractCover(files, manifest, opfDoc)
    const doc: BookDoc = {
      id: newBookId('book'),
      title,
      author,
      language,
      source: 'epub',
      sections,
    }
    return { doc, coverDataUrl }
  } catch (error) {
    if (error instanceof EpubImportError) throw error
    throw new EpubImportError('Could not read this EPUB — it may be damaged or use an unsupported layout.')
  }
}
