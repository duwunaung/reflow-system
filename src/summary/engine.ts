import { chatCompletion, parseJsonObject } from '../ai/chat'
import { AiError } from '../ai/deepseek'
import { DEFAULT_MODEL, IS_MOCK_AI, SUMMARY_TIMEOUT_MS } from '../config'
import type { BookDoc, Section } from '../book/types'
import {
  SUMMARY_PROMPT_VERSION,
  SUMMARY_SYSTEM_PROMPT,
  buildSummaryRepairPrompt,
} from './prompt'
import type { ChapterBrief } from './types'

const BREAK_CODES = ['invalid_key', 'insufficient_balance', 'network', 'timeout', 'rate_limited']

function normalizeForMatch(value: string): string {
  return value
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** The quote is kept only if it is a real substring of a block (ARCHITECTURE.md §15.3). */
export function groundQuote(quote: unknown, section: Section): ChapterBrief['quote'] {
  if (!quote || typeof quote !== 'object') return null
  const candidate = quote as { text?: unknown; blockId?: unknown }
  if (typeof candidate.text !== 'string') return null
  const text = candidate.text.replace(/\s+/g, ' ').trim()
  const wanted = normalizeForMatch(text)
  if (wanted.length < 8) return null
  const claimedId = typeof candidate.blockId === 'string' ? candidate.blockId : ''
  const claimed = section.blocks.find((block) => block.id === claimedId)
  if (claimed && normalizeForMatch(claimed.text).includes(wanted)) {
    return { text, blockId: claimed.id }
  }
  const found = section.blocks.find((block) => normalizeForMatch(block.text).includes(wanted))
  return found ? { text, blockId: found.id } : null
}

function cleanStringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return []
  const cleaned: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.replace(/\s+/g, ' ').trim()
    if (text) cleaned.push(text)
    if (cleaned.length >= max) break
  }
  return cleaned
}

function cleanTerms(value: unknown): ChapterBrief['terms'] {
  if (!Array.isArray(value)) return []
  const terms: ChapterBrief['terms'] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const record = item as { term?: unknown; definition?: unknown }
    const term = typeof record.term === 'string' ? record.term.replace(/\s+/g, ' ').trim() : ''
    const definition = typeof record.definition === 'string' ? record.definition.replace(/\s+/g, ' ').trim() : ''
    if (term && definition) terms.push({ term, definition })
    if (terms.length >= 4) break
  }
  return terms
}

function buildBriefFromParsed(
  section: Section,
  parsed: Record<string, unknown>,
  opts: { demo?: boolean } = {},
): ChapterBrief | null {
  const tldr = typeof parsed.tldr === 'string' ? parsed.tldr.replace(/\s+/g, ' ').trim() : ''
  if (!tldr) return null
  const keyPoints = cleanStringList(parsed.keyPoints, 5)
  if (keyPoints.length === 0) return null
  return {
    sectionId: section.id,
    tldr,
    keyPoints,
    quote: groundQuote(parsed.quote, section),
    terms: cleanTerms(parsed.terms),
    model: DEFAULT_MODEL,
    promptVersion: SUMMARY_PROMPT_VERSION,
    createdAt: Date.now(),
    ...(opts.demo ? { demo: true } : {}),
  }
}

function truncateWords(text: string, maxWords: number): string {
  const words = text.replace(/\s+/g, ' ').trim().split(/\s+/)
  return words.length <= maxWords ? words.join(' ') : `${words.slice(0, maxWords).join(' ')}…`
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Demo-mode brief derived deterministically from the chapter text (labelled demo). */
function mockBrief(section: Section): ChapterBrief {
  const paragraphs = section.blocks.map((block) => block.text)
  const sentences = paragraphs
    .flatMap((text) => text.split(/(?<=[.!?])\s+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 24)
  const firstBlock = section.blocks.find((block) => block.text.length > 24) ?? section.blocks[0]
  const tldr = truncateWords(sentences[0] ?? firstBlock?.text ?? section.title, 28)
  const keyPoints = (sentences.length >= 3 ? sentences.slice(1, 4) : paragraphs.slice(1, 4))
    .map((sentence) => truncateWords(sentence, 18))
  while (keyPoints.length < 3) keyPoints.push(truncateWords(section.title, 18))
  let quote: ChapterBrief['quote'] = null
  if (firstBlock) {
    const firstSentence = (firstBlock.text.split(/(?<=[.!?])\s+/)[0] ?? firstBlock.text).trim()
    if (firstSentence.length >= 12) quote = { text: firstSentence, blockId: firstBlock.id }
  }
  return {
    sectionId: section.id,
    tldr,
    keyPoints,
    quote,
    terms: [],
    model: DEFAULT_MODEL,
    promptVersion: SUMMARY_PROMPT_VERSION,
    createdAt: Date.now(),
    demo: true,
  }
}

export interface SummarizeOptions {
  apiKey: string
  baseUrl?: string
  signal?: AbortSignal
}

/**
 * Summarise one chapter into a structured brief.
 * Order: demo fixture (mock mode) | DeepSeek chapter-summary@1 → validate + quote grounding → one repair retry.
 */
export async function summarizeSection(
  _book: BookDoc,
  section: Section,
  options: SummarizeOptions,
): Promise<ChapterBrief> {
  if (section.blocks.length === 0) {
    throw new AiError('bad_response', 'This chapter has no text to summarise.')
  }

  if (IS_MOCK_AI) {
    try {
      await delay(360 + Math.min(600, section.blocks.length * 14), options.signal)
    } catch {
      throw new AiError('timeout', 'Summarising took too long. Try again.')
    }
    return mockBrief(section)
  }

  const markedText = section.blocks.map((block) => `[[${block.id}]] ${block.text}`).join('\n\n')
  const userText = `Chapter: ${section.title}\n\n${markedText}`
  const maxTokens = Math.min(2048, Math.max(700, Math.round(markedText.length / 2)))

  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const content = await chatCompletion({
        apiKey: options.apiKey,
        baseUrl: options.baseUrl,
        messages: [
          {
            role: 'system',
            content: attempt === 0 ? SUMMARY_SYSTEM_PROMPT : buildSummaryRepairPrompt('missing or invalid json fields'),
          },
          { role: 'user', content: userText },
        ],
        temperature: 0.3,
        maxTokens,
        json: true,
        thinking: 'disabled',
        signal: options.signal,
        timeoutMs: SUMMARY_TIMEOUT_MS,
      })
      const parsed = parseJsonObject(content)
      const brief = buildBriefFromParsed(section, parsed)
      if (brief) return brief
      lastError = new AiError('bad_response', 'DeepSeek returned a brief without a tldr or key points. Try again.')
    } catch (error) {
      lastError = error
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      if (error instanceof AiError && BREAK_CODES.includes(error.code)) break
    }
  }
  throw lastError ?? new AiError('bad_response', 'Could not summarise this chapter. Try again.')
}

export interface SummaryEstimate {
  chapters: number
  inputTokens: number
  outputTokens: number
  costLowUsd: number
  costHighUsd: number
}

/** Rough cost estimate for summarising the given chapters with deepseek-flash. */
export function estimateSummaries(sections: Section[]): SummaryEstimate {
  let inputTokens = 0
  for (const section of sections) {
    inputTokens += Math.ceil(section.blocks.reduce((total, block) => total + block.text.length, 0) / 4) + 650
  }
  const outputTokens = sections.length * 320
  return {
    chapters: sections.length,
    inputTokens,
    outputTokens,
    costLowUsd: (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000,
    costHighUsd: (inputTokens * 0.3 + outputTokens * 1.2) / 1_000_000,
  }
}
