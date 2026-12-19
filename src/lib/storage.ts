import {
  DEFAULT_BASE_URL,
  STORAGE_KEYS,
  THEMES,
  type ThemeName,
} from '../config'

export interface StoredAuth {
  apiKey: string
  remember: boolean
}

function safeLocalGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

/** Read the saved key: localStorage when remembered, sessionStorage for session-only. */
export function loadStoredKey(): StoredAuth | null {
  const remembered = safeLocalGet(STORAGE_KEYS.apiKey)
  if (remembered) return { apiKey: remembered, remember: true }
  const session = safeSessionGet(STORAGE_KEYS.sessionApiKey)
  if (session) return { apiKey: session, remember: false }
  return null
}

export function saveKey(apiKey: string, remember: boolean): void {
  try {
    if (remember) {
      localStorage.setItem(STORAGE_KEYS.apiKey, apiKey)
      sessionStorage.removeItem(STORAGE_KEYS.sessionApiKey)
    } else {
      sessionStorage.setItem(STORAGE_KEYS.sessionApiKey, apiKey)
      localStorage.removeItem(STORAGE_KEYS.apiKey)
    }
  } catch {
    // Storage can be unavailable (private mode / quota). The key still works for this page view.
  }
}

export function clearKey(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.apiKey)
    sessionStorage.removeItem(STORAGE_KEYS.sessionApiKey)
  } catch {
    // ignore
  }
}

export function normalizeBaseUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, '')
  if (!value) return DEFAULT_BASE_URL
  if (!/^https?:\/\//i.test(value)) return `https://${value}`
  return value
}

export function getBaseUrl(): string {
  return normalizeBaseUrl(safeLocalGet(STORAGE_KEYS.baseUrl) ?? DEFAULT_BASE_URL)
}

export function saveBaseUrl(url: string): void {
  try {
    const normalized = normalizeBaseUrl(url)
    if (normalized === DEFAULT_BASE_URL) localStorage.removeItem(STORAGE_KEYS.baseUrl)
    else localStorage.setItem(STORAGE_KEYS.baseUrl, normalized)
  } catch {
    // ignore
  }
}

export function getStoredTheme(): ThemeName {
  const value = safeLocalGet(STORAGE_KEYS.theme)
  return THEMES.includes(value as ThemeName) ? (value as ThemeName) : 'paper'
}

export function saveTheme(theme: ThemeName): void {
  try {
    localStorage.setItem(STORAGE_KEYS.theme, theme)
  } catch {
    // ignore
  }
}

/** `sk-8f2c…d1e9` — enough to recognise a key without revealing it. */
export function maskKey(apiKey: string): string {
  if (apiKey.length <= 8) return '••••••'
  return `${apiKey.slice(0, 5)}…${apiKey.slice(-4)}`
}
