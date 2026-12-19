import { useState, type FormEvent } from 'react'
import { BALANCE_TIMEOUT_MS, DEMO_API_KEY, DEEPSEEK_KEY_URL, IS_MOCK_AI } from '../config'
import { describeAiError, fetchBalance } from '../ai/client'
import { getBaseUrl } from '../lib/storage'
import { LogoMark } from '../ui/Logo'
import { Switch } from '../ui/Switch'
import {
  ArrowUpRightIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  SparkIcon,
  WarnIcon,
} from '../ui/Icons'

export interface ConnectedAuth {
  apiKey: string
  remember: boolean
}

interface GateProps {
  initialError?: string | null
  onConnected: (auth: ConnectedAuth) => void
}

/**
 * Hard gate shown on first open: a valid DeepSeek key is required before the shelf.
 * "Test & continue" calls /user/balance — 401 blocks entry, 0 balance only warns later.
 *
 * In demo mode (VITE_AI_MODE=mock, the default) the check is served locally: any key
 * works and a "Use demo key" shortcut fills `sk-demo-local`; no request leaves the browser.
 */
export function Gate({ initialError = null, onConnected }: GateProps) {
  const [key, setKey] = useState('')
  const [remember, setRemember] = useState(true)
  const [showKey, setShowKey] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(initialError)

  const canSubmit = !checking && key.trim().length > 0

  function fillDemoKey() {
    setKey(DEMO_API_KEY)
    setError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const apiKey = key.trim()
    if (!apiKey || checking) return

    setChecking(true)
    setError(null)
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), BALANCE_TIMEOUT_MS)
    try {
      await fetchBalance(apiKey, getBaseUrl(), controller.signal)
      onConnected({ apiKey, remember })
    } catch (err) {
      setError(describeAiError(err))
      setChecking(false)
    } finally {
      window.clearTimeout(timer)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 py-10 text-ink">
      <div className="w-full max-w-[380px]">
        <div className="flex flex-col items-center text-center">
          <LogoMark size={64} className="rounded-[15px] shadow-[var(--shadow-md)]" />
          <h1 className="mt-4 text-[31px] font-bold leading-9 tracking-[-0.025em]">Reflow</h1>
          <p className="mt-1.5 text-[15px] leading-[22px] text-ink-muted">Your private bookshelf.</p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 rounded-[20px] border border-rule bg-surface p-5 shadow-[var(--shadow-md)]"
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <label htmlFor="api-key" className="text-[13px] font-semibold leading-5">
              Connect DeepSeek
            </label>
            {IS_MOCK_AI ? (
              <span className="badge badge--accent">
                <SparkIcon className="h-3 w-3" />
                Demo mode
              </span>
            ) : (
              <a
                href={DEEPSEEK_KEY_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-accent no-underline hover:underline"
              >
                Get a key
                <ArrowUpRightIcon className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          <div className={error ? 'field is-error' : 'field'}>
            <input
              id="api-key"
              name="api-key"
              type={showKey ? 'text' : 'password'}
              value={key}
              onChange={(event) => {
                setKey(event.target.value)
                if (error) setError(null)
              }}
              placeholder={IS_MOCK_AI ? DEMO_API_KEY : 'sk-…'}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={checking}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'key-error' : 'key-hint'}
            />
            <button
              type="button"
              className="iconbtn"
              onClick={() => setShowKey((value) => !value)}
              aria-label={showKey ? 'Hide key' : 'Show key'}
              aria-pressed={showKey}
              disabled={checking}
            >
              {showKey ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>

          {error && (
            <p id="key-error" role="alert" className="form-alert mt-2">
              <WarnIcon className="h-[18px] w-[18px]" />
              <span>{error}</span>
            </p>
          )}

          {IS_MOCK_AI && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[12px] leading-4 text-ink-muted">
                Any key works in demo mode.
              </span>
              <button
                type="button"
                onClick={fillDemoKey}
                disabled={checking}
                className="shrink-0 rounded-full border border-rule bg-surface px-2.5 py-1 text-[12px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-45"
              >
                Use demo key
              </button>
            </div>
          )}

          <div className="mb-3 mt-2.5">
            <Switch checked={remember} onChange={setRemember} disabled={checking}>
              Remember on this device
            </Switch>
          </div>

          <button type="submit" className="btn btn--primary btn--block" disabled={!canSubmit}>
            {checking ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Checking key…
              </>
            ) : (
              'Test & continue'
            )}
          </button>
          <p id="key-hint" className="mt-2.5 text-center text-[13px] leading-[18px] text-ink-muted">
            {IS_MOCK_AI
              ? 'Demo mode checks nothing — no network requests are made.'
              : 'We check your key and show your DeepSeek balance.'}
          </p>
        </form>

        <p className="mt-5 flex items-start gap-2 px-1.5 text-xs leading-[17px] text-ink-muted">
          <LockIcon className="mt-px h-4 w-4 shrink-0" />
          <span>
            {IS_MOCK_AI
              ? 'Demo mode: no network requests are made. A real DeepSeek key is only needed when real mode is enabled.'
              : 'Your key stays in this browser and is sent only to api.deepseek.com. Books you add stay on this device.'}
          </span>
        </p>
      </div>
    </div>
  )
}
