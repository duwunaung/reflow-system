import { IS_MOCK_AI } from '../config'
import { fetchBalance as fetchRealBalance } from './deepseek'
import { mockFetchBalance } from './mock'

export {
  AiError,
  describeAiError,
  formatBalance,
  isBalanceEmpty,
  type AiErrorCode,
  type BalanceInfo,
} from './deepseek'

/**
 * Single AI boundary for the UI. When VITE_AI_MODE is not 'real' (the prototype default),
 * calls are served by local mock fixtures and never touch the network.
 */
export async function fetchBalance(apiKey: string, baseUrl?: string, signal?: AbortSignal) {
  if (IS_MOCK_AI) return mockFetchBalance(apiKey, signal)
  return fetchRealBalance(apiKey, baseUrl, signal)
}
