import { useLayoutEffect, useRef, useState } from 'react'
import type { AiWordEntry } from '../dictionary/aiWord'
import type { DictionarySense } from '../dictionary/dictionary'
import type { WordRect } from '../dictionary/hitTest'
import { SparkIcon, XIcon } from '../ui/Icons'

export interface DictBase {
  /** The word as tapped (keeps original case). */
  rawWord: string
  /** Normalised lookup key. */
  word: string
  /** Word bounding box in viewport coordinates. */
  anchor: WordRect
  /** Sentence context (sent to DeepSeek for the fallback lookup). */
  sentence: string
}

export type DictState =
  | (DictBase & { phase: 'loading' })
  | (DictBase & { phase: 'found'; matched: string; senses: DictionarySense[] })
  | (DictBase & { phase: 'miss' })
  | (DictBase & { phase: 'ai-loading' })
  | (DictBase & { phase: 'ai-found'; entry: AiWordEntry; cached: boolean })
  | (DictBase & { phase: 'ai-error'; message: string })

interface DictionaryPopoverProps {
  state: DictState
  onClose: () => void
  onAskAi: () => void
}

const POPOVER_MAX_WIDTH = 320
const EDGE = 12
const TOP_MIN = 64

/**
 * Small dictionary card anchored to the pressed word: prefers to sit just above the word,
 * drops below it when there's no room near the top, and always stays inside the viewport.
 */
export function DictionaryPopover({ state, onClose, onAskAi }: DictionaryPopoverProps) {
  const ref = useRef<HTMLElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0, width: POPOVER_MAX_WIDTH, ready: false })
  const { phase, anchor, rawWord } = state
  const anchorKey = `${anchor.x}:${anchor.y}:${anchor.width}:${anchor.height}`

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(POPOVER_MAX_WIDTH, vw - EDGE * 2)
    el.style.width = `${width}px`
    const height = el.offsetHeight
    const above = anchor.y - height - 10
    const below = anchor.y + anchor.height + 10
    let top: number
    if (above >= TOP_MIN) top = above
    else if (below + height <= vh - EDGE) top = below
    else top = Math.max(TOP_MIN, Math.min(above, vh - height - EDGE))
    const left = Math.min(Math.max(anchor.x + anchor.width / 2 - width / 2, EDGE), vw - width - EDGE)
    setPos({ top: Math.round(top), left: Math.round(left), width, ready: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, anchorKey, rawWord])

  const lowerRaw = rawWord.toLowerCase()
  const headword = phase === 'ai-found' && state.entry.word ? state.entry.word : lowerRaw

  return (
    <aside
      ref={ref}
      className="dict-popover"
      role="dialog"
      aria-label={`Dictionary: ${rawWord}`}
      data-dict-popover={lowerRaw}
      style={{
        top: pos.top,
        left: pos.left,
        width: pos.width,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
    >
      <button type="button" className="dict-close" aria-label="Close dictionary" onClick={onClose}>
        <XIcon className="h-4 w-4" />
      </button>

      <div className="dict-head">
        <span className="dict-headword">{headword}</span>
        {phase === 'found' && state.matched !== state.word && (
          <span className="dict-base">→ {state.matched}</span>
        )}
      </div>

      {phase === 'loading' && (
        <div className="dict-skel" aria-label="Looking up word">
          <i style={{ width: '88%' }} />
          <i style={{ width: '64%' }} />
          <i style={{ width: '42%' }} />
        </div>
      )}

      {phase === 'found' && (
        <div className="dict-senses">
          {state.senses.slice(0, 3).map(([posTag, definition], index) => (
            <div className="dict-sense" key={`${posTag}-${index}`}>
              {posTag ? <span className="dict-pos">{posTag}</span> : null}
              <p className="dict-def" lang="my">
                {definition}
              </p>
            </div>
          ))}
        </div>
      )}

      {phase === 'miss' && (
        <div className="dict-miss-wrap">
          <p className="dict-miss">Not in the built-in dictionary.</p>
          <button type="button" className="btn btn--primary btn--sm dict-ai-btn" onClick={onAskAi}>
            <SparkIcon className="h-3.5 w-3.5" />
            Translate with DeepSeek
          </button>
        </div>
      )}

      {phase === 'ai-loading' && (
        <div className="dict-skel" aria-label="Asking DeepSeek">
          <i style={{ width: '86%' }} />
          <i style={{ width: '70%' }} />
          <i style={{ width: '46%' }} />
        </div>
      )}

      {phase === 'ai-found' && (
        <div className="dict-senses">
          <div className="dict-sense">
            {state.entry.pos ? <span className="dict-pos">{state.entry.pos}</span> : null}
            <p className="dict-def" lang="my">
              {state.entry.meanings.join(' ၊ ')}
            </p>
          </div>
          <p className="dict-note">
            DeepSeek · AI draft{state.cached ? ' · cached' : ''}
          </p>
        </div>
      )}

      {phase === 'ai-error' && (
        <div className="dict-miss-wrap">
          <p className="dict-miss">{state.message}</p>
          <button type="button" className="btn btn--ghost btn--sm dict-ai-btn" onClick={onAskAi}>
            Retry
          </button>
        </div>
      )}
    </aside>
  )
}
