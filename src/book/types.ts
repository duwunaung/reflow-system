/** Document model — the single contract shared by reader, summariser and evals (see ARCHITECTURE.md §4.1). */

export type BlockType = 'paragraph' | 'heading' | 'quote' | 'listItem'

export interface Block {
  id: string
  type: BlockType
  text: string
  level?: 1 | 2 | 3
}

export interface Section {
  id: string
  title: string
  blocks: Block[]
  words?: number
}

export interface BookDoc {
  id: string
  title: string
  author?: string
  translator?: string
  language?: string
  source: 'demo' | 'pdf' | 'epub'
  attribution?: string
  sections: Section[]
}
