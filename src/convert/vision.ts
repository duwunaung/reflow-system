import { chatCompletion, parseJsonObject, type ChatContentPart } from '../ai/chat'
import { CONVERSION_PAGE_TIMEOUT_MS } from '../config'
import { htmlToBlocks, type RawBlock } from './html'
import { PDF_CONVERT_SYSTEM_PROMPT, buildPagePrompt } from './prompt'

export type PageType = 'text' | 'chapter-start' | 'blank' | 'image' | 'toc' | 'front-matter'

const PAGE_TYPES: PageType[] = ['text', 'chapter-start', 'blank', 'image', 'toc', 'front-matter']

export interface VisionPageResult {
  pageType: PageType
  chapterTitle: string | null
  blocks: RawBlock[]
}

export interface VisionPageParams {
  images: string[]
  pageNumber: number
  pageCount: number
  crops: 1 | 2
  apiKey: string
  baseUrl?: string
  signal?: AbortSignal
}

/** One page (or its two vertical halves) → structured blocks via DeepSeek Vision (deepseek-flash). */
export async function convertPageWithVision(params: VisionPageParams): Promise<VisionPageResult> {
  const content: ChatContentPart[] = [
    { type: 'text', text: buildPagePrompt(params.pageNumber, params.pageCount, params.crops) },
    ...params.images.map((url) => ({
      type: 'image_url' as const,
      image_url: { url, detail: 'original' as const },
    })),
  ]
  const raw = await chatCompletion({
    apiKey: params.apiKey,
    baseUrl: params.baseUrl,
    messages: [
      { role: 'system', content: PDF_CONVERT_SYSTEM_PROMPT },
      { role: 'user', content },
    ],
    temperature: 0,
    maxTokens: 4096,
    json: true,
    thinking: 'disabled',
    signal: params.signal,
    timeoutMs: CONVERSION_PAGE_TIMEOUT_MS,
  })

  const parsed = parseJsonObject(raw)
  const pageType = PAGE_TYPES.includes(parsed.pageType as PageType) ? (parsed.pageType as PageType) : 'text'
  const chapterTitle =
    typeof parsed.chapterTitle === 'string' && parsed.chapterTitle.replace(/\s+/g, ' ').trim()
      ? parsed.chapterTitle.replace(/\s+/g, ' ').trim()
      : null
  const html = typeof parsed.html === 'string' ? parsed.html : ''
  return { pageType, chapterTitle, blocks: htmlToBlocks(html) }
}
