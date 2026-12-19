import { STORAGE_KEYS } from '../config'

export type ReadingFont = 'literata' | 'source' | 'inter'
export type TurnStyle = 'flip' | 'slide' | 'instant'

export interface ReaderPrefs {
  font: ReadingFont
  fontSize: number
  lineHeight: number
  marginPx: number
  turnStyle: TurnStyle
}

export const FONT_STACKS: Record<ReadingFont, string> = {
  literata: 'var(--font-reading)',
  source: 'var(--font-alt)',
  inter: 'var(--font-ui)',
}

export const FONT_LABELS: Record<ReadingFont, string> = {
  literata: 'Literata',
  source: 'Source',
  inter: 'Inter',
}

export const TURN_LABELS: Record<TurnStyle, string> = {
  flip: 'Flip',
  slide: 'Slide',
  instant: 'Off',
}

export const PREF_LIMITS = {
  fontSize: { min: 15, max: 28 },
  lineHeight: { min: 1.3, max: 1.9 },
  marginPx: { min: 16, max: 40 },
} as const

export const DEFAULT_PREFS: ReaderPrefs = {
  font: 'literata',
  fontSize: 18,
  lineHeight: 1.6,
  marginPx: 24,
  turnStyle: 'flip',
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback
}

export function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.readerPrefs)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>
    return {
      font: parsed.font === 'source' || parsed.font === 'inter' || parsed.font === 'literata' ? parsed.font : DEFAULT_PREFS.font,
      fontSize: Math.round(readNumber(parsed.fontSize, DEFAULT_PREFS.fontSize, PREF_LIMITS.fontSize.min, PREF_LIMITS.fontSize.max)),
      lineHeight: Math.round(readNumber(parsed.lineHeight, DEFAULT_PREFS.lineHeight, PREF_LIMITS.lineHeight.min, PREF_LIMITS.lineHeight.max) * 100) / 100,
      marginPx: Math.round(readNumber(parsed.marginPx, DEFAULT_PREFS.marginPx, PREF_LIMITS.marginPx.min, PREF_LIMITS.marginPx.max)),
      turnStyle:
        parsed.turnStyle === 'slide' || parsed.turnStyle === 'instant' || parsed.turnStyle === 'flip'
          ? parsed.turnStyle
          : DEFAULT_PREFS.turnStyle,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function saveReaderPrefs(prefs: ReaderPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.readerPrefs, JSON.stringify(prefs))
  } catch {
    // storage unavailable — prefs stay in memory for this session
  }
}
