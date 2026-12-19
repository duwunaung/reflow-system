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

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1'])

function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase().replace(/^\[|\]$/g, ''))
}

function hasScheme(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
}

/** URL accepts spaces in hosts by percent-encoding them — reject anything that isn't a clean hostname. */
function hasBadHost(url: URL): boolean {
  return !url.hostname || /[%\s]/.test(url.hostname)
}

/** Local proxy addresses default to http; any remote host defaults to https. */
function withDefaultScheme(value: string): string {
  if (hasScheme(value)) return value
  const authority = value.split('/')[0]
  const host = authority.startsWith('[') ? authority.slice(0, authority.indexOf(']') + 1) : authority.split(':')[0]
  return `${isLocalHostname(host) ? 'http' : 'https'}://${value}`
}

/** Returns a user-facing problem when the endpoint is invalid or would send the key in cleartext. */
export function describeBaseUrlError(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null // empty resets to the default endpoint
  let url: URL
  try {
    url = new URL(withDefaultScheme(value))
  } catch {
    return 'Enter a valid URL, e.g. https://api.deepseek.com'
  }
  if (hasBadHost(url)) return 'Enter a valid URL, e.g. https://api.deepseek.com'
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'Only http:// and https:// endpoints are supported.'
  }
  if (url.protocol === 'http:' && !isLocalHostname(url.hostname)) {
    return 'Use https:// — your key is only sent over HTTPS (http:// is allowed for localhost only).'
  }
  return null
}

export function normalizeBaseUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, '')
  if (!value) return DEFAULT_BASE_URL
  try {
    const url = new URL(withDefaultScheme(value))
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_BASE_URL
    if (hasBadHost(url)) return DEFAULT_BASE_URL
    // Never send a key in cleartext to a remote host, even if an http:// value was stored earlier.
    if (url.protocol === 'http:' && !isLocalHostname(url.hostname)) url.protocol = 'https:'
    return url.toString().replace(/\/+$/, '')
  } catch {
    return DEFAULT_BASE_URL
  }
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
