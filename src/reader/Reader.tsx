import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { THEMES, THEME_META, type ThemeName } from '../config'
import type { BookDoc } from '../book/types'
import { describeAiError } from '../ai/deepseek'
import { loadBookProgress, saveBookProgress } from '../library/progress'
import { COLUMN_GAP, measureSectionPages } from './paginator'
import {
  FONT_LABELS,
  FONT_STACKS,
  PREF_LIMITS,
  TURN_LABELS,
  loadReaderPrefs,
  saveReaderPrefs,
  type ReaderPrefs,
  type TurnStyle,
} from './prefs'
import { getCachedTranslation } from '../translate/cache'
import { translateText, translationCacheKey } from '../translate/engine'
import { getBriefs, saveBriefs } from '../library/briefs'
import { buildBriefDoc } from '../summary/briefDoc'
import { estimateSummaries, summarizeSection } from '../summary/engine'
import type { ChapterBrief } from '../summary/types'
import { formatUsdRange } from '../convert/estimate'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, ListIcon, SparkIcon, XIcon } from '../ui/Icons'

interface ReaderProps {
  book: BookDoc
  apiKey: string
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
  onClose: () => void
}

type Target = { sectionIndex: number; page: number }
type TurnDir = 'next' | 'prev'
/** `auto` turns (tap / swipe / keys) animate in immediately; drag turns follow the finger. */
type Turn = { dir: TurnDir; target: Target; auto: boolean }
type SheetName = null | 'toc' | 'typography' | 'summarise'

type TrStatus = 'loading' | 'shown' | 'error'
interface TrBlockState {
  status: TrStatus
  text?: string
  cached?: boolean
  error?: string
  demo?: boolean
}

/** Geometry (relative to the reader root) of the overlay that covers the tapped paragraph. */
interface TrOverlayState {
  blockId: string
  top: number
  left: number
  width: number
  minHeight: number
  maxHeight: number
}

const TR_ERROR_TEXT = "Couldn't translate — tap to retry"

const THEME_SWATCH: Record<ThemeName, { bg: string; ink: string }> = {
  paper: { bg: '#F7F8FA', ink: '#14181D' },
  sepia: { bg: '#F5EFE1', ink: '#2E2619' },
  night: { bg: '#0F1216', ink: '#E6EAF0' },
}

const FLIP_EASE = 'cubic-bezier(.22,.61,.36,1)'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Transform of the turning leaf for a given progress (0 = start, 1 = completed turn). */
function leafTransform(style: TurnStyle, dir: TurnDir, progress: number): string {
  const p = clamp(progress, 0, 1)
  if (style === 'flip') {
    return dir === 'next' ? `rotateY(${-180 * p}deg)` : `rotateY(${-180 * (1 - p)}deg)`
  }
  return dir === 'next' ? `translate3d(${-100 * p}%,0,0)` : `translate3d(${-100 * (1 - p)}%,0,0)`
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/* ------------------------------------------------------------------ */
/*  Page rendering                                                     */
/* ------------------------------------------------------------------ */

interface SectionPageViewProps {
  book: BookDoc
  target: Target
  W: number
  H: number
  prefs: ReaderPrefs
  briefView: boolean
}

function SectionPageView({ book, target, W, H, prefs, briefView }: SectionPageViewProps) {
  const section = book.sections[target.sectionIndex]
  if (!section) return null
  const gap = COLUMN_GAP
  return (
    <div className="absolute inset-0 overflow-hidden">
      <div
        className={briefView ? 'reader-columns reader-columns--brief' : 'reader-columns'}
        lang={book.language ?? 'en'}
        style={{
          width: W,
          height: H,
          columnWidth: W,
          columnGap: gap,
          fontFamily: FONT_STACKS[prefs.font],
          fontSize: prefs.fontSize,
          lineHeight: prefs.lineHeight,
          transform: `translate3d(${-(target.page * (W + gap))}px,0,0)`,
        }}
      >
        <header className="chapter-opener">
          <div className="chapter-eyebrow">Chapter {target.sectionIndex + 1}</div>
          <h2 className="chapter-title">{section.title}</h2>
          <span className="chapter-rule" aria-hidden="true" />
        </header>
        {section.blocks.map((block) =>
          block.type === 'heading' ? (
            <h3 key={block.id} className="r-h" data-block-id={block.id}>
              {block.text}
            </h3>
          ) : block.type === 'quote' ? (
            <blockquote key={block.id} className="r-quote" data-block-id={block.id}>
              {block.text}
            </blockquote>
          ) : block.type === 'listItem' ? (
            <p key={block.id} className="r-li" data-block-id={block.id}>
              • {block.text}
            </p>
          ) : (
            <p key={block.id} data-block-id={block.id}>
              {block.text}
            </p>
          ),
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Sheets                                                             */
/* ------------------------------------------------------------------ */

interface SliderRowProps {
  label: string
  display: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}

function SliderRow({ label, display, value, min, max, step, onChange }: SliderRowProps) {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <label className="block">
      <span className="mb-0.5 flex items-center justify-between text-[13px] font-semibold">
        <span>{label}</span>
        <output className="tabular font-medium text-ink-muted">{display}</output>
      </span>
      <input
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ '--fill': `${fill}%` } as CSSProperties}
      />
    </label>
  )
}

interface TypographyPanelProps {
  prefs: ReaderPrefs
  onChange: (patch: Partial<ReaderPrefs>) => void
  theme: ThemeName
  onThemeChange: (theme: ThemeName) => void
  onClose: () => void
}

function TypographyPanel({ prefs, onChange, theme, onThemeChange, onClose }: TypographyPanelProps) {
  return (
    <div>
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">Reading</h2>
        <button type="button" className="iconbtn iconbtn--sm" aria-label="Close" onClick={onClose}>
          <XIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="border-t border-rule py-3">
        <div className="mb-2.5 text-[13px] font-semibold">Theme</div>
        <div className="flex gap-2.5" role="group" aria-label="Theme">
          {THEMES.map((name) => {
            const swatch = THEME_SWATCH[name]
            const active = theme === name
            return (
              <button
                key={name}
                type="button"
                aria-pressed={active}
                onClick={() => onThemeChange(name)}
                className={`flex flex-1 flex-col items-center gap-1.5 rounded-[10px] border-[1.5px] px-2 pb-1.5 pt-2 text-[11px] font-semibold transition-colors ${
                  active ? 'border-accent text-accent' : 'border-rule text-ink-muted'
                }`}
              >
                <span
                  className="flex h-[30px] w-full items-center justify-center rounded-md border border-black/10 text-[12px]"
                  style={{ background: swatch.bg, color: swatch.ink, fontFamily: 'var(--font-reading)' }}
                >
                  Aa
                </span>
                {THEME_META[name].label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="border-t border-rule py-3">
        <div className="mb-2.5 text-[13px] font-semibold">Typeface</div>
        <div className="seg seg--fill seg--accent" role="group" aria-label="Typeface">
          {(['literata', 'source', 'inter'] as const).map((font) => (
            <button
              key={font}
              type="button"
              aria-pressed={prefs.font === font}
              onClick={() => onChange({ font })}
              style={{ fontFamily: FONT_STACKS[font] }}
            >
              {FONT_LABELS[font]}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 border-t border-rule py-3">
        <SliderRow
          label="Text size"
          display={`${prefs.fontSize} px`}
          value={prefs.fontSize}
          min={PREF_LIMITS.fontSize.min}
          max={PREF_LIMITS.fontSize.max}
          step={1}
          onChange={(fontSize) => onChange({ fontSize })}
        />
        <SliderRow
          label="Line height"
          display={prefs.lineHeight.toFixed(2)}
          value={prefs.lineHeight}
          min={PREF_LIMITS.lineHeight.min}
          max={PREF_LIMITS.lineHeight.max}
          step={0.05}
          onChange={(lineHeight) => onChange({ lineHeight })}
        />
        <SliderRow
          label="Margins"
          display={`${prefs.marginPx} px`}
          value={prefs.marginPx}
          min={PREF_LIMITS.marginPx.min}
          max={PREF_LIMITS.marginPx.max}
          step={4}
          onChange={(marginPx) => onChange({ marginPx })}
        />
      </div>

      <div className="border-t border-rule py-3">
        <div className="mb-2.5 text-[13px] font-semibold">Page turn</div>
        <div className="seg seg--fill seg--accent" role="group" aria-label="Page turn style">
          {(['flip', 'slide', 'instant'] as const).map((style) => (
            <button
              key={style}
              type="button"
              aria-pressed={prefs.turnStyle === style}
              onClick={() => onChange({ turnStyle: style })}
            >
              {TURN_LABELS[style]}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

interface TocPanelProps {
  book: BookDoc
  sectionIndex: number
  pageCounts: number[]
  onJump: (sectionIndex: number) => void
  onClose: () => void
}

function TocPanel({ book, sectionIndex, pageCounts, onJump, onClose }: TocPanelProps) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[17px] font-bold tracking-[-0.01em]">Contents</h2>
        <button type="button" className="iconbtn iconbtn--sm" aria-label="Close" onClick={onClose}>
          <XIcon className="h-5 w-5" />
        </button>
      </div>
      <ol className="divide-y divide-rule">
        {book.sections.map((section, index) => {
          const active = index === sectionIndex
          const pages = pageCounts[index] ?? 1
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => onJump(index)}
                className={`flex w-full items-center gap-3 py-2.5 text-left ${active ? 'text-accent' : 'text-ink'}`}
              >
                <span
                  className={`w-6 shrink-0 text-right text-[12px] font-semibold tabular ${
                    active ? 'text-accent' : 'text-ink-muted'
                  }`}
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium leading-5">{section.title}</span>
                  <span className="block text-[11px] leading-4 text-ink-muted">
                    {pages} {pages === 1 ? 'page' : 'pages'}
                    {active ? " · you're here" : ''}
                  </span>
                </span>
                {active && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

interface SummarisePanelProps {
  book: BookDoc
  briefs: Record<string, ChapterBrief>
  status: Record<string, 'queued' | 'running' | 'error'>
  summing: boolean
  view: 'full' | 'brief'
  onStart: () => void
  onStop: () => void
  onClose: () => void
  onSwitchView: (view: 'full' | 'brief') => void
}

function SummarisePanel({
  book,
  briefs,
  status,
  summing,
  view,
  onStart,
  onStop,
  onClose,
  onSwitchView,
}: SummarisePanelProps) {
  const targets = book.sections.filter((section) => !briefs[section.id])
  const estimate = estimateSummaries(targets)
  const readyCount = book.sections.length - targets.length
  return (
    <div>
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-[17px] font-bold tracking-[-0.01em]">
          <SparkIcon className="h-4 w-4 text-accent" />
          Summarise this book
        </h2>
        <button type="button" className="iconbtn iconbtn--sm" aria-label="Close" onClick={onClose}>
          <XIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="flex items-baseline justify-between gap-3 rounded-[12px] bg-surface-2 px-3 py-2.5 text-[13px]">
        <span>
          {targets.length > 0
            ? `${targets.length} chapter${targets.length === 1 ? '' : 's'} to summarise`
            : 'All chapters summarised'}
          <span className="block text-[11px] leading-4 text-ink-muted">
            deepseek-flash · thinking off · one call per chapter
          </span>
        </span>
        {targets.length > 0 && (
          <b className="tabular shrink-0 text-[15px]">
            {formatUsdRange(estimate.costLowUsd, estimate.costHighUsd)}
          </b>
        )}
      </div>

      <ol className="mt-2 divide-y divide-rule">
        {book.sections.map((section, index) => {
          const brief = briefs[section.id]
          const state = status[section.id]
          return (
            <li key={section.id} className="flex items-center gap-2.5 py-2 text-[13px]">
              <span
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                  brief
                    ? ''
                    : state === 'running'
                      ? 'bg-accent-soft text-accent'
                      : state === 'error'
                        ? ''
                        : 'bg-surface-2 text-ink-muted'
                }`}
                style={
                  brief
                    ? {
                        background: 'color-mix(in srgb, var(--sem-success) 15%, var(--bg))',
                        color: 'var(--sem-success)',
                      }
                    : state === 'error'
                      ? {
                          background: 'color-mix(in srgb, var(--sem-error) 12%, var(--bg))',
                          color: 'var(--sem-error)',
                        }
                      : undefined
                }
              >
                {brief ? (
                  <CheckIcon className="h-3 w-3" />
                ) : state === 'running' ? (
                  <span className="spinner h-3 w-3 border-[1.5px]" aria-hidden="true" />
                ) : state === 'error' ? (
                  '!'
                ) : state === 'queued' ? (
                  '…'
                ) : (
                  index + 1
                )}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {index + 1}. {section.title}
              </span>
              <span className="shrink-0 text-[11px] text-ink-muted">
                {brief
                  ? 'ready'
                  : state === 'running'
                    ? 'summarising…'
                    : state === 'error'
                      ? 'failed · retry'
                      : state === 'queued'
                        ? 'queued'
                        : ''}
              </span>
            </li>
          )
        })}
      </ol>

      <p className="mt-1 text-[11px] leading-4 text-ink-muted">
        Only chapter text is sent to DeepSeek. Briefs are cached locally — finished chapters are
        never re-charged.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {summing ? (
          <button type="button" className="btn btn--ghost flex-1" onClick={onStop}>
            Stop
          </button>
        ) : targets.length > 0 ? (
          <button type="button" className="btn btn--primary flex-1" onClick={onStart}>
            <SparkIcon className="h-4 w-4" />
            Summarise {targets.length} chapter{targets.length === 1 ? '' : 's'}
          </button>
        ) : null}
        {readyCount > 0 &&
          (view === 'brief' ? (
            <button type="button" className="btn btn--ghost flex-1" onClick={() => onSwitchView('full')}>
              Full text
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--secondary flex-1"
              onClick={() => onSwitchView('brief')}
            >
              <SparkIcon className="h-4 w-4" />
              Read briefs ({readyCount})
            </button>
          ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Reader                                                             */
/* ------------------------------------------------------------------ */

export function Reader({ book, apiKey, theme, onThemeChange, onClose }: ReaderProps) {
  const reducedMotion = useReducedMotion()

  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs())
  useEffect(() => {
    saveReaderPrefs(prefs)
  }, [prefs])
  const updatePrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((current) => ({ ...current, ...patch }))
  }, [])

  const effectiveTurnStyle: TurnStyle = prefs.turnStyle === 'flip' && reducedMotion ? 'slide' : prefs.turnStyle

  // Restore this book's saved position once.
  const [initialProgress] = useState(() => loadBookProgress(book.id))
  const [sectionIndex, setSectionIndex] = useState(() =>
    clamp(initialProgress.sectionIndex, 0, Math.max(0, book.sections.length - 1)),
  )
  const [page, setPage] = useState(() => Math.max(0, initialProgress.page))
  const [pageCounts, setPageCounts] = useState<number[]>([])
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [fontEpoch, setFontEpoch] = useState(0)
  const [chromeVisible, setChromeVisible] = useState(true)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [turn, setTurn] = useState<Turn | null>(null)
  const [trMode, setTrMode] = useState(false)
  const [trBlocks, setTrBlocks] = useState<Record<string, TrBlockState>>({})
  const [trOverlay, setTrOverlay] = useState<TrOverlayState | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [briefs, setBriefs] = useState<Record<string, ChapterBrief>>({})
  const [view, setView] = useState<'full' | 'brief'>('full')
  const [sumStatus, setSumStatus] = useState<Record<string, 'queued' | 'running' | 'error'>>({})
  const [summing, setSumming] = useState(false)

  const rootRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const leafRef = useRef<HTMLDivElement>(null)

  // Latest-value refs (for stable callbacks / pointer handlers / effects).
  const pageRef = useRef(page)
  pageRef.current = page
  const sectionIndexRef = useRef(sectionIndex)
  sectionIndexRef.current = sectionIndex
  const pageCountsRef = useRef(pageCounts)
  pageCountsRef.current = pageCounts
  const turnRef = useRef(turn)
  turnRef.current = turn
  const trModeRef = useRef(trMode)
  trModeRef.current = trMode
  const trBlocksRef = useRef(trBlocks)
  trBlocksRef.current = trBlocks
  const trOverlayRef = useRef(trOverlay)
  trOverlayRef.current = trOverlay
  const briefsRef = useRef(briefs)
  briefsRef.current = briefs
  const viewRef = useRef(view)
  viewRef.current = view
  const sumCancelRef = useRef(false)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startT: number
    locked: boolean
    dir: TurnDir | null
    target: Target | null
    progress: number
  } | null>(null)

  // Active document: full text, or the synthetic Briefs edition built from chapter briefs.
  const hasBriefs = Object.keys(briefs).length > 0
  const briefDoc = useMemo(() => buildBriefDoc(book, briefs), [book, briefs])
  const activeDoc = view === 'brief' ? briefDoc : book
  const sections = activeDoc.sections

  // ---- measure the page box (ResizeObserver) --------------------------------
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const w = Math.round(rect.width)
      const h = Math.round(rect.height)
      setBox((prev) => (Math.abs(prev.w - w) <= 1 && Math.abs(prev.h - h) <= 1 ? prev : { w, h }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // ---- re-measure once web fonts finish loading ------------------------------
  useEffect(() => {
    let alive = true
    const bump = () => {
      if (alive) setFontEpoch((epoch) => epoch + 1)
    }
    const fonts = document.fonts
    fonts.ready.then(bump).catch(() => undefined)
    fonts.addEventListener('loadingdone', bump)
    return () => {
      alive = false
      fonts.removeEventListener('loadingdone', bump)
    }
  }, [prefs.font])

  // ---- paginate every section for the current geometry & typography ----------
  useLayoutEffect(() => {
    if (box.w <= 0 || box.h <= 0) return
    const counts = sections.map((section, index) =>
      measureSectionPages(section, index + 1, box.w, box.h, {
        font: prefs.font,
        fontSize: prefs.fontSize,
        lineHeight: prefs.lineHeight,
        brief: view === 'brief',
      }),
    )
    const si = clamp(sectionIndexRef.current, 0, counts.length - 1)
    const total = counts[si] ?? 1
    const previous = pageCountsRef.current
    const firstMeasure = previous.length === 0
    let nextPage: number
    if (firstMeasure) {
      nextPage = clamp(pageRef.current, 0, total - 1)
    } else {
      const oldTotal = previous[si] ?? 1
      const ratio = oldTotal > 1 ? pageRef.current / oldTotal : 0
      nextPage = clamp(Math.round(ratio * total), 0, total - 1)
    }
    setPageCounts(counts)
    if (nextPage !== pageRef.current) {
      pageRef.current = nextPage
      setPage(nextPage)
    }
  }, [box.w, box.h, prefs.font, prefs.fontSize, prefs.lineHeight, fontEpoch, sections, view])

  // ---- persist reading position ---------------------------------------------
  useEffect(() => {
    if (pageCounts.length === 0) return
    const total = pageCounts[sectionIndex] ?? 1
    const percent = Math.round(((sectionIndex + page / total) / sections.length) * 100)
    saveBookProgress(book.id, { sectionIndex, page, percent })
  }, [book.id, sectionIndex, page, pageCounts, sections.length])

  // ---- chapter briefs: load from IndexedDB, generate via DeepSeek, switch edition ------
  useEffect(() => {
    let alive = true
    void (async () => {
      const stored = await getBriefs(book.id)
      if (alive) setBriefs(stored)
    })()
    return () => {
      alive = false
    }
  }, [book.id])

  useEffect(
    () => () => {
      sumCancelRef.current = true
    },
    [],
  )

  const startSummaries = useCallback(async () => {
    if (summing) return
    const targets = book.sections.filter((section) => !briefsRef.current[section.id])
    if (targets.length === 0) return
    sumCancelRef.current = false
    setSumming(true)
    const queued: Record<string, 'queued'> = {}
    for (const section of targets) queued[section.id] = 'queued'
    setSumStatus(queued)
    const queue = [...targets]
    const worker = async () => {
      while (queue.length > 0 && !sumCancelRef.current) {
        const section = queue.shift()
        if (!section) break
        setSumStatus((previous) => ({ ...previous, [section.id]: 'running' }))
        try {
          const brief = await summarizeSection(book, section, { apiKey })
          const next = { ...briefsRef.current, [section.id]: brief }
          briefsRef.current = next
          setBriefs(next)
          await saveBriefs(book.id, next)
          setSumStatus((previous) => {
            const copy = { ...previous }
            delete copy[section.id]
            return copy
          })
        } catch {
          setSumStatus((previous) => ({ ...previous, [section.id]: 'error' }))
        }
      }
    }
    await Promise.all([worker(), worker()])
    setSumming(false)
    setSumStatus((previous) => {
      const next: Record<string, 'error'> = {}
      for (const [key, value] of Object.entries(previous)) if (value === 'error') next[key] = 'error'
      return next
    })
    setToast(
      sumCancelRef.current ? 'Summaries stopped — finished chapters are saved' : 'Summary edition ready',
    )
  }, [apiKey, book, summing])

  const stopSummaries = useCallback(() => {
    sumCancelRef.current = true
  }, [])

  const switchView = useCallback((next: 'full' | 'brief') => {
    if (turnRef.current || next === viewRef.current) return
    viewRef.current = next
    pageRef.current = 0
    setPage(0)
    setTrOverlay(null)
    setTrBlocks({})
    setView(next)
    setSheet(null)
  }, [])

  // ---- navigation ------------------------------------------------------------
  const describeNext = useCallback((): Target | null => {
    const counts = pageCountsRef.current
    if (!counts.length) return null
    const si = sectionIndexRef.current
    const total = counts[si] ?? 1
    if (pageRef.current < total - 1) return { sectionIndex: si, page: pageRef.current + 1 }
    if (si < sections.length - 1) return { sectionIndex: si + 1, page: 0 }
    return null
  }, [sections.length])

  const describePrev = useCallback((): Target | null => {
    const counts = pageCountsRef.current
    if (!counts.length) return null
    const si = sectionIndexRef.current
    if (pageRef.current > 0) return { sectionIndex: si, page: pageRef.current - 1 }
    if (si > 0) return { sectionIndex: si - 1, page: Math.max(0, (counts[si - 1] ?? 1) - 1) }
    return null
  }, [])

  const commitTarget = useCallback((target: Target) => {
    pageRef.current = target.page
    sectionIndexRef.current = target.sectionIndex
    setSectionIndex(target.sectionIndex)
    setPage(target.page)
    setTurn(null)
  }, [])

  const goTo = useCallback(
    (dir: TurnDir) => {
      if (turnRef.current) return
      if (trOverlayRef.current) setTrOverlay(null)
      const target = dir === 'next' ? describeNext() : describePrev()
      if (!target) return
      if (effectiveTurnStyle === 'instant') {
        commitTarget(target)
        return
      }
      setTurn({ dir, target, auto: true })
    },
    [describeNext, describePrev, effectiveTurnStyle, commitTarget],
  )

  // ---- Burmese translation: tap-to-translate (ARCHITECTURE.md §6.7) -----------
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  // When the mode turns on or the chapter changes, show cached translations for this section.
  useEffect(() => {
    if (!trMode) return
    let cancelled = false
    const section = sections[sectionIndex]
    if (!section) return
    void (async () => {
      const hits: Array<[string, TrBlockState]> = []
      for (const block of section.blocks) {
        const key = await translationCacheKey(block.text)
        const record = await getCachedTranslation(key)
        if (record?.translation) {
          hits.push([block.id, { status: 'shown', text: record.translation, cached: true, demo: record.demo }])
        }
      }
      if (cancelled || hits.length === 0) return
      setTrBlocks((previous) => {
        let changed = false
        const next = { ...previous }
        for (const [blockId, state] of hits) {
          if (!next[blockId]) {
            next[blockId] = state
            changed = true
          }
        }
        return changed ? next : previous
      })
    })()
    return () => {
      cancelled = true
    }
  }, [trMode, sectionIndex, sections])

  const showToast = useCallback((message: string) => setToast(message), [])

  /** Ensure a translation exists for a block (cache hit or in-memory result resolves instantly). */
  const translateBlock = useCallback(
    async (blockId: string) => {
      const si = sectionIndexRef.current
      const block = sections[si]?.blocks.find((candidate) => candidate.id === blockId)
      if (!block) return
      const current = trBlocksRef.current[blockId]
      if (current?.status === 'loading' || (current?.status === 'shown' && current.text)) return
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showToast('Translating needs a connection')
        setTrBlocks((previous) => ({ ...previous, [blockId]: { status: 'error' } }))
        return
      }
      setTrBlocks((previous) => ({ ...previous, [blockId]: { status: 'loading' } }))
      try {
        const result = await translateText(block.text, { apiKey })
        setTrBlocks((previous) => ({
          ...previous,
          [blockId]: { status: 'shown', text: result.translation, cached: result.cached, demo: result.demo },
        }))
      } catch (error) {
        setTrBlocks((previous) => ({
          ...previous,
          [blockId]: { status: 'error', error: describeAiError(error) },
        }))
      }
    },
    [apiKey, sections, showToast],
  )

  const closeOverlay = useCallback(() => setTrOverlay(null), [])

  /** Open the Burmese overlay card exactly over the tapped paragraph and start translating it. */
  const openOverlayForBlock = useCallback(
    (blockId: string, blockEl: HTMLElement) => {
      const rootEl = rootRef.current
      const rootRect = rootEl?.getBoundingClientRect()
      const blockRect = blockEl.getBoundingClientRect()
      if (!rootEl || !rootRect) return
      const top = Math.max(0, Math.round(blockRect.top - rootRect.top))
      const minHeight = Math.round(blockRect.height)
      setTrOverlay({
        blockId,
        top,
        left: Math.round(blockRect.left - rootRect.left),
        width: Math.round(blockRect.width),
        minHeight,
        maxHeight: Math.max(minHeight, Math.round(rootRect.height - top - 8)),
      })
      void translateBlock(blockId)
    },
    [translateBlock],
  )

  const toggleTranslateMode = useCallback(() => {
    setTrMode((previous) => {
      const next = !previous
      if (next) {
        setChromeVisible(true)
        setSheet(null)
      } else {
        setTrOverlay(null)
      }
      return next
    })
  }, [])

  function handleTranslateTap(clientX: number, clientY: number) {
    const boxEl = boxRef.current
    const element = document.elementFromPoint(clientX, clientY) as HTMLElement | null
    if (!boxEl || !element) return
    const blockEl = element.closest<HTMLElement>('[data-block-id]')
    if (blockEl && boxEl.contains(blockEl)) {
      openOverlayForBlock(blockEl.dataset.blockId as string, blockEl)
      return
    }
    const rect = boxEl.getBoundingClientRect()
    if (clientX < rect.left) {
      goTo('prev')
      return
    }
    if (clientX > rect.right) goTo('next')
  }

  // Initial leaf transform whenever a turn starts (React never touches `transform` again).
  useLayoutEffect(() => {
    if (!turn || !leafRef.current) return
    const style: TurnStyle = effectiveTurnStyle === 'instant' ? 'slide' : effectiveTurnStyle
    leafRef.current.style.transform = leafTransform(style, turn.dir, 0)
  }, [turn, effectiveTurnStyle])

  // Tap / swipe / keyboard turns: animate, then commit.
  useEffect(() => {
    if (!turn || !turn.auto) return
    const leaf = leafRef.current
    if (!leaf) {
      commitTarget(turn.target)
      return
    }
    const style: TurnStyle = effectiveTurnStyle === 'instant' ? 'slide' : effectiveTurnStyle
    const from = leafTransform(style, turn.dir, 0)
    const to = leafTransform(style, turn.dir, 1)
    const animation = leaf.animate([{ transform: from }, { transform: to }], {
      duration: style === 'flip' ? 540 : 320,
      easing: FLIP_EASE,
      fill: 'forwards',
    })
    let alive = true
    animation.finished
      .then(() => {
        if (alive) commitTarget(turn.target)
      })
      .catch(() => undefined)
    return () => {
      alive = false
      try {
        animation.cancel()
      } catch {
        // ignore
      }
    }
  }, [turn, effectiveTurnStyle, commitTarget])

  // ---- pointer gestures -------------------------------------------------------
  const finishDrag = useCallback(
    (dir: TurnDir, target: Target, progress: number, complete: boolean) => {
      const leaf = leafRef.current
      const style: TurnStyle = effectiveTurnStyle === 'instant' ? 'slide' : effectiveTurnStyle
      if (!leaf) {
        if (complete) commitTarget(target)
        else setTurn(null)
        return
      }
      const to = complete ? 1 : 0
      const from = leafTransform(style, dir, progress)
      const destination = leafTransform(style, dir, to)
      const distance = Math.abs(to - progress)
      const animation = leaf.animate([{ transform: from }, { transform: destination }], {
        duration: Math.max(140, Math.round((style === 'flip' ? 420 : 260) * Math.max(distance, 0.25))),
        easing: FLIP_EASE,
        fill: 'forwards',
      })
      animation.finished
        .then(() => {
          if (complete) commitTarget(target)
          else setTurn(null)
        })
        .catch(() => undefined)
    },
    [effectiveTurnStyle, commitTarget],
  )

  const handleTap = useCallback(
    (clientX: number) => {
      const ratio = clientX / Math.max(1, window.innerWidth)
      if (ratio < 0.32) goTo('prev')
      else if (ratio > 0.68) goTo('next')
      else {
        setSheet(null)
        setChromeVisible((visible) => !visible)
      }
    },
    [goTo],
  )

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (sheet || turnRef.current) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startT: performance.now(),
      locked: false,
      dir: null,
      target: null,
      progress: 0,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // pointer capture is best-effort
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.locked) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        drag.locked = true
        const dir: TurnDir = dx < 0 ? 'next' : 'prev'
        const target = dir === 'next' ? describeNext() : describePrev()
        if (target && effectiveTurnStyle !== 'instant') {
          drag.dir = dir
          drag.target = target
          drag.progress = 0
          setTurn({ dir, target, auto: false })
        }
      } else {
        return
      }
    }
    if (!drag.dir || !drag.target || effectiveTurnStyle === 'instant') return
    const progress = clamp(Math.abs(dx) / (0.85 * Math.max(1, box.w)), 0, 1)
    drag.progress = progress
    if (leafRef.current) {
      leafRef.current.style.transform = leafTransform(effectiveTurnStyle, drag.dir, progress)
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // ignore
    }
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    const dt = Math.max(1, performance.now() - drag.startT)
    if (!drag.locked) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 600) {
        if (trModeRef.current) handleTranslateTap(event.clientX, event.clientY)
        else handleTap(event.clientX)
      }
      return
    }
    if (!drag.dir || !drag.target) return
    const velocity = Math.abs(dx) / dt
    const complete = drag.progress > 0.3 || velocity > 0.45
    finishDrag(drag.dir, drag.target, drag.progress, complete)
  }

  function onPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (drag.dir && drag.target && drag.progress > 0) finishDrag(drag.dir, drag.target, drag.progress, false)
    else setTurn(null)
  }

  // ---- chrome auto-hide (paused in Burmese mode and while summaries are running) ----
  useEffect(() => {
    if (!chromeVisible || sheet || turn || trMode || summing) return
    const timer = window.setTimeout(() => setChromeVisible(false), 4200)
    return () => window.clearTimeout(timer)
  }, [chromeVisible, sheet, turn, trMode, summing, sectionIndex, page])

  // ---- keyboard ----------------------------------------------------------------
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (trOverlayRef.current) {
          setTrOverlay(null)
          return
        }
        if (sheet) setSheet(null)
        else onClose()
        return
      }
      if (sheet || trOverlayRef.current) return
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault()
        goTo('next')
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        goTo('prev')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheet, goTo, onClose])

  // ---- render -------------------------------------------------------------------
  const section = sections[sectionIndex]
  const currentTotal = pageCounts[sectionIndex] ?? 1
  const progressPercent = pageCounts.length
    ? Math.min(100, Math.round(((sectionIndex + page / currentTotal) / sections.length) * 100))
    : 0
  const W = box.w
  const H = box.h
  const ready = W > 0 && H > 0 && pageCounts.length > 0

  let baseTarget: Target = { sectionIndex, page }
  let leafTarget: Target | null = null
  if (turn) {
    if (turn.dir === 'next') {
      leafTarget = { sectionIndex, page }
      baseTarget = turn.target
    } else {
      baseTarget = { sectionIndex, page }
      leafTarget = turn.target
    }
  }

  const chromeShown = chromeVisible && !sheet

  function openSheet(name: Exclude<SheetName, null>) {
    setTrOverlay(null)
    setChromeVisible(true)
    setSheet(name)
  }

  function jumpToSection(index: number) {
    if (turnRef.current) return
    commitTarget({ sectionIndex: index, page: 0 })
    setSheet(null)
  }

  return (
    <div ref={rootRef} className="relative h-dvh w-full select-none overflow-hidden bg-bg text-ink">
      {/* Stage: fills the screen and receives taps / drags */}
      <div
        className="absolute inset-0 z-0"
        style={{
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 58px)',
          paddingBottom: `calc(env(safe-area-inset-bottom, 0px) + ${74 + (trMode ? 44 : 0) + (hasBriefs ? 44 : 0)}px)`,
          paddingLeft: prefs.marginPx,
          paddingRight: prefs.marginPx,
          touchAction: 'none',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div
          ref={boxRef}
          className={`relative mx-auto h-full w-full max-w-[620px] ${turn ? 'reader-turning' : ''}`}
          style={{ perspective: '1900px' }}
        >
          {ready && (
            <>
              <div className={`reader-base absolute inset-0 ${turn ? 'overflow-visible' : ''}`}>
                <SectionPageView
                  book={activeDoc}
                  target={baseTarget}
                  W={W}
                  H={H}
                  prefs={prefs}
                  briefView={view === 'brief'}
                />
              </div>
              {leafTarget && (
                <div ref={leafRef} className="reader-leaf absolute inset-0" aria-hidden="true" inert>
                  <SectionPageView
                    book={activeDoc}
                    target={leafTarget}
                    W={W}
                    H={H}
                    prefs={prefs}
                    briefView={view === 'brief'}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Burmese translation overlay — covers the tapped paragraph exactly; the page never reflows */}
      {trOverlay && (
        <>
          <button
            type="button"
            aria-label="Close translation"
            tabIndex={-1}
            className="absolute inset-0 z-[15] cursor-default"
            onClick={closeOverlay}
          />
          <aside
            className="tr-overlay"
            style={{
              top: trOverlay.top,
              left: trOverlay.left,
              width: trOverlay.width,
              minHeight: trOverlay.minHeight,
              maxHeight: trOverlay.maxHeight,
              fontSize: prefs.fontSize,
            }}
            role="dialog"
            aria-label="Burmese translation"
            data-tr-overlay={trOverlay.blockId}
          >
            <button
              type="button"
              className="tr-overlay-close"
              aria-label="Close translation"
              onClick={closeOverlay}
            >
              <XIcon className="h-4 w-4" />
            </button>
            {(() => {
              const state = trBlocks[trOverlay.blockId]
              if (state?.status === 'shown' && state.text) {
                return (
                  <p className="tr-my" lang="my">
                    {state.text}
                  </p>
                )
              }
              if (state?.status === 'error') {
                return (
                  <button
                    type="button"
                    className="tr-overlay-error"
                    onClick={() => void translateBlock(trOverlay.blockId)}
                  >
                    {TR_ERROR_TEXT}
                  </button>
                )
              }
              return (
                <div className="tr-skel" aria-label="Translating paragraph">
                  <i style={{ width: '92%' }} />
                  <i style={{ width: '78%' }} />
                  <i style={{ width: '54%' }} />
                </div>
              )
            })()}
          </aside>
        </>
      )}

      {/* Top chrome */}
      <header
        className={`absolute inset-x-0 top-0 z-20 flex items-start gap-0.5 px-2 pb-2 transition-all duration-300 ${
          chromeShown ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-1 opacity-0'
        }`}
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
        inert={!chromeShown}
      >
        <button type="button" className="iconbtn" aria-label="Back to library" onClick={onClose}>
          <ChevronLeftIcon />
        </button>
        <div className="min-w-0 flex-1 pt-1 text-center">
          <p className="truncate text-[13px] font-semibold leading-[17px]">{book.title}</p>
          <p className="truncate text-[11px] leading-[15px] text-ink-muted">
            Ch. {sectionIndex + 1} · {section?.title}
          </p>
        </div>
        <button
          type="button"
          className="iconbtn"
          aria-label="Summarise chapters"
          title="Summarise chapters"
          onClick={() => openSheet('summarise')}
        >
          <SparkIcon />
        </button>
        <button
          type="button"
          onClick={toggleTranslateMode}
          aria-pressed={trMode}
          aria-label="Burmese translation mode"
          title="Burmese translation mode"
          className={`mr-0.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition-colors ${
            trMode ? 'border-accent bg-accent-soft text-accent' : 'border-rule bg-surface text-ink-muted'
          }`}
        >
          <span>EN→</span>
          <span lang="my" style={{ fontFamily: 'var(--font-myanmar)', fontSize: 11, lineHeight: 1 }}>
            မြန်မာ
          </span>
        </button>
        <button type="button" className="iconbtn" aria-label="Table of contents" onClick={() => openSheet('toc')}>
          <ListIcon />
        </button>
        <button type="button" className="iconbtn" aria-label="Reading settings" onClick={() => openSheet('typography')}>
          <span className="text-[17px] font-semibold" style={{ fontFamily: 'var(--font-reading)' }}>
            Aa
          </span>
        </button>
      </header>

      {/* Bottom chrome */}
      <footer
        className={`absolute inset-x-0 bottom-0 z-20 px-5 pb-3 pt-2 transition-all duration-300 ${
          chromeShown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-1 opacity-0'
        }`}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        inert={!chromeShown}
      >
        <div className="mx-auto w-full max-w-[620px]">
          {trMode && (
            <div className="mb-1 flex items-center justify-between">
              <button
                type="button"
                className="iconbtn iconbtn--sm"
                aria-label="Previous page"
                onClick={() => goTo('prev')}
              >
                <ChevronLeftIcon className="h-5 w-5" />
              </button>
              <span className="text-[11px] font-medium text-ink-muted">
                Burmese mode · AI draft · tap a paragraph
              </span>
              <button
                type="button"
                className="iconbtn iconbtn--sm"
                aria-label="Next page"
                onClick={() => goTo('next')}
              >
                <ChevronRightIcon className="h-5 w-5" />
              </button>
            </div>
          )}
          {hasBriefs && (
            <div className="seg seg--fill seg--accent mb-2" role="group" aria-label="Reading view">
              <button type="button" aria-pressed={view === 'full'} onClick={() => switchView('full')}>
                Full text
              </button>
              <button type="button" aria-pressed={view === 'brief'} onClick={() => switchView('brief')}>
                <SparkIcon className="h-3 w-3" />
                Briefs
              </button>
            </div>
          )}
          <div className="tabular mb-2 flex items-center justify-between text-[11px] font-medium leading-4 text-ink-muted">
            <span>
              Chapter {sectionIndex + 1} · page {page + 1} of {currentTotal}
            </span>
            <span>{progressPercent}%</span>
          </div>
          <div className="h-[3px] overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </footer>

      {/* Toast (e.g. offline while translating) */}
      {toast && (
        <div
          role="status"
          className="pointer-events-none absolute inset-x-0 bottom-28 z-[25] flex justify-center px-6"
        >
          <span className="rounded-full bg-ink px-4 py-2 text-[12px] font-semibold text-bg shadow-[var(--shadow-lg)]">
            {toast}
          </span>
        </div>
      )}

      {/* Sheets */}
      {sheet && (
        <div
          className="absolute inset-0 z-30 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={
            sheet === 'toc' ? 'Table of contents' : sheet === 'summarise' ? 'Summarise chapters' : 'Reading settings'
          }
        >
          <button
            type="button"
            aria-label="Close"
            className="absolute inset-0 bg-[var(--scrim)]"
            onClick={() => setSheet(null)}
          />
          <div className="relative z-10 max-h-[82dvh] overflow-y-auto rounded-t-[24px] border-t border-rule bg-surface px-5 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-2 shadow-[var(--shadow-sheet)]">
            <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-rule" />
            {sheet === 'typography' ? (
              <TypographyPanel
                prefs={prefs}
                onChange={updatePrefs}
                theme={theme}
                onThemeChange={onThemeChange}
                onClose={() => setSheet(null)}
              />
            ) : sheet === 'toc' ? (
              <TocPanel
                book={book}
                sectionIndex={sectionIndex}
                pageCounts={pageCounts}
                onJump={jumpToSection}
                onClose={() => setSheet(null)}
              />
            ) : (
              <SummarisePanel
                book={book}
                briefs={briefs}
                status={sumStatus}
                summing={summing}
                view={view}
                onStart={() => void startSummaries()}
                onStop={stopSummaries}
                onClose={() => setSheet(null)}
                onSwitchView={switchView}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
