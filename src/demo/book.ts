import type { BookDoc } from '../book/types'
import raw from './artOfWar.json'

/**
 * Bundled public-domain demo book: The Art of War (Sun Tzu, tr. Lionel Giles, 1910).
 * Source: Project Gutenberg eBook #132; critical footnotes omitted for this prototype edition.
 * 13 chapters · 445 paragraphs · ~10,400 words.
 */
export const DEMO_BOOK = raw as unknown as BookDoc
