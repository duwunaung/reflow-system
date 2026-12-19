import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export type { PDFDocumentProxy, PDFPageProxy }

export interface PdfLine {
  text: string
  x: number
  y: number
  height: number
}

export interface PdfTextInfo {
  lines: PdfLine[]
  words: number
}

export async function openPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  return await pdfjsLib.getDocument({ data: new Uint8Array(data) }).promise
}

export interface PdfMetadata {
  title?: string
  author?: string
}

export async function getPdfInfo(pdf: PDFDocumentProxy): Promise<PdfMetadata> {
  try {
    const metadata = await pdf.getMetadata()
    const info = (metadata?.info ?? {}) as { Title?: unknown; Author?: unknown }
    const title = typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : undefined
    const author = typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : undefined
    return { title, author }
  } catch {
    return {}
  }
}

export interface OutlineEntry {
  title: string
  pageIndex: number
}

/** Top-level PDF outline entries resolved to 0-based page indices, sorted and de-duplicated. */
export async function resolveOutline(pdf: PDFDocumentProxy): Promise<OutlineEntry[]> {
  try {
    const outline = await pdf.getOutline()
    if (!outline || outline.length === 0) return []
    const entries: OutlineEntry[] = []
    for (const item of outline) {
      const title = (item.title ?? '').replace(/\s+/g, ' ').trim()
      if (!title || !item.dest) continue
      let destination: unknown = item.dest
      if (typeof destination === 'string') {
        destination = await pdf.getDestination(destination).catch(() => null)
      }
      if (!Array.isArray(destination) || destination.length === 0) continue
      const ref = destination[0]
      let pageIndex = -1
      try {
        if (typeof ref === 'number') {
          pageIndex = ref
        } else if (ref && typeof ref === 'object') {
          pageIndex = await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0])
        }
      } catch {
        pageIndex = -1
      }
      if (pageIndex >= 0 && pageIndex < pdf.numPages) entries.push({ title, pageIndex })
    }
    entries.sort((a, b) => a.pageIndex - b.pageIndex)
    return entries.filter((entry, index) => index === 0 || entry.pageIndex !== entries[index - 1].pageIndex)
  } catch {
    return []
  }
}

/** Extract text lines (for the word-count heuristic and the local fallback). */
export async function extractPageText(page: PDFPageProxy): Promise<PdfTextInfo> {
  const content = await page.getTextContent()
  const raw: Array<{ str: string; x: number; y: number; height: number }> = []
  for (const item of content.items) {
    if (!('str' in item)) continue
    const str = item.str
    if (!str || !str.trim()) continue
    const transform = item.transform as number[]
    raw.push({
      str,
      x: transform[4] ?? 0,
      y: Math.round((transform[5] ?? 0) * 2) / 2,
      height: item.height || 10,
    })
  }
  raw.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x))

  const lines: PdfLine[] = []
  for (const item of raw) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - item.y) <= 2) {
      const needsSpace = !last.text.endsWith(' ') && !item.str.startsWith(' ')
      last.text = `${last.text}${needsSpace ? ' ' : ''}${item.str}`
      last.height = Math.max(last.height, item.height)
    } else {
      lines.push({ text: item.str, x: item.x, y: item.y, height: item.height })
    }
  }
  const cleaned = lines
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, ' ').trim() }))
    .filter((line) => line.text.length > 0)
  const plain = cleaned.map((line) => line.text).join(' ')
  return { lines: cleaned, words: plain.split(/\s+/).filter(Boolean).length }
}

export async function renderPdfPageToCanvas(page: PDFPageProxy, targetWidth = 1400): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(2.5, Math.max(0.8, targetWidth / Math.max(1, base.width)))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  await page.render({ canvas, viewport }).promise
  return canvas
}

export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.82): string {
  return canvas.toDataURL('image/jpeg', quality)
}

/** Top or bottom half (with a small overlap) of a rendered page, for dense text pages. */
export function cropVerticalHalf(canvas: HTMLCanvasElement, half: 'top' | 'bottom', quality = 0.82): string {
  const width = canvas.width
  const height = canvas.height
  const overlap = Math.round(height * 0.06)
  const mid = Math.round(height / 2)
  const sourceY = half === 'top' ? 0 : Math.max(0, mid - overlap)
  const sourceHeight = half === 'top' ? Math.min(height, mid + overlap) : height - sourceY
  const out = document.createElement('canvas')
  out.width = width
  out.height = Math.max(1, sourceHeight)
  const context = out.getContext('2d')
  if (!context) return canvasToJpeg(canvas, quality)
  context.drawImage(canvas, 0, sourceY, width, sourceHeight, 0, 0, width, sourceHeight)
  return out.toDataURL('image/jpeg', quality)
}

/** Small JPEG cover rendered from the page-1 canvas. */
export function canvasToCover(canvas: HTMLCanvasElement, maxWidth = 360): string | undefined {
  try {
    const scale = Math.min(1, maxWidth / Math.max(1, canvas.width))
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(canvas.width * scale))
    out.height = Math.max(1, Math.round(canvas.height * scale))
    const context = out.getContext('2d')
    if (!context) return undefined
    context.drawImage(canvas, 0, 0, out.width, out.height)
    return out.toDataURL('image/jpeg', 0.82)
  } catch {
    return undefined
  }
}
