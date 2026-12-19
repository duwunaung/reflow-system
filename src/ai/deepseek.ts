import { DEFAULT_BASE_URL } from '../config'

export type AiErrorCode =
  | 'invalid_key'
  | 'insufficient_balance'
  | 'rate_limited'
  | 'provider_down'
  | 'network'
  | 'timeout'
  | 'bad_response'

export class AiError extends Error {
  readonly code: AiErrorCode
  readonly status?: number

  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'AiError'
    this.code = code
    this.status = status
  }
}

export interface BalanceInfo {
  available: boolean
  currency?: string
  total?: string
  granted?: string
  toppedUp?: string
}

export function describeAiError(error: unknown): string {
  if (error instanceof AiError) return error.message
  return 'Something went wrong while contacting DeepSeek. Try again.'
}

export function isBalanceEmpty(balance: BalanceInfo | null | undefined): boolean {
  if (!balance) return false
  if (!balance.available) return true
  if (!balance.total) return false
  const value = Number(balance.total)
  return Number.isFinite(value) && value <= 0
}

/** `¥110.00` / `$4.50` / `12.00 EUR` — falls back to the raw string when unknown. */
export function formatBalance(balance: BalanceInfo | null | undefined): string {
  if (!balance || !balance.total) return ''
  const symbols: Record<string, string> = { USD: '$', CNY: '¥', EUR: '€' }
  const symbol = balance.currency ? symbols[balance.currency] : undefined
  const value = Number(balance.total)
  const amount = Number.isFinite(value)
    ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : balance.total
  if (symbol) return `${symbol}${amount}`
  return balance.currency ? `${amount} ${balance.currency}` : amount
}

/** Accepts DeepSeek's `/user/balance` response shape defensively. */
export function parseBalance(payload: unknown): BalanceInfo {
  const data = (payload ?? {}) as Record<string, unknown>
  const infos = Array.isArray(data.balance_infos)
    ? (data.balance_infos as Array<Record<string, unknown>>)
    : []
  const primary =
    infos.find((entry) => Number(entry.total_balance ?? 0) > 0) ?? infos[0]
  const available = data.is_available !== false
  if (!primary) return { available }

  return {
    available,
    currency: typeof primary.currency === 'string' ? primary.currency : undefined,
    total: primary.total_balance != null ? String(primary.total_balance) : undefined,
    granted: primary.granted_balance != null ? String(primary.granted_balance) : undefined,
    toppedUp: primary.topped_up_balance != null ? String(primary.topped_up_balance) : undefined,
  }
}

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`
}

/**
 * Validate a key and read its balance.
 * DeepSeek accepts browser (CORS) requests directly; the key is only ever sent here.
 */
export async function fetchBalance(
  apiKey: string,
  baseUrl: string = DEFAULT_BASE_URL,
  signal?: AbortSignal,
): Promise<BalanceInfo> {
  let response: Response
  try {
    response = await fetch(endpoint(baseUrl, '/user/balance'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new AiError('timeout', 'DeepSeek took too long to answer. Check your connection and try again.')
    }
    throw new AiError('network', "Couldn't reach DeepSeek. Check your connection and try again.")
  }

  if (response.status === 401) {
    throw new AiError('invalid_key', "That key isn't valid. Check it on platform.deepseek.com.", 401)
  }
  if (response.status === 402) {
    throw new AiError(
      'insufficient_balance',
      'This key has no remaining balance. Top up on platform.deepseek.com.',
      402,
    )
  }
  if (response.status === 429) {
    throw new AiError('rate_limited', 'DeepSeek is rate-limiting requests right now. Try again in a moment.', 429)
  }
  if (response.status >= 500) {
    throw new AiError('provider_down', 'DeepSeek is having trouble right now. Try again shortly.', response.status)
  }
  if (!response.ok) {
    throw new AiError(
      'bad_response',
      `DeepSeek returned an unexpected response (HTTP ${response.status}).`,
      response.status,
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new AiError('bad_response', 'DeepSeek returned an unreadable response. Try again.')
  }
  return parseBalance(payload)
}
