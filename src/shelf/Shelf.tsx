import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { DEEPSEEK_TOPUP_URL, IS_MOCK_AI, THEMES, THEME_META, type ThemeName } from '../config'
import { describeAiError, formatBalance, isBalanceEmpty, type BalanceInfo } from '../ai/client'
import { describeBaseUrlError, getBaseUrl, maskKey, saveBaseUrl } from '../lib/storage'
import type { BookRecord } from '../book/types'
import { deleteBookRecord, ensureDemoBook, listBooks, saveBook } from '../library/books'
import { clearBookProgress, loadBookProgress } from '../library/progress'
import { EpubImportError, parseEpub } from '../import/epub'
import type { PdfPreview } from '../convert/engine'
import { estimateConversion, formatUsdRange } from '../convert/estimate'
import { LogoMark } from '../ui/Logo'
import {
  CheckIcon,
  ChevronLeftIcon,
  PlusIcon,
  RefreshIcon,
  SettingsIcon,
  SparkIcon,
  WarnIcon,
  XIcon,
} from '../ui/Icons'

export type BalanceState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; info: BalanceInfo }
  | { status: 'error'; error: string }

interface Banner {
  kind: 'ok' | 'info' | 'error'
  text: string
}

interface PdfSheetState {
  file: File
  preview: PdfPreview
}

interface ConversionState {
  title: string
  done: number
  total: number
  controller: AbortController
}

function cleanPdfTitle(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled'
  )
}

const COVER_GRADIENTS = [
  'linear-gradient(155deg,#27476F 0%,#12253F 62%,#0B1628 100%)',
  'linear-gradient(155deg,#6B4E36 0%,#3E2B1B 65%,#241710 100%)',
  'linear-gradient(155deg,#3B6E5A 0%,#1F4234 65%,#10251D 100%)',
  'linear-gradient(155deg,#5D3A6B 0%,#3A2145 65%,#211229 100%)',
  'linear-gradient(155deg,#B17A3B 0%,#7C5223 60%,#553716 100%)',
]

function coverGradient(id: string): string {
  if (id === 'demo-art-of-war') return COVER_GRADIENTS[0]
  let hash = 0
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0
  return COVER_GRADIENTS[hash % COVER_GRADIENTS.length]
}

function sourceLabel(source: BookRecord['doc']['source']): string {
  if (source === 'demo') return 'demo book'
  if (source === 'epub') return 'EPUB'
  return 'PDF'
}

function BookCard({
  book,
  onOpen,
  onDelete,
}: {
  book: BookRecord
  onOpen: () => void
  onDelete: () => void
}) {
  const doc = book.doc
  const progress = loadBookProgress(book.id).full
  const chapters = doc.sections.length
  const percent = Math.min(100, Math.max(0, progress.percent))
  const started = percent > 0 || progress.sectionIndex > 0 || progress.page > 0
  const chapterLabel = started
    ? `Ch. ${Math.min(progress.sectionIndex + 1, chapters)} of ${chapters}`
    : `${chapters} chapter${chapters === 1 ? '' : 's'}`

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${doc.title}`}
        className="group flex w-full flex-col gap-1.5 text-left"
      >
        {book.coverDataUrl ? (
          <div className="relative aspect-[2/3] overflow-hidden rounded-[6px] shadow-[var(--shadow-cover)] transition-transform duration-200 group-hover:-translate-y-0.5">
            <img src={book.coverDataUrl} alt="" className="h-full w-full object-cover" />
            {doc.source === 'demo' && (
              <span className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#1F4A73] shadow-sm">
                <SparkIcon className="h-2.5 w-2.5" />
                Demo
              </span>
            )}
            <span className="absolute bottom-2 left-3 z-[2] inline-flex items-center gap-1 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm transition-colors group-hover:bg-black/50">
              Read →
            </span>
          </div>
        ) : (
          <div
            className="cover transition-transform duration-200 group-hover:-translate-y-0.5 group-active:translate-y-0"
            style={{ background: coverGradient(book.id) }}
          >
            {doc.source === 'demo' && (
              <span className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#1F4A73] shadow-sm">
                <SparkIcon className="h-2.5 w-2.5" />
                Demo
              </span>
            )}
            <span
              className="text-[15px] font-semibold leading-[18px] drop-shadow-sm"
              style={{ fontFamily: 'var(--font-reading)' }}
            >
              {doc.title}
            </span>
            <span className="mt-2 text-[9px] font-semibold uppercase tracking-[0.14em] opacity-80">
              {doc.author ?? 'Unknown author'}
            </span>
            <span className="absolute bottom-2 left-3 z-[2] inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm transition-colors group-hover:bg-white/30">
              Read →
            </span>
          </div>
        )}
        <div className="mt-1 min-w-0">
          <p className="truncate text-sm font-semibold leading-[18px]">{doc.title}</p>
          <p className="truncate text-xs leading-4 text-ink-muted">
            {doc.author ?? 'Unknown author'} · {sourceLabel(doc.source)}
          </p>
        </div>
        <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] font-medium leading-[14px] text-ink-muted">
          <span>{percent}%</span>
          <span>{chapterLabel}</span>
        </div>
      </button>

      <button
        type="button"
        onClick={onDelete}
        aria-label={`Remove ${doc.title}`}
        title="Remove book"
        className="absolute -left-1.5 -top-1.5 z-10 grid h-7 w-7 place-items-center rounded-full border border-rule bg-surface text-ink-muted shadow-[var(--shadow-sm)] transition-colors hover:border-error hover:text-error"
      >
        <XIcon className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

interface ConnectionCardProps {
  auth: { apiKey: string; remember: boolean }
  balance: BalanceState
  balanceText: string
  endpoint: string
  baseDraft: string
  endpointError: string | null
  onBaseDraftChange: (value: string) => void
  onSubmitEndpoint: (event: FormEvent<HTMLFormElement>) => void
  onRefreshBalance: () => void
  onDisconnect: () => void
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
}

/** Connection & appearance settings — shown on the dedicated Settings screen, not on the shelf. */
function ConnectionCard({
  auth,
  balance,
  balanceText,
  endpoint,
  baseDraft,
  endpointError,
  onBaseDraftChange,
  onSubmitEndpoint,
  onRefreshBalance,
  onDisconnect,
  theme,
  onThemeChange,
}: ConnectionCardProps) {
  return (
    <section
      aria-labelledby="connection-heading"
      className="rounded-[18px] border border-rule bg-surface p-4 shadow-[var(--shadow-sm)]"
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
            <code className="rounded bg-surface-2 px-1.5 py-0.5 text-[12px]">{maskKey(auth.apiKey)}</code>
            <span className="badge badge--neutral">{auth.remember ? 'Remembered' : 'Session only'}</span>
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
            {balance.status === 'ok' && <span className="tabular font-semibold">{balanceText || '—'}</span>}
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
          <summary className="cursor-pointer select-none font-medium text-accent">Change endpoint</summary>
          <form onSubmit={onSubmitEndpoint} noValidate className="mt-2 flex items-center gap-2">
            <div className={`field h-11 min-w-0 flex-1 ${endpointError ? 'is-error' : ''}`}>
              <input
                type="text"
                inputMode="url"
                value={baseDraft}
                onChange={(event) => onBaseDraftChange(event.target.value)}
                aria-label="DeepSeek base URL"
                aria-invalid={endpointError ? true : undefined}
                aria-describedby={endpointError ? 'endpoint-error' : 'endpoint-hint'}
                placeholder="https://api.deepseek.com"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <button type="submit" className="btn btn--ghost btn--sm">
              Save
            </button>
          </form>
          {endpointError ? (
            <p id="endpoint-error" role="alert" className="form-alert mt-2">
              <WarnIcon className="h-[18px] w-[18px]" />
              <span>{endpointError}</span>
            </p>
          ) : (
            <p id="endpoint-hint" className="mt-1.5 text-ink-muted">
              Only change this if you route DeepSeek through your own HTTPS CORS proxy. Used for every DeepSeek
              call (balance, conversion, briefs, word lookups). Leave empty to reset.
            </p>
          )}
        </details>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule pt-4">
        <span className="text-[13px] font-medium">Theme</span>
        <div className="seg" role="group" aria-label="Theme">
          {THEMES.map((name) => (
            <button key={name} type="button" aria-pressed={theme === name} onClick={() => onThemeChange(name)}>
              {THEME_META[name].label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-rule pt-4">
        <p className="text-[12px] leading-4 text-ink-muted">Disconnecting removes the key from this browser.</p>
        <button type="button" className="btn btn--destructive btn--sm" onClick={onDisconnect}>
          Disconnect
        </button>
      </div>
    </section>
  )
}

interface ShelfProps {
  auth: { apiKey: string; remember: boolean }
  balance: BalanceState
  onRefreshBalance: () => void
  onDisconnect: () => void
  onOpenBook: (book: BookRecord) => void
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
}

/**
 * Library shelf: books from IndexedDB (demo book, imported EPUBs, converted PDFs), add/import,
 * delete confirmation, balance + connection card.
 */
export function Shelf({
  auth,
  balance,
  onRefreshBalance,
  onDisconnect,
  onOpenBook,
  theme,
  onThemeChange,
}: ShelfProps) {
  const [banner, setBanner] = useState<Banner | null>(null)
  const [books, setBooks] = useState<BookRecord[]>([])
  const [loadingBooks, setLoadingBooks] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BookRecord | null>(null)
  const [pdfSheet, setPdfSheet] = useState<PdfSheetState | null>(null)
  const [conversion, setConversion] = useState<ConversionState | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [endpoint, setEndpoint] = useState(() => getBaseUrl())
  const [baseDraft, setBaseDraft] = useState(() => getBaseUrl())
  const [endpointError, setEndpointError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const balanceEmpty = balance.status === 'ok' && isBalanceEmpty(balance.info)
  const balanceText = balance.status === 'ok' ? formatBalance(balance.info) : ''

  const refreshBooks = useCallback(async () => {
    const list = await listBooks()
    setBooks(list)
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        await ensureDemoBook()
        const list = await listBooks()
        if (alive) setBooks(list)
      } catch {
        if (alive) {
          setBanner({ kind: 'error', text: 'Could not open the local library in this browser.' })
        }
      } finally {
        if (alive) setLoadingBooks(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  async function importEpubFile(file: File) {
    setBanner(null)
    setBusy(`Reading ${file.name}…`)
    try {
      const { doc, coverDataUrl } = await parseEpub(file.name, await file.arrayBuffer())
      const record: BookRecord = {
        id: doc.id,
        doc,
        coverDataUrl,
        addedAt: Date.now(),
        originalName: file.name,
        originalMime: 'application/epub+zip',
      }
      await saveBook(record)
      await refreshBooks()
      setBanner({
        kind: 'ok',
        text: `Added “${doc.title}” — ${doc.sections.length} chapter${doc.sections.length === 1 ? '' : 's'}`,
      })
    } catch (error) {
      setBanner({
        kind: 'error',
        text: error instanceof EpubImportError ? error.message : 'Could not import this EPUB.',
      })
    } finally {
      setBusy(null)
    }
  }

  async function preparePdfFile(file: File) {
    setBanner(null)
    setBusy(`Reading ${file.name}…`)
    try {
      // pdf.js + the conversion engine are lazy-loaded on first PDF upload.
      const { inspectPdfFile } = await import('../convert/engine')
      const preview = await inspectPdfFile(file)
      setPdfSheet({ file, preview })
    } catch {
      setBanner({
        kind: 'error',
        text: "Couldn't read this PDF — it may be damaged or password-protected.",
      })
    } finally {
      setBusy(null)
    }
  }

  async function startConversion() {
    const sheet = pdfSheet
    if (!sheet || conversion) return
    setPdfSheet(null)
    setBanner(null)
    const title = sheet.preview.title?.trim() || cleanPdfTitle(sheet.file.name)
    const controller = new AbortController()
    setConversion({ title, done: 0, total: sheet.preview.pageCount, controller })
    try {
      const { convertPdfFile } = await import('../convert/engine')
      const { doc, coverDataUrl } = await convertPdfFile(sheet.file, {
        apiKey: auth.apiKey,
        baseUrl: getBaseUrl(),
        signal: controller.signal,
        onProgress: ({ done, total }) =>
          setConversion((previous) => (previous ? { ...previous, done, total } : previous)),
      })
      const record: BookRecord = {
        id: doc.id,
        doc,
        coverDataUrl,
        addedAt: Date.now(),
        originalName: sheet.file.name,
        originalMime: 'application/pdf',
      }
      await saveBook(record)
      await refreshBooks()
      setBanner({
        kind: 'ok',
        text: `Converted “${doc.title}” — ${doc.sections.length} chapter${doc.sections.length === 1 ? '' : 's'}`,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setBanner({ kind: 'info', text: 'Conversion cancelled — no book was added.' })
      } else {
        setBanner({ kind: 'error', text: `Conversion failed: ${describeAiError(error)}` })
      }
    } finally {
      setConversion(null)
    }
  }

  async function handleFilePicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const lower = file.name.toLowerCase()
    if (lower.endsWith('.epub')) {
      await importEpubFile(file)
    } else if (lower.endsWith('.pdf')) {
      await preparePdfFile(file)
    } else {
      setBanner({ kind: 'error', text: 'Unsupported file — choose a PDF or an EPUB.' })
    }
  }

  async function confirmDelete() {
    const target = deleteTarget
    if (!target) return
    setDeleteTarget(null)
    try {
      await deleteBookRecord(target.id)
      clearBookProgress(target.id)
      await refreshBooks()
      setBanner({ kind: 'ok', text: `Removed “${target.doc.title}”` })
    } catch {
      setBanner({ kind: 'error', text: 'Could not remove this book.' })
    }
  }

  function handleBaseDraftChange(value: string) {
    setBaseDraft(value)
    if (endpointError) setEndpointError(null)
  }

  function handleSaveEndpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = describeBaseUrlError(baseDraft)
    if (problem) {
      setEndpointError(problem)
      return
    }
    setEndpointError(null)
    saveBaseUrl(baseDraft)
    const next = getBaseUrl()
    setEndpoint(next)
    setBaseDraft(next)
    onRefreshBalance()
  }

  if (settingsOpen) {
    return (
      <div className="flex min-h-dvh flex-col bg-bg text-ink">
        <header className="sticky top-0 z-10 border-b border-rule bg-bg/90 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-[720px] items-center gap-1 px-3 py-2">
            <button
              type="button"
              className="iconbtn"
              aria-label="Back to library"
              onClick={() => setSettingsOpen(false)}
            >
              <ChevronLeftIcon />
            </button>
            <h1 className="text-[17px] font-bold tracking-[-0.01em]">Settings</h1>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[560px] flex-1 px-5 pb-10 pt-5">
          {balanceEmpty && (
            <div className="notice mb-4" role="status">
              <WarnIcon className="mt-px h-[18px] w-[18px] shrink-0 text-warning" />
              <div>
                <strong className="block text-[13px] font-semibold">Your DeepSeek balance is empty.</strong>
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
            <div className="notice notice--error mb-4" role="alert">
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
          <ConnectionCard
            auth={auth}
            balance={balance}
            balanceText={balanceText}
            endpoint={endpoint}
            baseDraft={baseDraft}
            endpointError={endpointError}
            onBaseDraftChange={handleBaseDraftChange}
            onSubmitEndpoint={handleSaveEndpoint}
            onRefreshBalance={onRefreshBalance}
            onDisconnect={onDisconnect}
            theme={theme}
            onThemeChange={onThemeChange}
          />
          <p className="mt-5 px-1 text-center text-[11px] leading-4 text-ink-muted">
            {IS_MOCK_AI
              ? 'Demo mode — no network requests leave this browser.'
              : 'Your key is stored only in this browser and is sent only to the endpoint shown above.'}
          </p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <header className="sticky top-0 z-10 border-b border-rule bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[720px] items-center gap-2.5 px-5 py-3">
          <LogoMark size={30} className="rounded-[7px]" />
          <span className="text-[17px] font-bold tracking-[-0.01em]">Reflow</span>
          <span className="ml-auto flex items-center gap-1">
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
            <button
              type="button"
              className="iconbtn iconbtn--sm"
              aria-label="Settings"
              title="Settings"
              onClick={() => setSettingsOpen(true)}
            >
              <SettingsIcon className="h-5 w-5" />
            </button>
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

        {banner && (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`mb-5 flex items-start gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[13px] leading-[19px] ${
              banner.kind === 'error'
                ? 'border-error/30 bg-error/10 text-error'
                : 'border-rule bg-surface-2 text-ink'
            }`}
          >
            <span className="min-w-0 flex-1">{banner.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              className="-mr-1 -mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full hover:bg-surface"
              onClick={() => setBanner(null)}
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        )}

        <section aria-labelledby="shelf-heading">
          <div className="flex items-end justify-between gap-3">
            <h1 id="shelf-heading" className="text-[25px] font-bold leading-[30px] tracking-[-0.02em]">
              Library
            </h1>
            <span className="badge badge--neutral">
              {books.length} {books.length === 1 ? 'book' : 'books'}
            </span>
          </div>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-muted">
            Your books live in this browser only.
          </p>

          {busy && (
            <div role="status" className="mt-4 flex items-center gap-2.5 rounded-[var(--radius-md)] border border-rule bg-surface px-3.5 py-3 text-[13px] font-medium shadow-[var(--shadow-sm)]">
              <span className="spinner h-4 w-4 text-accent" aria-hidden="true" />
              <span className="truncate">{busy}</span>
            </div>
          )}

          {conversion && (
            <div
              role="status"
              aria-live="polite"
              className="mt-4 rounded-[16px] border border-rule bg-surface p-3.5 shadow-[var(--shadow-sm)]"
            >
              <div className="flex items-center gap-2.5 text-[13px] font-semibold">
                <span className="spinner h-4 w-4 text-accent" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">Converting “{conversion.title}”</span>
                <span className="tabular text-[12px] font-medium text-ink-muted">
                  {conversion.done} / {conversion.total}
                </span>
              </div>
              <div className="mt-2.5 h-[3px] overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-300"
                  style={{
                    width: `${Math.round((conversion.done / Math.max(1, conversion.total)) * 100)}%`,
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="truncate">
                  {IS_MOCK_AI
                    ? 'Demo sample conversion (no API calls)'
                    : 'DeepSeek Vision · pages go to api.deepseek.com'}
                </span>
                <button
                  type="button"
                  className="shrink-0 font-semibold text-accent"
                  onClick={() => conversion.controller.abort()}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-2 gap-[18px] sm:grid-cols-3">
            {books.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onOpen={() => onOpenBook(book)}
                onDelete={() => setDeleteTarget(book)}
              />
            ))}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!!busy}
              className="group flex aspect-[2/3] flex-col items-center justify-center gap-2 self-start rounded-[8px] border-2 border-dashed border-rule bg-surface text-ink-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            >
              <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-ink transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                <PlusIcon className="h-5 w-5" />
              </span>
              <span className="text-[13px] font-semibold">Add a book</span>
              <span className="px-3 text-center text-[11px] leading-4">PDF or EPUB</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf,.epub,application/epub+zip"
              className="hidden"
              onChange={handleFilePicked}
              aria-label="Choose a PDF or EPUB file"
            />
          </div>

          {!loadingBooks && books.length === 0 && !busy && (
            <p className="mt-4 text-center text-[13px] text-ink-muted">
              Your shelf is empty — add an EPUB (processed on-device) or the demo book.
            </p>
          )}
        </section>

        <p className="mt-8 text-center text-[11px] leading-4 text-ink-muted">
          {IS_MOCK_AI
            ? 'Reflow prototype · Demo mode — no requests leave this browser'
            : 'Reflow prototype · books never leave this device; the key talks only to api.deepseek.com'}
        </p>
      </main>

      {pdfSheet &&
        (() => {
          const estimate = estimateConversion(pdfSheet.preview.pageCount)
          const chaptersLabel =
            pdfSheet.preview.outlineChapters >= 2
              ? `${pdfSheet.preview.outlineChapters} from the PDF outline`
              : 'Auto-detected (or parts of ~10 pages)'
          return (
            <div
              className="fixed inset-0 z-40 flex items-end justify-center sm:items-center"
              role="dialog"
              aria-modal="true"
              aria-label="Convert PDF"
            >
              <button
                type="button"
                aria-label="Cancel"
                className="absolute inset-0 bg-[var(--scrim)]"
                onClick={() => setPdfSheet(null)}
              />
              <div className="relative z-10 w-full max-w-[440px] rounded-t-[24px] border-t border-rule bg-surface px-5 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-5 shadow-[var(--shadow-sheet)] sm:m-4 sm:rounded-[20px]">
                <h2 className="text-[17px] font-bold tracking-[-0.01em]">Convert PDF</h2>
                <p className="mt-1 truncate text-[13px] text-ink-muted">{pdfSheet.file.name}</p>
                <dl className="mt-3 space-y-2 text-[13px] leading-[18px]">
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-ink-muted">Pages</dt>
                    <dd className="tabular font-semibold">{pdfSheet.preview.pageCount}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="shrink-0 text-ink-muted">Chapters</dt>
                    <dd className="text-right font-semibold">{chaptersLabel}</dd>
                  </div>
                  {!IS_MOCK_AI && (
                    <div className="flex justify-between gap-3">
                      <dt className="shrink-0 text-ink-muted">Estimate</dt>
                      <dd className="text-right font-semibold tabular">
                        {formatUsdRange(estimate.costLowUsd, estimate.costHighUsd)}
                        <span className="block text-[11px] font-normal text-ink-muted">
                          ~{estimate.minutesLow}–{estimate.minutesHigh} min · ~
                          {Math.round((estimate.inputTokens + estimate.outputTokens) / 1000)}k tokens
                        </span>
                      </dd>
                    </div>
                  )}
                </dl>
                <p className="mt-3 rounded-[12px] bg-surface-2 px-3 py-2 text-[12px] leading-[17px] text-ink-muted">
                  {IS_MOCK_AI
                    ? 'Demo mode produces a sample 2-chapter book locally without calling DeepSeek. Switch to real mode (VITE_AI_MODE=real) with your key for real Vision conversion.'
                    : 'Each page is rendered to an image and sent to DeepSeek (deepseek-flash, thinking off) to be transcribed into clean reflowable text. Text-dense pages are split into two crops for fidelity.'}
                </p>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    className="btn btn--ghost flex-1"
                    onClick={() => setPdfSheet(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary flex-1"
                    onClick={() => void startConversion()}
                  >
                    {IS_MOCK_AI ? 'Convert demo sample' : 'Convert with DeepSeek'}
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Remove book"
        >
          <button
            type="button"
            aria-label="Cancel"
            className="absolute inset-0 bg-[var(--scrim)]"
            onClick={() => setDeleteTarget(null)}
          />
          <div className="relative z-10 w-full max-w-[420px] rounded-t-[24px] border-t border-rule bg-surface px-5 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-5 shadow-[var(--shadow-sheet)] sm:m-4 sm:rounded-[20px]">
            <h2 className="text-[17px] font-bold tracking-[-0.01em]">Remove this book?</h2>
            <p className="mt-1.5 text-[13px] leading-[19px] text-ink-muted">
              “{deleteTarget.doc.title}” and its chapter briefs will be deleted from this browser.
              Cached AI word lookups stay.
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" className="btn btn--ghost flex-1" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--destructive flex-1"
                onClick={() => void confirmDelete()}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
