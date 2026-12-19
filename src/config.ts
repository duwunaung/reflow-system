export const APP_NAME = 'Reflow'

export const DEFAULT_BASE_URL = 'https://api.deepseek.com'
export const DEFAULT_MODEL = 'deepseek-flash'

/**
 * AI mode: 'mock' (default, prototype) serves fake balance/fixture data with no network
 * calls; 'real' talks to DeepSeek with the user's key. Flip with VITE_AI_MODE=real.
 */
export type AiMode = 'mock' | 'real'
export const AI_MODE: AiMode = import.meta.env.VITE_AI_MODE === 'real' ? 'real' : 'mock'
export const IS_MOCK_AI = AI_MODE === 'mock'
export const DEMO_API_KEY = 'sk-demo-local'

export const DEEPSEEK_KEY_URL = 'https://platform.deepseek.com/api_keys'
export const DEEPSEEK_TOPUP_URL = 'https://platform.deepseek.com/top_up'

export const STORAGE_KEYS = {
  apiKey: 'reflow.apiKey',
  sessionApiKey: 'reflow.apiKey.session',
  baseUrl: 'reflow.baseUrl',
  theme: 'reflow.theme',
  readerPrefs: 'reflow.readerPrefs',
  demoProgress: 'reflow.demoProgress',
} as const

export type ThemeName = 'paper' | 'sepia' | 'night'

export const THEMES: readonly ThemeName[] = ['paper', 'sepia', 'night']

export const THEME_META: Record<ThemeName, { label: string; themeColor: string }> = {
  paper: { label: 'Paper', themeColor: '#F7F8FA' },
  sepia: { label: 'Sepia', themeColor: '#F5EFE1' },
  night: { label: 'Night', themeColor: '#0F1216' },
}

/** Network timeouts — every DeepSeek call is bounded so a stalled request can never hang the UI. */
export const BALANCE_TIMEOUT_MS = 15_000
export const DICTIONARY_AI_TIMEOUT_MS = 30_000
export const CONVERSION_PAGE_TIMEOUT_MS = 90_000
export const SUMMARY_TIMEOUT_MS = 120_000
/** Fallback for chat calls that do not pass their own timeout. */
export const CHAT_DEFAULT_TIMEOUT_MS = 120_000
