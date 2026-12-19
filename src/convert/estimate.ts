/**
 * Rough cost/time estimate for PDF → BookDoc conversion with deepseek-flash Vision.
 * Tokens per page: ~1,024 image tokens + ~650 prompt tokens in, ~850 output tokens.
 * Pricing per 1M tokens: input $0.15 off-peak / $0.30 peak, output $0.60 / $1.20.
 */
export interface ConversionEstimate {
  pageCount: number
  inputTokens: number
  outputTokens: number
  costLowUsd: number
  costHighUsd: number
  minutesLow: number
  minutesHigh: number
}

export function estimateConversion(pageCount: number): ConversionEstimate {
  const inputTokens = pageCount * 1700
  const outputTokens = pageCount * 850
  return {
    pageCount,
    inputTokens,
    outputTokens,
    costLowUsd: (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000,
    costHighUsd: (inputTokens * 0.3 + outputTokens * 1.2) / 1_000_000,
    // 3 pages in parallel at ~3–7 s per page (vision call + render)
    minutesLow: Math.max(1, Math.round((pageCount / 3) * 4 / 60)),
    minutesHigh: Math.max(1, Math.round((pageCount / 3) * 8 / 60)),
  }
}

export function formatUsd(value: number): string {
  return value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
}

export function formatUsdRange(low: number, high: number): string {
  if (high < 0.01) return '<$0.01'
  if (low < 0.01) return `<$0.01–$${high.toFixed(2)}`
  return `$${low.toFixed(2)}–$${high.toFixed(2)}`
}
