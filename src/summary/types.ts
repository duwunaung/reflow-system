export interface ChapterBrief {
  sectionId: string
  tldr: string
  keyPoints: string[]
  quote: { text: string; blockId: string } | null
  terms: Array<{ term: string; definition: string }>
  model: string
  promptVersion: string
  createdAt: number
  /** True when generated locally by demo-mode fixtures instead of DeepSeek. */
  demo?: boolean
}

export interface BookBriefsRecord {
  bookId: string
  entries: Record<string, ChapterBrief>
  updatedAt: number
}
