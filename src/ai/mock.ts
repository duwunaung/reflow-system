import { AiError, type BalanceInfo } from './deepseek'

const MOCK_LATENCY_MS = 350

function wait(ms: number, signal?: AbortSignal): Promise<void> {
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

/**
 * Mock AI backend (VITE_AI_MODE=mock, the default).
 * - any non-empty key → connected with a fake ¥20.00 balance
 * - `sk-invalid…`  → 401 invalid-key error (lets you preview the error state)
 * - `sk-zero`      → connected but empty balance (previews the top-up notice)
 */
export async function mockFetchBalance(apiKey: string, signal?: AbortSignal): Promise<BalanceInfo> {
  const key = apiKey.trim()
  try {
    await wait(MOCK_LATENCY_MS, signal)
  } catch {
    throw new AiError('timeout', 'DeepSeek took too long to answer. Check your connection and try again.')
  }

  if (!key || key.toLowerCase().startsWith('sk-invalid')) {
    throw new AiError('invalid_key', "That key isn't valid. Check it on platform.deepseek.com.", 401)
  }
  if (key.toLowerCase() === 'sk-zero') {
    return { available: false, currency: 'CNY', total: '0.00', granted: '0.00', toppedUp: '0.00' }
  }
  return { available: true, currency: 'CNY', total: '20.00', granted: '0.00', toppedUp: '20.00' }
}
