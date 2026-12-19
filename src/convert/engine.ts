import { AiError } from '../ai/deepseek'
import { IS_MOCK_AI } from '../config'
import { DEMO_BOOK } from '../demo/book'
import { newBookId } from '../library/books'
import type { BookDoc } from '../book/types'
import { assemblePdfBook, type PageOutcome } from './assemble'
import type { RawBlock } from './html'
import {
  canvasToCover,
  canvasToJpeg,
  cropVerticalHalf,
  extractPageText,
  getPdfInfo,
  openPdf,
  renderPdfPageToCanvas,
  resolveOutline,
  type OutlineEntry,
  type PdfLine,
} from './pdfjs'
import { convertPageWithVision, type VisionPageResult } from './vision'

const CONCURRENCY = 3
const HALF_PAGE_WORD_THRESHOLD = 450
const FATAL_CODES = ['invalid_key', 'insufficient_balance']

export interface PdfPreview {
  pageCount: number
  title?: string
  author?: string
  outlineChapters: number
}

export interface ConversionProgress {
  done: number
  total: number
}

export interface ConvertPdfOptions {
  apiKey: string
  baseUrl?: string
  signal?: AbortSignal
  onProgress?: (progress: ConversionProgress) => void
}

export interface ConvertResult {
  doc: BookDoc
  coverDataUrl?: string
}

function cleanPdfTitle(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled'
  )
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/** Cheap local reflow used when the Vision call fails on a page that still has extractable text. */
function fallbackBlocks(lines: PdfLine[]): RawBlock[] {
  const blocks: RawBlock[] = []
  let current = ''
  const flush = () => {
    const text = current.replace(/\s+/g, ' ').trim()
    current = ''
    if (text.length > 1) blocks.push({ type: 'paragraph', text })
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].text
    current = current ? `${current} ${line}` : line
    const next = lines[index + 1]?.text ?? ''
    const endsSentence = /[.!?:"”’]$/.test(line)
    const nextStartsUpper = /^[A-Z0-9“"'(]/.test(next)
    if (endsSentence && nextStartsUpper && current.split(/\s+/).length > 8) flush()
  }
  flush()
  return blocks
}

/** Read basic PDF info for the estimate/confirm sheet (local only). */
export async function inspectPdfFile(file: File): Promise<PdfPreview> {
  const buffer = await file.arrayBuffer()
  const pdf = await openPdf(buffer)
  try {
    const info = await getPdfInfo(pdf)
    const outline = await resolveOutline(pdf)
    return {
      pageCount: pdf.numPages,
      title: info.title,
      author: info.author,
      outlineChapters: outline.length,
    }
  } finally {
    void pdf.loadingTask.destroy().catch(() => undefined)
  }
}

/** Demo-mode conversion: produces a sample 2-chapter book locally without network calls. */
async function mockConvertPdf(file: File, options: ConvertPdfOptions): Promise<ConvertResult> {
  const title = cleanPdfTitle(file.name)
  let total = 12
  try {
    const pdf = await openPdf(await file.arrayBuffer())
    total = Math.max(1, pdf.numPages)
    void pdf.loadingTask.destroy().catch(() => undefined)
  } catch {
    // unreadable in demo mode too — still return the sample so the flow can be previewed
  }
  const steps = Math.min(total, 12)
  for (let step = 1; step <= steps; step += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 100))
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    options.onProgress?.({ done: Math.round((step / steps) * total), total })
  }
  const sections = DEMO_BOOK.sections.slice(0, 2).map((section, sectionIndex) => ({
    ...section,
    id: `s-${String(sectionIndex + 1).padStart(3, '0')}`,
    blocks: section.blocks.map((block, blockIndex) => ({ ...block, id: `${sectionIndex}:${blockIndex}` })),
  }))
  const doc: BookDoc = {
    id: newBookId('book'),
    title,
    author: 'Demo conversion',
    language: 'en',
    source: 'pdf',
    attribution:
      'Demo-mode sample conversion — enable real mode (VITE_AI_MODE=real) with a DeepSeek key for real Vision conversion.',
    sections,
  }
  return { doc }
}

/**
 * Convert a PDF file into a BookDoc using DeepSeek Vision (deepseek-flash) per page:
 * render page → JPEG (two vertical halves when the page is text-dense) → Vision JSON →
 * sanitised blocks → chapters assembled from outline / chapter hints / auto parts.
 * Individual page failures fall back to local text extraction, so one bad page never kills the job.
 */
export async function convertPdfFile(file: File, options: ConvertPdfOptions): Promise<ConvertResult> {
  if (IS_MOCK_AI) return mockConvertPdf(file, options)

  const buffer = await file.arrayBuffer()
  const pdf = await openPdf(buffer)
  const pageCount = pdf.numPages
  const info = await getPdfInfo(pdf)
  const outline: OutlineEntry[] = await resolveOutline(pdf)
  const title = info.title?.trim() || cleanPdfTitle(file.name)

  const pages: Array<PageOutcome | undefined> = new Array(pageCount)
  let coverDataUrl: string | undefined
  let nextIndex = 0
  let done = 0
  let fatal: unknown = null

  const processPage = async (index: number): Promise<PageOutcome> => {
    const page = await pdf.getPage(index + 1)
    try {
      if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const textInfo = await extractPageText(page)
      const crops: 1 | 2 = textInfo.words > HALF_PAGE_WORD_THRESHOLD ? 2 : 1
      const canvas = await renderPdfPageToCanvas(page, 1400)
      if (index === 0 && !coverDataUrl) coverDataUrl = canvasToCover(canvas, 360)
      const images = crops === 2 ? [cropVerticalHalf(canvas, 'top'), cropVerticalHalf(canvas, 'bottom')] : [canvasToJpeg(canvas)]
      canvas.width = 0
      canvas.height = 0

      let result: VisionPageResult | null = null
      let lastError: unknown = null
      for (let attempt = 0; attempt < 2 && !result; attempt += 1) {
        try {
          result = await convertPageWithVision({
            images,
            pageNumber: index + 1,
            pageCount,
            crops,
            apiKey: options.apiKey,
            baseUrl: options.baseUrl,
            signal: options.signal,
          })
        } catch (error) {
          lastError = error
          if (isAbortError(error)) throw error
          if (error instanceof AiError && (FATAL_CODES.includes(error.code) || error.code === 'network' || error.code === 'timeout' || error.code === 'rate_limited')) {
            throw error
          }
        }
      }
      if (!result) throw lastError ?? new AiError('bad_response', 'Vision conversion failed for this page.')

      const usable = result.blocks.length > 0
      if (result.pageType === 'blank' && !usable) {
        return { index, status: 'done', blocks: [], pageType: 'blank', chapterTitle: null }
      }
      if (!usable && textInfo.words > 0) {
        return {
          index,
          status: 'fallback',
          blocks: fallbackBlocks(textInfo.lines),
          pageType: result.pageType,
          chapterTitle: result.chapterTitle,
        }
      }
      return {
        index,
        status: 'done',
        blocks: result.blocks,
        pageType: result.pageType,
        chapterTitle: result.chapterTitle,
      }
    } catch (error) {
      if (isAbortError(error)) throw error
      if (error instanceof AiError && FATAL_CODES.includes(error.code)) throw error
      // Non-fatal page failure: fall back to local text when available.
      try {
        const textInfo = await extractPageText(page)
        if (textInfo.words > 0) {
          return { index, status: 'fallback', blocks: fallbackBlocks(textInfo.lines), error: error instanceof Error ? error.message : 'page failed' }
        }
      } catch {
        // ignore fallback failure
      }
      return { index, status: 'failed', blocks: [], error: error instanceof Error ? error.message : 'page failed' }
    } finally {
      try {
        page.cleanup()
      } catch {
        // ignore
      }
    }
  }

  try {
    const worker = async () => {
      while (true) {
        if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        if (fatal) throw fatal
        const index = nextIndex
        nextIndex += 1
        if (index >= pageCount) return
        try {
          pages[index] = await processPage(index)
        } catch (error) {
          if (isAbortError(error) || (error instanceof AiError && FATAL_CODES.includes(error.code))) {
            fatal = fatal ?? error
            throw error
          }
          pages[index] = { index, status: 'failed', blocks: [] }
        }
        done += 1
        options.onProgress?.({ done, total: pageCount })
      }
    }
    const settled = await Promise.allSettled(
      Array.from({ length: CONCURRENCY }, () => worker()),
    )
    for (const outcome of settled) {
      if (outcome.status === 'rejected') {
        const reason = outcome.reason
        if (isAbortError(reason) || (reason instanceof AiError && FATAL_CODES.includes(reason.code))) {
          throw reason
        }
      }
    }
    if (fatal) throw fatal
  } finally {
    void pdf.loadingTask.destroy().catch(() => undefined)
  }

  const doc = assemblePdfBook({
    id: newBookId('book'),
    title,
    author: info.author,
    pageCount,
    pages,
    outline,
  })
  if (doc.sections.length === 0) {
    throw new AiError('bad_response', 'No readable text was found in this PDF.')
  }
  return { doc, coverDataUrl }
}
