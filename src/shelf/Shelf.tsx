import { useState, type FormEvent } from 'react'
import { DEEPSEEK_TOPUP_URL, IS_MOCK_AI, THEMES, THEME_META, type ThemeName } from '../config'
import { formatBalance, isBalanceEmpty, type BalanceInfo } from '../ai/client'
import { getBaseUrl, maskKey, saveBaseUrl } from '../lib/storage'
import { DEMO_BOOK } from '../demo/book'
import { loadDemoProgress } from '../demo/progress'
import { LogoMark } from '../ui/Logo'
import { CheckIcon, PlusIcon, RefreshIcon, SparkIcon, WarnIcon } from '../ui/Icons'

export type BalanceState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; info: BalanceInfo }
  | { status: 'error'; error: string }

interface ShelfProps {
  auth: { apiKey: string; remember: boolean }
  balance: BalanceState
  onRefreshBalance: () => void
  onDisconnect: () => void
  onOpenDemoBook: () => void
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
}

/**
 * Shelf: connection state (key, balance, endpoint, theme), the bundled demo book
 * (opens the paginated demo reader) and the "Add a book" placeholder for the
 * conversion milestone.
 */
export function Shelf({
  auth,
  balance,
  onRefreshBalance,
  onDisconnect,
  onOpenDemoBook,
  theme,
  onThemeChange,
}: ShelfProps) {
  const [hint, setHint] = useState<string | null>(null)
  const [endpoint, setEndpoint] = useState(() => getBaseUrl())
  const [baseDraft, setBaseDraft] = useState(() => getBaseUrl())
  const [progress] = useState(() => loadDemoProgress())
  const chapterCount = DEMO_BOOK.sections.length
  const progressSection = Math.min(Math.max(progress.sectionIndex, 0), chapterCount - 1)
  const progressPercent = Math.min(100, Math.max(0, progress.percent))

  const balanceEmpty = balance.status === 'ok' && isBalanceEmpty(balance.info)
  const balanceText = balance.status === 'ok' ? formatBalance(balance.info) : ''

  function handleSaveEndpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saveBaseUrl(baseDraft)
    const next = getBaseUrl()
    setEndpoint(next)
    setBaseDraft(next)
    onRefreshBalance()
  }

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <header className="sticky top-0 z-10 border-b border-rule bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[720px] items-center gap-2.5 px-5 py-3">
          <LogoMark size={30} className="rounded-[7px]" />
          <span className="text-[17px] font-bold tracking-[-0.01em]">Reflow</span>
          <span className="ml-auto">
            {balance.status === 'loading' && (
              <span className="badge badge--neutral">
                <span className="spinner h-3 w-3 border-[1.5px]" aria-hidden="true" />
                Checking balance…
              </span>
            )}
            {balance.status === 'ok' && (
              <span className="badge badge--ok tabular">
                <CheckIcon className="h-3 w-3" />
                {balanceText || 'Connected'}
                {IS_MOCK_AI && <span className="font-medium opacity-75">· demo</span>}
              </span>
            )}
            {balance.status === 'error' && (
              <span className="badge badge--warn">
                <WarnIcon className="h-3 w-3" />
                Balance unavailable
              </span>
            )}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[720px] flex-1 px-5 pb-10 pt-6">
        {balanceEmpty && (
          <div className="notice mb-5" role="status">
            <WarnIcon className="mt-px h-[18px] w-[18px] shrink-0 text-warning" />
            <div>
              <strong className="block text-[13px] font-semibold">
                Your DeepSeek balance is empty.
              </strong>
              Top up on platform.deepseek.com before converting or summarising.{' '}
              <a
                href={DEEPSEEK_TOPUP_URL}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-accent hover:underline"
              >
                Top up
              </a>
            </div>
          </div>
        )}

        {balance.status === 'error' && (
          <div className="notice notice--error mb-5" role="alert">
            <WarnIcon className="mt-px h-[18px] w-[18px] shrink-0 text-error" />
            <div className="min-w-0 flex-1">
              <strong className="block text-[13px] font-semibold">Couldn't refresh your balance</strong>
              <span className="break-words">{balance.error}</span>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn btn--ghost btn--sm" onClick={onRefreshBalance}>
                  <RefreshIcon className="h-4 w-4" />
                  Retry
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={onDisconnect}>
                  Change key
                </button>
              </div>
            </div>
          </div>
        )}

        <section aria-labelledby="shelf-heading">
          <div className="flex items-end justify-between gap-3">
            <h1 id="shelf-heading" className="text-[25px] font-bold leading-[30px] tracking-[-0.02em]">
              Library
            </h1>
            <span className="badge badge--neutral">Prototype · demo book</span>
          </div>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            Your books live in this browser only.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-[18px] sm:grid-cols-3">
            <button
              type="button"
              onClick={onOpenDemoBook}
              aria-label={`Open ${DEMO_BOOK.title} — demo reader`}
              className="group flex flex-col gap-1.5 text-left"
            >
              <div
                className="cover transition-transform duration-200 group-hover:-translate-y-0.5 group-active:translate-y-0"
                style={{ background: 'linear-gradient(155deg,#27476F 0%,#12253F 62%,#0B1628 100%)' }}
              >
                <span className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#1F4A73] shadow-sm">
                  <SparkIcon className="h-2.5 w-2.5" />
                  Demo
                </span>
                <span
                  className="text-[15px] font-semibold leading-[18px] drop-shadow-sm"
                  style={{ fontFamily: 'var(--font-reading)' }}
                >
                  The Art of War
                </span>
                <span className="mt-2 text-[9px] font-semibold uppercase tracking-[0.14em] opacity-80">
                  Sun Tzu
                </span>
                <span className="absolute bottom-2 left-3 z-[2] inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm transition-colors group-hover:bg-white/30">
                  Read →
                </span>
              </div>
              <div className="mt-1">
                <p className="truncate text-sm font-semibold leading-[18px]">{DEMO_BOOK.title}</p>
                <p className="text-xs leading-4 text-ink-muted">{DEMO_BOOK.author} · demo book</p>
              </div>
              <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-medium leading-[14px] text-ink-muted">
                <span>{progressPercent}%</span>
                <span>
                  Ch. {progressSection + 1} of {chapterCount}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setHint('Adding PDFs and EPUBs arrives with the conversion milestone (Evening 2–3).')
              }
              className="group flex aspect-[2/3] flex-col items-center justify-center gap-2 rounded-[8px] border-2 border-dashed border-rule bg-surface text-ink-muted transition-colors hover:border-accent hover:text-accent"
            >
              <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-ink transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                <PlusIcon className="h-5 w-5" />
              </span>
              <span className="text-[13px] font-semibold">Add a book</span>
              <span className="px-3 text-center text-[11px] leading-4">PDF or EPUB</span>
            </button>
          </div>

          {hint && (
            <p
              role="status"
              className="mt-3 rounded-[var(--radius-md)] bg-surface-2 px-3 py-2 text-[12px] leading-[17px] text-ink-muted"
            >
              {hint}
            </p>
          )}
        </section>

        <section
          aria-labelledby="connection-heading"
          className="mt-8 rounded-[18px] border border-rule bg-surface p-4 shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="connection-heading" className="text-[15px] font-semibold">
              Connection
            </h2>
            {IS_MOCK_AI ? (
              <span className="badge badge--accent">
                <SparkIcon className="h-3 w-3" />
                Demo mode
              </span>
            ) : (
              <span className="badge badge--ok">
                <CheckIcon className="h-3 w-3" />
                Key valid
              </span>
            )}
          </div>

          <dl className="mt-3 space-y-3 text-[13px] leading-[18px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-muted">DeepSeek key</dt>
              <dd className="flex min-w-0 items-center gap-2">
                <code className="rounded bg-surface-2 px-1.5 py-0.5 text-[12px]">
                  {maskKey(auth.apiKey)}
                </code>
                <span className="badge badge--neutral">
                  {auth.remember ? 'Remembered' : 'Session only'}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-muted">Balance</dt>
              <dd className="flex items-center gap-2">
                {balance.status === 'loading' && (
                  <span className="inline-flex items-center gap-1.5 text-ink-muted">
                    <span className="spinner h-3 w-3 border-[1.5px]" aria-hidden="true" />
                    Checking…
                  </span>
                )}
                {balance.status === 'ok' && (
                  <span className="tabular font-semibold">{balanceText || '—'}</span>
                )}
                {balance.status === 'error' && <span className="text-error">Unavailable</span>}
                <button
                  type="button"
                  className="iconbtn iconbtn--sm"
                  onClick={onRefreshBalance}
                  aria-label="Refresh balance"
                  title="Refresh balance"
                  disabled={balance.status === 'loading'}
                >
                  <RefreshIcon className="h-4 w-4" />
                </button>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-muted">Endpoint</dt>
              <dd className="max-w-[62%] truncate text-[12px] text-ink-muted">
                {IS_MOCK_AI ? 'Demo fixtures · no network' : <span className="font-mono text-[11px]">{endpoint}</span>}
              </dd>
            </div>
          </dl>

          {!IS_MOCK_AI && (
            <details className="mt-2 text-[12px] leading-[17px]">
              <summary className="cursor-pointer select-none font-medium text-accent">
                Change endpoint
              </summary>
              <form onSubmit={handleSaveEndpoint} className="mt-2 flex items-center gap-2">
                <div className="field h-11 min-w-0 flex-1">
                  <input
                    type="url"
                    inputMode="url"
                    value={baseDraft}
                    onChange={(event) => setBaseDraft(event.target.value)}
                    aria-label="DeepSeek base URL"
                    placeholder="https://api.deepseek.com"
                    spellCheck={false}
                  />
                </div>
                <button type="submit" className="btn btn--ghost btn--sm">
                  Save
                </button>
              </form>
              <p className="mt-1.5 text-ink-muted">
                Only change this if you route DeepSeek through your own CORS proxy.
              </p>
            </details>
          )}

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule pt-4">
            <span className="text-[13px] font-medium">Theme</span>
            <div className="seg" role="group" aria-label="Theme">
              {THEMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={theme === name}
                  onClick={() => onThemeChange(name)}
                >
                  {THEME_META[name].label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule pt-4">
            <p className="text-[12px] leading-4 text-ink-muted">
              Disconnecting removes the key from this browser.
            </p>
            <button type="button" className="btn btn--destructive btn--sm" onClick={onDisconnect}>
              Disconnect
            </button>
          </div>
        </section>

        <p className="mt-6 text-center text-[11px] leading-4 text-ink-muted">
          {IS_MOCK_AI
            ? 'Reflow prototype · Demo mode — no requests leave this browser'
            : 'Reflow prototype · Evening 1 · books never leave this device; the key talks only to api.deepseek.com'}
        </p>
      </main>
    </div>
  )
}
