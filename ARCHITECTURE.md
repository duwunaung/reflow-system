# Reflow — Architecture

> **Working name:** Reflow
> **One-liner:** Connect your DeepSeek key → drop a PDF or EPUB → PDF pages are rebuilt into clean, reflowable chapters by DeepSeek Vision → read them page-by-page with a real page flip → flip to a chapter-by-chapter summary edition → long-press any word for an English → Burmese dictionary lookup (built-in offline dictionary + optional DeepSeek fallback).
> **Hosting:** GitHub Pages (pure static PWA, no backend)
> **Status:** architecture spec + implemented prototype (see README for what works today)
> **Design system:** Ink & Paper — see `design-system/design-preview.html` and §9

---

## 1. Goals & non-goals

### Goals

| # | Goal | Why |
|---|------|-----|
| G1 | Read PDFs comfortably on a phone | PDFs are fixed-layout; the app rebuilds them as reflowable text with typography controls |
| G2 | Real-book reading experience | Paginated (never scrolling), touch-driven 3D page flip, Apple Books-like calm chrome |
| G3 | Save the reader's time | One button → per-chapter briefs (never one blob summary), readable as their own flippable "summary edition" |
| G4 | Local-first library | Books, converted chapters, summaries, progress and key live only in the phone's browser storage; no server of ours exists |
| G5 | Handle any PDF, including scans | AI-assisted conversion (DeepSeek Vision) is the default PDF path; EPUB uploads bypass conversion entirely |
| G6 | Shareable portfolio artefact | Live URL, installable PWA, bundled public-domain demo book with pre-computed conversion + briefs, published eval tables |
| G7 | Word-level English → မြန်မာ dictionary | Long-press any word in the reader for an instant gloss from the bundled offline dictionary (Ornagai V2, MIT); a missing word offers an optional one-tap DeepSeek lookup, cached locally |

### Non-goals (MVP)

- No accounts, no cloud sync, no server-side storage, no analytics.
- No DRM circumvention — DRM-protected EPUBs are detected and refused politely.
- No EPUB export in MVP (stretch item; `BookDoc → .epub` is designed to be easy later).
- No provider picker — DeepSeek only, with an editable base URL as an escape hatch.
- No OCR/vision fallback other than DeepSeek (local pdf.js text extraction is the only fallback).
- No TTS, highlights, bookmarks, or "ask this book" chat in MVP.
- **Burmese help is word-level only:** no paragraph / chapter / whole-book translation, no separate Burmese edition or progress slot, no translated briefs, no UI localisation, no Zawgyi output. Built-in dictionary glosses are terse reference data; DeepSeek word lookups run only when the reader taps the button and are labelled "AI draft — not reviewed".

---

## 2. Stack & hosting

| Concern | Choice |
|---------|--------|
| Build | Vite + React 19 + TypeScript (strict) |
| Styling | Tailwind CSS v4 + CSS custom properties for reader themes/typography |
| PDF | `pdfjs-dist` (worker, `cmaps`, `standard_fonts`, `wasm` served from `public/pdfjs/`) |
| EPUB | `fflate` (unzip) + browser `DOMParser` |
| Sanitising | `dompurify` (model HTML + EPUB XHTML) |
| Storage | IndexedDB via `idb`; `localStorage` only for the API key + tiny prefs |
| Validation | `zod` (all model JSON) |
| AI | `fetch` against DeepSeek OpenAI-compatible API (`https://api.deepseek.com`) |
| Tests / evals | Vitest for units; `evals/` Node scripts (`tsx`) for conversion & summary quality |
| PWA | `vite-plugin-pwa` (Workbox), manifest, icons, offline shell |
| CI/CD | GitHub Actions → `actions/upload-pages-artifact` + `actions/deploy-pages` |

**GitHub Pages constraints that shape the code**

- Everything is static: no API routes, no environment secrets, no server sessions.
- `base` must match the repo path (e.g. `/eBook-Reader/`); the service worker scope, manifest `start_url`/`scope`, icon URLs and `pdf.js` asset URLs all derive from `import.meta.env.BASE_URL`.
- No client-side router needed — one screen state machine (`onboarding | shelf | reader`), optional hash (`#book=<id>`) for restoring the open book.
- HTTPS is guaranteed (required for service worker, Wake Lock, storage persistence).

---

## 3. System context

```
┌──────────────────────────── Phone browser / installed PWA ────────────────────────────┐
│                                                                                        │
│  GitHub Pages (static shell, cached by service worker)                                 │
│    HTML · JS · CSS · fonts · pdf.js assets · demo book (BookDoc + prebaked briefs)     │
│                                                                                        │
│  App runtime                                                                           │
│    onboarding gate ── key check ──► localStorage (key, model, baseUrl, prefs)          │
│    shelf/library   ◄──► IndexedDB reflow (books, briefs, dictionary) + localStorage    │
│    convert/pdf     ── pdf.js worker → page JPEGs + local text + outline                │
│    convert/vision  ── page JPEGs ──► DeepSeek chat/completions (deepseek-flash)        │
│    convert/epub    ── fflate + DOMParser → BookDoc (no network)                        │
│    reader          ── paginator + PageFlip engine (DOM only)                           │
│    summary         ── chapter text ──► DeepSeek chat/completions (deepseek-flash)      │
│    dictionary      ── bundled en-my.json → word card; missing word ─(on tap)→ DeepSeek │
│                                                                                        │
└───────────────────────────────────────┬────────────────────────────────────────────────┘
                                        │ HTTPS (only when the user acts)
                                        ▼
                        https://api.deepseek.com
                        · POST /chat/completions  (vision conversion, JSON summaries)
                        · GET  /user/balance      (key validation, credit display)
```

**The only network calls in the app go to the user's configured DeepSeek base URL.** The app has no backend.

---

## 4. Data model

All persisted records are plain JSON (plus Blobs for PDFs/images). `schemaVersion` allows migrations.

### 4.1 Document model (`BookDoc`)

The single canonical representation shared by the reader, the summariser, and the evals. Source format is irrelevant downstream.

```ts
type SourceFormat = 'pdf' | 'epub' | 'demo';

type Block =
  | { id: string; type: 'heading'; level: 1 | 2 | 3; text: string; page: number }
  | { id: string; type: 'paragraph'; text: string; page: number }
  | { id: string; type: 'listItem'; text: string; ordered: boolean; page: number }
  | { id: string; type: 'quote'; text: string; page: number }
  | { id: string; type: 'image'; assetId: string; alt: string; page: number }
  | { id: string; type: 'divider'; page: number };

interface Section {
  id: string;                        // "s-001"
  title: string;
  blocks: Block[];
  pageStart: number;                 // 1-based source page
  pageEnd: number;
  words: number;
  charCount: number;                 // token estimation
  origin: 'outline' | 'model' | 'spine' | 'auto-part';
}

interface Warning {
  code: 'fallback-page' | 'refused-page' | 'low-fidelity' | 'no-chapters' | 'drm' | 'scanned-empty';
  page?: number;
  sectionId?: string;
  message: string;
}

interface BookDoc {
  id: string;                        // uuid
  contentHash: string;               // sha-256 of source bytes (cache key)
  source: SourceFormat;
  title: string;
  author?: string;
  language?: string;
  pageCount: number;
  coverAssetId?: string;
  sections: Section[];
  warnings: Warning[];
  converterVersion: string;          // e.g. "pdf-vision@1"
  schemaVersion: 1;
  createdAt: number;
}
```

**Block IDs** are stable and deterministic: `${sectionIndex}:${blockIndex}` (e.g. `3:17`). Briefs reference block IDs for quote grounding, so IDs must be assigned once at assembly time and never re-numbered on re-render.

### 4.2 Summary records

```ts
interface ChapterBrief {
  key: string;                       // `${bookId}:${sectionId}:${model}:${promptVersion}`
  bookId: string;
  sectionId: string;
  model: string;
  promptVersion: string;
  inputHash: string;                 // hash of section text → cache invalidation
  tldr: string;                      // <= 30 words
  keyPoints: string[];               // 3..5 items, <= 20 words each
  quote: { text: string; blockId: string } | null;   // verified substring of source block
  terms: { term: string; definition: string }[];     // 0..4 items
  readingMinutes: number;            // derived: ceil(words / 220)
  usage?: TokenUsage;
  createdAt: number;
}
```

> Stretch: `BookBrief { oneLiner, takeaways[5..7] }` generated in a reduce call over chapter TL;DRs (thinking may be enabled for this single call).

**AI word-lookup cache record** (optional DeepSeek fallback for words missing from the bundled dictionary; see §6.7):

```ts
interface AiWordEntry {
  word: string;                      // base form returned by the model (e.g. "small")
  pos: string;                       // short part-of-speech tag: n, v, adj, adv …
  meanings: string[];                // 1..3 Burmese Unicode glosses, best fit for the sentence first
  demo?: boolean;                    // demo-mode sample — never written to IndexedDB
}
```

Stored in the `dictionary` IndexedDB store under `ai:<lowercased word>`. Built-in dictionary entries are not stored in IndexedDB: `public/dictionary/en-my.json` maps each headword to 1–3 `[part of speech, Burmese definition]` senses (23,005 headwords / 27,081 glosses).


### 4.3 Conversion job model

```ts
type PageStatus =
  | 'pending' | 'rendering' | 'converting' | 'done'
  | 'fallback'         // vision failed → local pdf.js text used
  | 'refused'          // model/content-safety refusal → fallback applied
  | 'failed'           // exhausted retries → can be retried manually
  | 'skipped';         // blank page

interface TokenUsage { inputTokens: number; outputTokens: number; cachedInputTokens?: number; }

interface PageState {
  index: number;                     // 0-based
  status: PageStatus;
  crops: 1 | 2;                      // full-page vs top/bottom halves
  attempts: number;
  error?: string;
  wordRatio?: number;                // vision words / local words (text PDFs)
  usage?: TokenUsage;
  html?: string;                     // small; blocks parsed at assembly
}

interface ConversionJob {
  bookId: string;
  kind: 'pdf-vision';
  status: 'estimating' | 'running' | 'paused' | 'done' | 'cancelled' | 'error';
  model: string;                     // 'deepseek-flash'
  promptVersion: string;             // 'pdf-convert@1'
  pages: PageState[];                // persisted after every page
  usageTotal: TokenUsage;
  estimate?: {
    pages: number; estInputTokens: number; estOutputTokens: number;
    estCostUsdPeak: number; estCostUsdOffPeak: number;
  };
  createdAt: number;
  updatedAt: number;
}
```

### 4.4 Reader state

```ts
interface BookProgress {
  bookId: string;
  full:  { sectionId: string; blockId: string; pageInSection: number } | null;
  brief: { sectionId: string; blockId: string; pageInSection: number } | null;
  updatedAt: number;
}

interface ReaderPrefs {
  theme: 'paper' | 'sepia' | 'night';
  font: 'literata' | 'source-serif' | 'inter';
  fontSizePx: number;                // 15..28
  lineHeight: number;                // 1.3..1.9
  marginPx: number;                  // 16..48
  justify: boolean;
  hyphenate: boolean;
  turnStyle: 'flip' | 'slide' | 'instant';
}

// Session-only, per open book (not persisted):
type DictBase = { rawWord: string; word: string; anchor: WordRect; sentence: string };
type DictState = DictBase & (
  | { phase: 'loading' }
  | { phase: 'found'; matched: string; senses: [pos: string, definition: string][] }
  | { phase: 'miss' }
  | { phase: 'ai-loading' }
  | { phase: 'ai-found'; entry: AiWordEntry; cached: boolean }
  | { phase: 'ai-error'; message: string }
);
```

> `DictState` lives only in the open reader; closing the card, turning the page, switching view, opening a sheet or leaving the reader discards it. Built-in lookups are instant once `en-my.json` is loaded; AI entries survive reloads in IndexedDB `dictionary`. There is no persistent "dictionary mode" or per-word state left behind on the page.

### 4.5 IndexedDB schema (`reflow`, version 3)

Implemented stores (plain key-value; no secondary indexes needed at this scale):

| Store | Key | Value | Notes |
|-------|-----|-------|-------|
| `books` | `id` | `BookRecord` (`{ id, meta, doc: BookDoc, … }`) | Shelf listing + reader source; seeded with the demo book |
| `briefs` | `bookId` | `Record<sectionId, ChapterBrief>` | Chapter briefs per book; written as each chapter completes |
| `dictionary` | `ai:<word>` | `AiWordEntry` | DeepSeek word-lookup cache shared across books, never re-charged (added in v3) |

Planned / stretch stores (not in the prototype yet): `originals` (original PDF/EPUB blob for page peek), `assets` (cover thumbnails, images, snapshot pages), `jobs` (per-page conversion checkpoint → resume after reload), `progress`, `settings`. Today per-book reading progress lives in `localStorage` (`reflow.progress.<bookId>`), and conversion jobs live in memory.

**`localStorage`:** `reflow.apiKey` (or `reflow.apiKey.session`), `reflow.baseUrl`, `reflow.theme`, `reflow.readerPrefs`, `reflow.demoProgress`, `reflow.progress.<bookId>`. Nothing else.

---

## 5. Module map

```
src/
  main.tsx, App.tsx            screen state: gate → shelf → reader; theme + balance orchestration
  config.ts                    constants: defaults, storage keys, AI mode (mock | real), themes
  ai/
    chat.ts                    shared DeepSeek chat-completions client (text / vision / json, abort → AbortError)
    deepseek.ts                balance adapter + AiError taxonomy + describeAiError()
    client.ts                  fetchBalance() facade → mock or real based on AI_MODE
    mock.ts                    demo backend (any key passes; sk-invalid / sk-zero)
  book/types.ts                BookDoc / Section / Block / BookRecord contract
  library/
    db.ts                      IndexedDB `reflow` v3: books, briefs, dictionary
    books.ts, progress.ts, briefs.ts
  import/epub.ts               on-device EPUB parser (fflate, OPF/spine/nav/NCX, XHTML → blocks, cover)
  convert/
    pdfjs.ts                   pdf.js wrapper: outline, per-page text, page render
    prompt.ts                  `pdf-convert@1` prompts
    vision.ts                  one Vision page call
    html.ts                    HTML-subset parser → Block[]
    assemble.ts                chapters (outline → model hints → auto parts), front-matter skip
    engine.ts                  job queue (concurrency 3), retries, per-page local fallback, cancel
    estimate.ts                cost / time estimate
  summary/
    prompt.ts                  `chapter-summary@1` prompt
    engine.ts                  per-chapter queue, quote grounding, repair retry, cache write
    briefDoc.ts                ChapterBrief[] → synthetic BookDoc "Briefs edition"
    types.ts
  dictionary/
    dictionary.ts              built-in EN→MY lookup: lazy load JSON, normalise, irregular + suffix fallbacks
    hitTest.ts                 caret APIs → word under a point, its Range rect and sentence context
    aiWord.ts                  optional DeepSeek word lookup + IndexedDB `dictionary` cache
  reader/
    Reader.tsx                 pagination, 3D flip, long-press dictionary, TOC, Aa, Summarise, Briefs
    DictionaryPopover.tsx      anchored word card (loading / found / miss / DeepSeek states)
    paginator.ts               CSS multicol measuring + page maps
    prefs.ts                   fonts, limits, localStorage prefs
  shelf/Shelf.tsx              library shelf, EPUB import, PDF confirm/progress, Settings screen
  onboarding/Gate.tsx          hard-gate "Connect DeepSeek" screen
  ui/                          Logo, Icons, Switch
  lib/                         storage helpers (key / base URL / theme), image downscale
  demo/                        artOfWar.json fixture + demo book builder
  styles/                      tokens.css · themes.css · typography.css · index.css
scripts/
  build-dictionary.mjs         Ornagai V2 SQL dump (Zawgyi) → public/dictionary/en-my.json (Unicode)
public/
  dictionary/                  en-my.json (23,005 headwords) + LICENSE.txt (Ornagai MIT) + README.md
  favicon.svg, icons/          Turning Leaf mark + PWA icons
evals/                         planned: conversion + summary eval scripts
```

---

## 6. Pipelines

### 6.1 First-run gate (hard)

1. App boots → check `reflow.apiKey` exists and is non-empty.
2. If missing → `Gate.tsx` full-screen: explain (2 lines), key input (password-style with reveal), link to `https://platform.deepseek.com`, **Test & continue** button. No skip.
3. **Test** = `GET {baseUrl}/user/balance` with `Authorization: Bearer <key>`.
   - `200` → show remaining balance, store key in `localStorage`, enter shelf.
   - `401` → "That key isn't valid." Stay.
   - `402`/zero balance → allow entering (balance can be topped up) but surface a warning banner on the shelf.
   - network/CORS error → "Couldn't reach DeepSeek. Check connection or base URL." Stay.
4. Settings → Account: masked key, balance, change key, delete key (returns to gate), base URL override, model (default `deepseek-flash`).

`session only` option: key kept in memory only (`sessionStorage` not used); app returns to gate on reload.

### 6.2 PDF → BookDoc (AI-assisted, default)

```
File → sha-256 → cache check (same hash already converted? → open book)
  → store original blob (if space allows)
  → pdf.js (worker): pageCount, outline, metadata, per-page line text (local fallback + ground truth)
  → estimate sheet → user confirms
  → job = { pages: [pending × N] } persisted
  → queue (concurrency 5):
       for each pending page:
         renderPage(page) → JPEG (long side ≈ 1600px, quality 0.82)
         crops = localWords(page) > 450 ? 2 : 1      // dense text → top/bottom halves, ~8% overlap
         POST /chat/completions (deepseek-flash, thinking disabled, temperature 0,
                                 response_format json_object, max_tokens 4096)
         validate JSON with Zod → repair retry once on blank/invalid
         sanitize html (DOMPurify allowlist) → Block[]
         quality checks → PageState persisted (status, usage, wordRatio)
  → assemble: pages → Section[] (chapter map) → BookDoc → books + assets
  → delete page payloads from job; show book on shelf
```

**Per-page request**

```jsonc
POST https://api.deepseek.com/chat/completions
{
  "model": "deepseek-flash",
  "thinking": { "type": "disabled" },        // top-level body param (OpenAI format)
  "temperature": 0,
  "max_tokens": 4096,
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": "<conversion system prompt: contains the word 'json' + example>" },
    { "role": "user", "content": [
        { "type": "text", "text": "Transcribe page 42 of 312. Return json." },
        { "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,...", "detail": "original" } }
        // crops === 2 → second image_url with the bottom half, plus instruction text
    ]}
  ]
}
```

**Response JSON schema (Zod `ConversionPageResult`)**

```ts
{
  pageType: 'text' | 'chapter-start' | 'blank' | 'image' | 'toc' | 'front-matter';
  chapterTitle: string | null;
  html: string;                 // sanitised → Block[]
}
```

**DeepSeek limits that drive the design (docs, 2026)**

| Limit | Value | Design consequence |
|-------|-------|--------------------|
| Vision support | `deepseek-flash` only (`deepseek-v4-pro` no vision) | one model for conversion + summary |
| Image resizing | ~1300×1300 px total pixel budget → max **1024 tokens/image** | dense small-print pages lose detail → optional half-page crops (2 images per request) |
| `detail: "low"` | downscale to 512×512 | never used for book pages |
| Max images/request | 600; body ≤ 48 MiB; dim ≤ 8192 px (4096 if ≥ 15 images) | batching possible but default is 1 page/request for failure isolation |
| Context | 1M tokens; max output 384K | a whole chapter fits one summary call; no chunking in MVP |
| Thinking mode | ON by default (`effort: high`); disable with `{"thinking":{"type":"disabled"}}` | always disabled for conversion and chapter briefs |
| JSON mode | `json_object` only (valid JSON, not schema); may return blank `content` | prompt must include "json" + example; Zod + one repair retry; blank → retry |
| Context caching | automatic; cache-hit input $0.003–0.006/M | long identical system prompts across pages/chapters hit cache |
| Content safety | images reviewed; refusals possible | refused page → `fallback` via local text; if no local text → page snapshot image block |
| CORS | browser calls work (origin echoed; allows `authorization, content-type`) — undocumented | keep editable base URL override in Settings |

**Pricing used for estimates** (per 1M tokens, `deepseek-flash`): input cache-miss $0.15 off-peak / $0.30 peak; output $0.60 / $1.20; cache-hit input $0.003 / $0.006. Peak = 01:00–04:00 and 06:00–10:00 UTC, Mon–Fri; everything else off-peak.

**Estimate heuristics**

- Input per page: 1,024 image tokens + ~600 system/user text tokens (+1,024 if 2 crops).
- Output per page: ~1.1 tokens per word of local text (or ~350 words/page when scanned) capped at 4,096.
- Summary per chapter: `charCount/4` input + ~450 output.

**Quality gates (per page, at parse time)**

| Condition | Outcome |
|-----------|---------|
| blank page (local ≈ 0 words, model `blank` or empty html) | `skipped` |
| output words / local words < 0.6 (text-native PDF) | status `done` + `warning: low-fidelity` (offer "re-convert with 2 crops") |
| html fails schema or sanitises to empty while local has text | retry once, then `fallback` (local reflow for that page) |
| model `pageType: "image"` or vision refused and local empty | `fallback` with rasterised page snapshot as an `image` block |
| 401 / 402 | abort whole job, show actionable error |
| 429 / 5xx / timeout (90 s) | retry ×3 with exponential backoff + jitter, then `failed` (retryable) |
| offline / tab hidden | pause queue; resume on reconnect/visible |

**Chapter assembly (`assemble.ts`)**

1. **Outline:** resolve `pdf.getOutline()` destinations to 0-based page indices → one `Section` per top-level entry (`origin: 'outline'`, `pageStart`).
2. **Model hints:** if no outline, use pages with `pageType === 'chapter-start'` and a `chapterTitle` (`origin: 'model'`).
3. **Auto-part:** if fewer than 2 boundaries found → split every 10 pages into `Part 1..N` (`origin: 'auto-part'`) + `Warning(no-chapters)`.
4. Assign each page's blocks to the section covering its page; strip a leading heading that merely repeats the section title; compute `words`/`charCount`.
5. Prepend a synthetic opener heading when the section has no leading heading.
6. Block IDs `${sectionIndex}:${blockIndex}`; build `BookDoc`; compute cover (render page 1, 320 px JPEG).

**Fallback local reflow (used only for failed pages):** group `pdf.js` text items into lines by baseline (tolerance ≈ 0.5 × font height), sort by x, classify headers/footers by repetition across pages and page-number regex, detect two-column layouts by x-gap clustering, merge lines into paragraphs using vertical gaps + trailing punctuation + de-hyphenation, and map font-size clusters to headings.

**Job UX**

- Estimate sheet before start; progress card on the shelf and in the reader (`Converting page 42 / 312 · ~4 min left`), cancel, retry failed pages.
- Per-book details: tokens used, estimated cost, warnings list (tap a warning → jumps to the page; "View original page" available).
- Screen Wake Lock requested while a job runs and the tab is visible.

### 6.3 EPUB → BookDoc (local, no AI)

```
File (.epub) → fflate.unzip
  → if META-INF/encryption.xml exists → refuse: "This EPUB is DRM-protected."
  → META-INF/container.xml → rootfile (OPF path)
  → OPF: dc:title, dc:creator, dc:language, manifest, spine
  → nav (properties="nav") or NCX → spine item → title map
  → for each spine item (XHTML):
        DOMParser (text/html) → walk body:
          h1–h6 → heading, p → paragraph, ul/ol/li → listItem,
          blockquote → quote, hr → divider, img → asset (zip entry → Blob)
          loose text in div/span → accumulate into paragraphs
        sanitize → Block[]
  → cover: manifest properties="cover-image" / meta name="cover" → asset
  → BookDoc (sections = spine items; origin: 'spine')
```

- Typically instant (< 2 s for a 50 MB EPUB); zero tokens.
- Unknown/obfuscated fonts are ignored; CSS from the EPUB is **not** imported (reader typography owns styling).

### 6.4 Reader

**Screen state**

```
Reader
 ├─ view: 'full' | 'brief'
 ├─ section index + page index in section
 ├─ chrome visible?
 ├─ sheet: null | 'toc' | 'typography' | 'summarise'
 ├─ dict: DictState | null           // long-press word lookup (§6.7)
 └─ flip: idle | dragging(progress) | animating(target)
```

**Pagination (`paginator.ts`)**

1. Measure container: hidden element sized exactly to the page area (`W × H`), same fonts/styles as the visible reader, CSS multi-column:
   ```css
   .measure { height: Hpx; width: Wpx; column-width: Wpx; column-gap: Gpx; column-fill: auto; }
   ```
   `G` = 2 × horizontal margin (≈ 48 px). `pages = max(1, round((el.scrollWidth + G) / (W + G)))`.
2. Rendering a page = translate the same column container: `translateX(-(page * (W + G))px)` inside an `overflow: hidden` window of width `W`.
3. CSS guards inside content: `h1,h2,h3 { break-after: avoid }`, `figure, blockquote, pre { break-inside: avoid }`, `p { orphans: 2; widows: 2 }`, images `max-width:100%; max-height:70%`.
4. Page map cache: `Map<layoutKey, pageCount>` where `layoutKey = sectionId|font|size|lineHeight|margin|justify|hyphenate|W×H`.
5. Re-pagination on prefs/viewport change: record anchor block (`blockId` first visible + its top offset), re-measure, locate anchor's new page, restore.
6. `Page` = `{ index, sectionId, blockIds[] }` derived by document-order scan of block elements' `getBoundingClientRect` against column boundaries (cheap: one pass after layout).
7. **Preload:** when idle (`requestIdleCallback` / `setTimeout 150ms`), paginate next and previous sections so chapter-boundary turns are seamless.
8. Chapter opener: every section's first page begins with an opener header (chapter number, title, rule); if the section already starts with a heading block matching the title, it is styled as the opener instead.

**Page-flip engine (`PageFlip.tsx`)**

Single-page layout (Apple Books on iPhone). The spine is the **left edge** of the viewport.

```
stage (perspective: 1800px; overflow: hidden; touch-action: none)
 ├─ base layer   → the page being revealed (or current page when going back)
 └─ leaf layer   → clip window (W × H, overflow hidden) containing the leaf page content
                   transform-origin: left center; transform: rotateY(var(--flip-angle))
                   box-shadow / fold-gradient overlay opacity = sin(|angle|)
```

- **Forward (p → p+1):** base = page p+1 (static, underneath); leaf = page p at `0° → −180°`. Beyond −90° the leaf is hidden and base is fully visible.
- **Backward (p → p−1):** base = page p (current); leaf = page p−1 starting at `−180° → 0°` on top.
- **Drag:** pointer events with `setPointerCapture`; `progress = clamp(−dx / (0.85 × W), 0, 1)`; `angle = −180° × progress`; all updates via CSS variable in `requestAnimationFrame` (transform/opacity only → composited).
- **Release:** complete if `progress > 0.3` or velocity > 0.5 px/ms toward the target; otherwise spring back. Completion animates remaining angle with WAAPI `element.animate` (`cubic-bezier(.22,.61,.36,1)`, ~260 ms).
- **Shadows:** fold gradient on the leaf's leading edge, gutter gradient on the base layer near the spine — both opacity tied to `sin(θ)`.
- **Content cloning:** the leaf is a clipped clone of the measured column container translated to its page (`aria-hidden`, `inert`), so text layout is identical to the base layer; links/tap zones only live on the base layer.
- **Layers rendered:** current page + neighbour only (2 column containers per direction), memory bounded.
- **Turn styles:** `flip` (above), `slide` (new page slides over with a soft edge shadow — cheaper), `instant`. `prefers-reduced-motion: reduce` forces `slide` unless the user explicitly chose `flip`.
- **Tap zones:** left 32 % = previous, right 32 % = next, centre = toggle chrome. A tap must move < 12 px and finish < 600 ms, so drags never turn into taps.
- **Long-press word lookup:** holding still for ~420 ms opens the dictionary on the word under the finger (§6.7). Moving > 8 px cancels the timer so the same gesture becomes a page drag; releasing after a lookup never triggers a tap; while the card is open a full-screen layer blocks page gestures (a press outside closes it, header/footer stay clickable).
- **Keyboard:** `←/PageUp` previous, `→/PageDown/Space` next, `Esc` closes the dictionary card first, then the open sheet, then the reader; page keys are ignored while the dictionary or a sheet is open.

**Chapter-boundary turns**

Turning past the last page of section *k* loads section *k+1*'s page 0 as the target of the same leaf animation (pre-paginated, so no flash). Progress line and header update mid-flip.

**Chrome (overlays, not layout)**

- Top bar (4 buttons, no dictionary chrome): back to shelf · book title (chapter subtitle) · `✦` Summarise chapters · TOC · `Aa` reading settings.
- Bottom: `Full text | ✦ Briefs` segmented control (shown once any brief exists) · `Chapter 3 · page 4 of 18 · 27 %` + thin progress line. No extra chevrons.
- `Aa` sheet: theme (Paper / Sepia / Night), font, size, line height, margins, justification, hyphenation, page turn style.
- TOC drawer: chapter list (title, page start, brief-ready ✓), current highlighted.
- ⋯ menu: *View original page*, *Book details* (source, pages, tokens used, cost), *Re-convert*, *Remove book*.

**Restore:** progress saved (debounced 300 ms) as `{ sectionId, blockId, pageInSection }` per view (`full` / `brief`); reopening returns to the same page even after a typography change (anchored via blockId).

### 6.5 Summarisation (per chapter)

```
User taps ✦ in reader → sheet:
   · chapters listed with status (not generated / cached / failed)
   · estimate: chapters × tokens → ≈ $X (peak/off-peak)
   · [Summarise N chapters]            (cached chapters are skipped, cost 0)
→ engine: concurrency 3 over uncached sections
   → 1 call per chapter: full section text (1M context), thinking disabled, temperature 0.3,
     response_format json_object, JSON example in prompt
   → Zod validate → repair retry once (feed validation error back)
   → ground.ts: quote must be a normalised substring of the referenced block → else drop quote
   → persist ChapterBrief (keyed cache) → update UI
→ when all sections have a brief → "Summary edition ready" → toggle appears
```

**Chapter brief prompt output (Zod `ChapterBriefResult`)**

```ts
{
  tldr: string;                         // <= 30 words, plain language
  keyPoints: string[];                  // 3..5, <= 20 words each, no fluff
  quote: { text: string; blockId: string } | null;   // exact quote from the chapter
  terms: { term: string; definition: string }[];     // 0..4 only if genuinely useful
}
```

**Guards**

- Chapter text longer than ~180k tokens (rare): split in two halves at a paragraph boundary → map both to bullets → reduce to one brief (same schema).
- Quote grounding runs in `ground.ts`; ungrounded quote → `null`.
- Repair retry: second call includes the Zod error plus the invalid JSON; still invalid → section marked `failed`, retry button per chapter.
- Cache key includes `model + promptVersion + inputHash(sha-256 of section text)` → changing the prompt/model never shows stale briefs; re-runs are free when nothing changed.
- 429 → backoff; offline → pause + resume; cancel leaves finished briefs.

**Summary edition (`briefDoc.ts`)**

`briefToDoc(book, briefs): BookDoc` builds a synthetic document for the flip reader:

```
Section "brief-003" (title = original chapter title):
  heading(1)  "The Habit Loop"
  divider
  paragraph   "14 min read → 1 min"                     (computed)
  paragraph   "TL;DR — …"
  listItem ×  key points
  quote       "…"  +  paragraph "— p. 87"
  paragraph   "Key terms: cue · craving · reward"        (if any)
  paragraph   "→ Read the full chapter"                  (data-jump-section="s-003")
```

- Same paginator, same flip engine, same typography; progress tracked separately under `progress.brief`.
- First page of the summary edition is a generated "Brief cover": book title, one-line *"12 chapters · 47 min of reading → 9 min"*, hint to flip.
- `Read the full chapter` anchors are handled by the reader: switch to `view: 'full'`, jump to `sectionId`, page 0.

### 6.6 Demo book

`public/demo/` ships a public-domain book (*The Art of War*, plus a short preface) as **pre-converted `BookDoc` JSON with assets and pre-baked `ChapterBrief` JSON**. On first successful onboarding (or seeding on empty shelf) the app copies it into IndexedDB with `source: 'demo'`. It makes the flip + summary toggle instantly explorable without spending tokens.

### 6.7 Word dictionary — long-press English → မြန်မာ (built-in + optional DeepSeek fallback)

A reading aid for single words, not paragraph translation. The reader long-presses a word (~420 ms): the word is highlighted in place and a small card opens above it (or below when near the top edge) with the headword, part of speech and up to three Burmese senses. Page layout never changes and the reader chrome keeps its four buttons.

```
Long-press a word (~420 ms, still pointer)
   · word highlight = accent tint + 1 px accent ring at the Range rect
   · card shows shimmer lines while en-my.json loads (first lookup only)
   · built-in hit  → headword, POS chip, 1–3 Burmese senses; base-form hint "→ life" when inflected
   · built-in miss → "Not in the built-in dictionary." + [✦ Translate with DeepSeek] (never automatic)
        tap button → skeleton → base word, POS, 1–3 meanings · note "DeepSeek · AI draft" (+ "· cached")
        error      → message from the shared taxonomy + [Retry]; nothing cached
Move > 8 px before it fires → timer cancelled, the gesture becomes a normal page drag/flip
Release after it fires       → swallowed (no tap / page turn)
Close: × button · press outside · Esc · page turn · view switch · opening a sheet
```

**Hit testing (`dictionary/hitTest.ts`)**

- Resolve the text node and offset under the viewport point with `document.caretPositionFromPoint` (Firefox / newer Chromium) and fall back to `document.caretRangeFromPoint` (Chromium / WebKit). Reject anything outside the page column, inside a button/link, or on non-Latin text.
- Expand to a Latin-script word with `/\p{Script=Latin}[\p{Script=Latin}'’-]*/gu` (covers names like `Tzŭ` and contractions like `one’s`), measure it with a `Range` for the highlight rect, and capture the surrounding sentence (≤ 320 chars) as context for the AI fallback.
- The card is placed from that rect with `position: fixed`, clamped to the viewport (12 px side margins, 64 px top clearance for the header) and centred on the word; `useLayoutEffect` re-measures whenever the phase changes.

**Built-in dictionary (`dictionary/dictionary.ts`, `public/dictionary/en-my.json`)**

- Data: Ornagai V2 English–Myanmar dictionary sample database (MIT © 2010 Htain Lin Shwe) → **23,005 headwords / 27,081 senses**, median gloss ≈ 18 chars. Attribution and change list ship in `public/dictionary/LICENSE.txt`.
- Build-time transform (`scripts/build-dictionary.mjs`, devDependency `rabbit-node`): parse `dblist` rows from the SQL dump → keep single-word English headwords → Zawgyi → Unicode conversion → tidy spaces around Myanmar combining marks → cap at 170 chars → keep base-form rows before inflected rows, at most 3 senses → sorted UTF-8 JSON (≈ 2.9 MB, one JSON object, `O(1)` lookup).
- Runtime: fetched once from `${BASE_URL}dictionary/en-my.json` on first lookup (cached in memory; precached by the service worker so it works offline). On *Art of War* the exact-headword lookup covers ≈ 93 % of word tokens.
- Fallback order for a tapped word (`lookupWord`): exact headword → irregular map (`taken → take`, `children → child`, `went → go`, `better → good`, …) → possessive `'s` → spelling variants (`harbour ↔ harbor`, `realise ↔ realize`) → plurals / `-ed` / `-ing` / `-ly` / comparatives (`deliberations → deliberation`). The card shows the tapped word with `→ matched` when a fallback hit.
- No network call is ever made for a built-in hit.

**Popover display (`reader/DictionaryPopover.tsx`)**

- `--surface` card, 1 px `--rule` border, 2 px `--accent` left rule, 14 px radius, `--shadow-lg`, 320 px max width, 12 px/14 px padding + 32 px close button; `z-index: 30` above the outside-press layer (z 15) and header/footer (z 20).
- Headword in Literata 600, 19 px; POS as a small `--accent-soft` chip; definitions in Noto Sans Myanmar, 15 px, line-height 1.95 (`--lh-myanmar`), `lang="my"`, no hyphenation; the senses list scrolls at `min(44dvh, 280px)` so three long glosses cannot overflow the screen.
- Reading themes drive all colours (Paper / Sepia / Night). Highlight = `color-mix(accent 22%, transparent)` + 1 px accent ring; no layout boxes are inserted into the text.
- Miss state: muted line + primary small button `✦ Translate with DeepSeek`. AI results carry an 11 px note `DeepSeek · AI draft`, plus `· cached` when served from IndexedDB. Errors reuse `describeAiError()` and offer `Retry`.
- Demo mode (`VITE_AI_MODE=mock`): the DeepSeek button returns a labelled local sample after ~480 ms, makes no request and is not cached.

**DeepSeek fallback (`dictionary/aiWord.ts`, `deepseek-flash`)**

```jsonc
POST https://api.deepseek.com/chat/completions
{
  "model": "deepseek-flash",
  "thinking": { "type": "disabled" },
  "temperature": 0.1,
  "max_tokens": 220,
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": "You are a concise English-to-Burmese dictionary. … return one json object with word, pos, meanings (1–3 short Burmese meanings in Unicode Myanmar script, best fit for the sentence first) …" },
    { "role": "user",   "content": "Word: \"small\"\nSentence: \"Earth comprises distances, great and small; danger and security; …\"" }
  ]
}
```

- Response: `{ word, pos, meanings[] }`; `parseJsonObject` → enforce 1–3 non-empty meanings, sanitise POS (≤ 12 chars), fall back to the tapped word; zero meanings → `bad_response` error ("DeepSeek returned no meanings for this word. Try again.").
- Cache: IndexedDB `dictionary`, key `ai:<lowercased word>`. Checked after a built-in miss, so a previously looked-up word opens instantly with `· cached` and never calls DeepSeek again. Failures are not cached.
- Cost: ~40–80 input tokens + ≤ 220 output tokens per lookup — a tiny fraction of a cent, spent only when the reader explicitly taps the button.
- Errors reuse the shared taxonomy in `ai/chat.ts` / `ai/deepseek.ts`: 401 → "That key isn't valid…", 402 → "This key has no remaining balance…", 429 → rate-limit message, 5xx → "DeepSeek is having trouble…", plus their own network / timeout / bad-json messages, each with `Retry`.

**Quality & privacy stance**

- Built-in glosses are reference data from a 2010-era dictionary: terse, occasionally dated, converted from Zawgyi at build time; the source and changes are documented.
- DeepSeek lookups are labelled AI drafts and receive only the single word + its sentence — never the page, chapter or book.
- No persistent dictionary mode, no automatic AI calls, no saved-word list in this milestone.

---

## 7. DeepSeek adapter (`ai/deepseek.ts`)

```ts
interface DeepSeekConfig { apiKey: string; baseUrl: string; model: 'deepseek-flash' }

chat(req: {
  messages: ChatMessage[];                 // supports image_url content parts
  json?: boolean;                          // → response_format: { type: 'json_object' }
  thinking?: 'enabled' | 'disabled';       // default 'disabled' in this app
  temperature?: number;                    // ignored by API in thinking mode
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<{ content: string; finishReason: string; usage: TokenUsage }>

balance(): Promise<{ available: boolean; balanceUsd?: number; currency?: string }>
```

- **Base URL:** default `https://api.deepseek.com`; requests go to `${baseUrl}/chat/completions` and `${baseUrl}/user/balance`.
- **Request body:** `{ model, messages, thinking: { type }, temperature, max_tokens, response_format? }` (`thinking` is a top-level field in the OpenAI-format body — `extra_body` in the official SDK).
- **Streaming:** not used in MVP (one-shot JSON responses); summaries render when a chapter completes.
- **Timeouts:** conversion 90 s, summary 120 s, word lookup 30 s, balance 10 s (AbortController).
- **Retry policy:** 429 / 5xx / network → up to 3 attempts, exponential backoff 1 s → 2 s → 4 s + jitter, honour `Retry-After` if present. 4xx (401/400/422) → no retry.
- **Error taxonomy → UX messages:** `401 invalid_key`, `402 insufficient_balance`, `429 rate_limited`, `5xx provider_down`, `timeout`, `network_offline`, `cors_or_base_url`, `bad_json` (blank or unparseable), `schema_invalid`, `refused`.
- **Token accounting:** accumulate `usage` per request into job / brief records; `usage.ts` converts to cost using the pricing table + current peak window.
- **Security:** key never logged; requests only to the configured base URL; CSP `connect-src` limited to self + DeepSeek.

---

## 8. PWA, storage & performance

**Manifest & shell**

- `display: standalone`, `orientation: portrait-primary` (rotation still works), `theme_color` follows the active theme.
- Precache: app shell, UI/reading fonts (incl. Noto Sans Myanmar), pdf.js worker/chunks, icons, demo book, and the built-in dictionary JSON (`public/dictionary/en-my.json`, ≈ 2.9 MB, lazy-fetched on first lookup and precached so lookups work offline). **Never cache** DeepSeek POSTs; network-only for API.
- `start_url`/`scope` derived from `BASE_URL`; `navigateFallback` for the single-page shell.
- iOS: `viewport-fit=cover`, safe-area insets in the reader chrome, `apple-mobile-web-app-capable`, `apple-touch-icon`.
- `overscroll-behavior: none` on the reader stage; `touch-action: none` on the page stage during flips.

**Storage**

- Call `navigator.storage.persist()` on first book added (explain why in a one-time toast).
- Settings → Storage: `navigator.storage.estimate()` usage bar, per-book sizes, "Remove original files (keeps converted books)", "Delete all local data" (double confirm → clears IndexedDB + localStorage → back to gate).
- If keeping the original blob would push usage past ~80 % of quota → skip storing it and add `Warning`-free note in Book details ("Original not kept — page peek unavailable").
- Concurrency safety: job state is the checkpoint — reloading mid-conversion resumes from the first `pending` page; `converting` pages reset to `pending`.

**Performance budgets**

- Reader interaction: 60 fps flips; only transform/opacity animated; pages per chapter rendered lazily (current + neighbours).
- PDF render: offscreen canvas in a worker-owned pipeline; JPEG ≤ ~250 KB per page image; images are not stored after conversion (except snapshot fallback blocks).
- Initial JS ≤ 250 KB gzip (pdf.js worker and epub code are lazy-loaded: `import()` on demand).
- Fonts: woff2 subset, `font-display: swap`, preload only the active reading font; measure after `document.fonts.ready`.

---

## 9. Design language — "Ink & Paper"

**Logo:** *Turning Leaf* — one paper page with a curling corner inside a rounded ink-blue tile. Assets in `design-system/logo/` (`turning-leaf.svg`, mono, maskable, lockup). Lockup = mark + **Reflow** in Literata 600; clear space 25 % of tile; min 16 px.

**Colour themes** (the whole app follows the active theme):

| Token | Paper (default) | Sepia | Night |
|-------|-----------------|-------|-------|
| `--bg` | `#F7F8FA` | `#F5EFE1` | `#0F1216` |
| `--surface` | `#FFFFFF` | `#FCF8EE` | `#171B21` |
| `--surface-2` | `#EEF1F5` | `#ECE4D0` | `#212730` |
| `--ink` | `#14181D` | `#2E2619` | `#E6EAF0` |
| `--ink-muted` | `#5F6B78` | `#6F6250` | `#94A0AE` |
| `--rule` | `#E1E6EC` | `#DDD2B8` | `#2A313B` |
| `--accent` | `#2F5D8A` | `#28527A` | `#7FAAD6` |
| `--accent-ink` | `#FFFFFF` | `#FFFFFF` | `#0B1622` |
| `--accent-soft` | `color-mix(accent 10%, bg)` | same | `color-mix(accent 16%, bg)` |
| `--shadow-color` | `rgba(20,32,48,.14)` | `rgba(60,45,25,.15)` | `rgba(0,0,0,.5)` |

**Semantic:** success `#2E7D5B` / `#4FB58A` (Night) · warning `#A86A1F` / `#D9A04C` · error `#B3261E` / `#F0736A` · info `#3B7C8C` / `#6FB3C2`.

- **Type:** UI Inter (system fallback); reading **Literata** default, Source Serif 4 + Inter alternates; **Burmese** Noto Sans Myanmar (self-hosted variable font, bundled). UI scale `12/13/15/17/20/25/31/39`; reader sliders size 15–28 px (default 18), line-height 1.3–1.9 (default 1.6), margins 16–48 px (24), measure ≤ 36 em. Burmese glosses: `--font-myanmar`, `--lh-myanmar: 1.95`, no hyphenation / justification / drop caps.
- **Radius:** `4 / 8 / 12 / 16 / 24 / full`. **Spacing:** 8 pt grid `4…96`. **Shadows:** cool-tinted `--shadow-color`; `shadow-cover`, `shadow-sheet`, hairline bars; the reader stage has no shadow except flip fold/gutter gradients.
- **Motion:** chrome fades 250 ms; sheets slide 300 ms `cubic-bezier(.22,.61,.36,1)`; flip follows the finger (`flip-complete 260 ms`); `prefers-reduced-motion` respected everywhere.
- **Iconography:** minimal line icons; `✦` denotes AI actions; DeepSeek dictionary entries carry the `DeepSeek · AI draft` note.
- **Component inventory & live samples:** `design-system/design-preview.html` (Brand, Foundations, Type, Rhythm, Components, Screens, Sheets, Brief page, word dictionary card).

---

## 10. Privacy & security

| Statement | Enforcement |
|-----------|-------------|
| Books, converted docs, summaries, progress stay on the device | IndexedDB/localStorage only; no fetch except DeepSeek; CSP `connect-src 'self' https://api.deepseek.com` |
| Key goes nowhere except DeepSeek | Same CSP + no logging + only read to build `Authorization` header |
| PDF pages/text are sent to DeepSeek for conversion (PDF only) and summary (on tap); a missing word sends only that word + its sentence when the reader taps Translate with DeepSeek | Explicit estimate sheet + copy in UI; conversion, summary and the explicit word fallback are the only outgoing payloads; built-in dictionary lookups never touch the network |
| No tracking | No analytics or third-party scripts; self-hosted fonts |
| Untrusted HTML never rendered raw | DOMPurify allowlist on model HTML and EPUB XHTML; reader renders React elements from `Block[]` |
| Repo contains only public-domain demo content | Demo book + pre-computed briefs committed as JSON |

Key-storage note: `localStorage` is readable by any script on the origin; the app ships no third-party scripts, and "session only" keeps the key in memory. Documented in the onboarding copy.

---

## 11. Evals (`evals/`)

Run with `DEEPSEEK_API_KEY=... npx tsx evals/<script>.ts`; results committed to `evals/results/*.md` and summarised in the README.

**Conversion eval**

| Metric | Method |
|--------|--------|
| Word ratio | vision output words / pdf.js words per page (text-native PDFs) |
| CER / WER | normalised character/word edit distance vs pdf.js text (text PDFs) or hand transcript (scanned samples) |
| Failure / fallback / refusal rate | share of pages not `done` |
| Fidelity: full page vs 2 crops | same pages converted both ways → CER/word ratio comparison |
| Latency & cost | ms/page, tokens/page, $/page (peak & off-peak) |
| Fixtures | 6 PDFs: fiction book, non-fiction with footnotes, two-column paper, scanned chapter, image-heavy/illustrated page, TOC + front matter |

**Summary eval**

| Metric | Method |
|--------|--------|
| Schema validity | % valid on first pass / after repair |
| Quote groundedness | % briefs whose quote verifies as an exact source substring |
| Key-point coverage | share of reference summary points covered (LLM-as-judge rubric, 1–5) |
| Faithfulness | claim-by-claim support check (LLM-as-judge) → % unsupported claims |
| Compression | source words → brief words / reading minutes saved |
| Variants | prompt v1 vs v2; thinking disabled vs enabled (chapter briefs); `deepseek-flash` only in MVP |

Golden books: public-domain texts (e.g. *The Yellow Wallpaper*, *The Art of War*, *The Metamorphosis*) with hand-written reference briefs.

**Word-lookup fallback eval (planned, `evals/dictionary.eval.ts`) — automated only**

| Metric | Method |
|--------|--------|
| JSON validity | % of fallback lookups returning `{ word, pos, meanings }` on first pass / after retry |
| Myanmar-script ratio | share of letters in the Myanmar Unicode block (pass ≥ 85 %) |
| Meaning count & length | 1–3 non-empty meanings, each a short gloss (flag > 60 chars) |
| Base-form accuracy | returned `word` matches the expected lemma for a fixture of inflected / rare words |
| Back-translation sanity (optional) | LLM translates the Burmese glosses back to English → similarity vs the word's dictionary sense |
| Cost & latency | tokens and ms per lookup, $ per 100 lookups |
| Fixtures | ~30 missing / uncommon words in sentence context, including names and archaic spellings |

---

## 12. Roadmap (evenings)

| Evening | Ship | Exit check |
|---------|------|------------|
| 1 | Scaffold Vite + React + TS + Tailwind, tokens, PWA manifest, GitHub Actions deploy; onboarding hard gate (key input → balance test → stored) | Live Pages URL; invalid key blocked, valid key opens shelf |
| 2 | **Conversion spike:** page JPEG from pdf.js → DeepSeek Vision → JSON → Blocks; full-page vs 2-crop test on 5 PDFs; lock prompt/schema | ≥ 4/5 text PDFs transcribe cleanly; scanned page works; latency & $/page recorded |
| 3 | Job engine: queue/concurrency, IndexedDB persistence, resume/cancel/retry, estimate sheet, progress card, fallback local reflow, chapter assembly | Kill tab mid-job → resume completes; assembled BookDoc opens |
| 4 | EPUB import (DRM detect, OPF, spine, nav/NCX, XHTML→Blocks, cover) + shelf/library (covers, persistence, delete, storage meter) | A 50 MB EPUB is on the shelf in < 5 s; shelf survives reload |
| 5 | Paginator + reader basics: instant turns, tap zones, TOC, progress line, typography/themes, restore | Demo BookDoc reads well on a real phone, portrait |
| 6 | **PageFlip engine** (drag-follow, spring, shadows, backward, chapter boundaries) + page-turn setting + chapter openers | Smooth flip on a mid-range phone; reduced-motion falls back |
| 7 | Summariser: key sheet/estimate (in-reader), per-chapter queue, Zod + repair, quote grounding, cache/resume | Whole demo book summarised; reload → cached, $0 |
| 8 | Summary edition (`briefDoc`), `Full ⟷ Summaries` toggle, jump-to-chapter, brief cover, pre-baked demo briefs | Demo book toggles both ways with no API calls |
| 9 | **Word dictionary:** Ornagai V2 build script (Zawgyi → Unicode), lazy-loaded JSON + SW precache, caret hit-test, long-press detection, inflection fallbacks, popover card | Long-press any word in Full text and Briefs → Burmese gloss with highlight, no reflow, normal tap/drag/keyboard unchanged |
| 10 | **DeepSeek word fallback:** optional one-tap lookup with sentence context, JSON validation, IndexedDB cache, error + retry, demo-mode sample, mini dictionary eval | Missing word → Translate with DeepSeek → labelled result cached across reloads; Retry recovers from a provider error |
| 11 | Evals: conversion + summary scripts, run fixtures, iterate prompts, results tables | `evals/results/` filled; prompts bumped if needed |
| 12–13 | Real-phone beta fixes, README + diagrams, build-log post; stretch: EPUB export, highlights, book-level brief | 5 testers complete onboarding → convert → flip → summarise → look up a word |

---

## 13. Risks & mitigations

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| Vision fidelity at ~1.3 MP garbles dense small print | Medium | Half-page crops when >450 words/page; word-ratio warning + "Re-convert with 2 crops"; original-page peek |
| Model paraphrases / invents text | Low–Med | "Transcribe only" prompt, temperature 0, word-ratio checks, CER eval |
| Content-safety refusal or blank JSON on some pages | Medium | Per-page retry → `fallback` (local text) or page snapshot |
| 300-page conversion takes minutes and tab sleeps | Medium | Screen Wake Lock, per-page checkpoints, resume, "you can close and come back" copy |
| DeepSeek changes CORS policy (undocumented behavior) | Low | Editable base URL (user proxy) in Settings; adapter is a single module |
| Cost surprise | Low | Estimate sheet, default 1 page/request, cache hits, per-book cost display |
| Hard gate + prepaid DeepSeek account blocks first-time friends | Known trade-off | Clear gate copy, link to platform, balance shown, demo book ready right after entry |
| iOS PWA storage eviction | Medium | `storage.persist()`, storage meter, originals droppable, export stretch |
| Pagination edge cases (wide tables, images, footnotes) | Medium | CSS guards (`break-inside`, `orphans/widows`), max-width images, fixture tests |
| Built-in dictionary misses inflected or uncommon words (~5–10 % of tokens) | Medium | Irregular + suffix + spelling-variant fallbacks show the matched base form; missing words offer the optional DeepSeek lookup; coverage quantified against demo text |
| Dictionary data licence / attribution | Low | Ornagai V2 is MIT; copyright + licence text shipped in `public/dictionary/LICENSE.txt`; build script committed; data reduced to short glosses |
| Zawgyi → Unicode conversion artifacts or stray spaces | Medium | One-time build-time conversion with rabbit-node, regex cleanup around combining marks, verified in Noto Sans Myanmar in the popover |
| 2010-era glosses feel terse or dated | Medium | Popover is a quick gloss, not a scholarly dictionary; source and changes documented; AI fallback only on request |
| Long-press triggers accidentally during slow drags / page flips, or the release click closes the card | Medium | > 8 px movement cancels the timer; release after firing is swallowed; outside-press layer closes on `pointerdown`, so the synthetic click after release cannot dismiss the card |
| 2.9 MB dictionary JSON inflates the precache | Low | Single lazy fetch on first lookup, plain-object O(1) lookup, precached for offline use, within the 4 MB per-file precache limit |
| AI word gloss quality (no human reviewer) | Low–Med | Labelled "DeepSeek · AI draft"; sentence context sent; cached per word; only runs on an explicit tap; automated eval planned |
| Myanmar script renders poorly (stacked glyphs, line breaks) | Medium | Self-hosted Noto Sans Myanmar, `lang="my"`, line-height 1.95, no hyphenation; test iOS Safari + Android Chrome |

---

## 14. Stretch backlog

- `BookDoc → .epub` export (fflate zip: `mimetype` stored, `container.xml`, OPF 3, nav, chapter XHTML, CSS, cover) + download button.
- Highlights & notes (selection toolbar in reader → IndexedDB → export markdown).
- Whole-book brief page (reduce over chapter TL;DRs, thinking enabled).
- "Ask this chapter" (chapter-scoped Q&A with block citations).
- Re-convert single section with 2 crops / re-run failed pages from Book details.
- TTS read-aloud (Web Speech API), auto-night theme, two-page spread on tablets.
- Local deterministic conversion as an optional zero-cost mode for clean text PDFs.
- Dictionary upgrades: saved words / lookup history, pronunciation and example sentences, frequency-ranked common-word ordering, phrase / idiom and selection lookup, other target languages, Zawgyi input detection.

---

## 15. Appendix — prompt drafts (v1)

### 15.1 PDF page → HTML (`pdf-convert@1`)

**System**

```text
You are a precise book-page transcriber. You receive an image of one printed book page (or two vertical halves of one page, top first) and return a single json object. Output only json.

Rules:
- Transcribe the visible text exactly, in reading order. Never summarise, paraphrase, translate, modernise or explain.
- Use this HTML subset only: <h1>, <h2>, <h3>, <p>, <ul>, <ol>, <li>, <blockquote>, <em>, <strong>, <hr>.
- Headings: use <h1> or <h2> for chapter/section titles, <h3> for sub-headings. Do not invent headings.
- Omit running headers, footers, page numbers and publisher furniture.
- Join lines into paragraphs; remove end-of-line hyphenation; ignore decorative drop caps.
- If a paragraph continues across the two halves, join it.
- Preserve lists (<ul>/<ol>), block quotes and footnote markers as plain text like [1].
- If something is unreadable, write [illegible]; never guess.
- pageType: "chapter-start" if the page opens a chapter (large title), "text" for normal text, "toc" for a table of contents, "front-matter" for title/copyright/dedication pages, "image" if the page is mainly a picture/illustration with no meaningful text, "blank" for empty pages.
- chapterTitle: the chapter title if pageType is "chapter-start", otherwise null.

Example json output:
{"pageType":"text","chapterTitle":null,"html":"<p>First paragraph …</p><h3>A sub-heading</h3><p>More text …</p>"}
```

**User (text part)**

```text
Transcribe page {page} of {pageCount} into json. {crops === 2 ? "The two images are the top half then the bottom half of this single page." : ""}
```

### 15.2 Chapter → brief (`chapter-summary@1`)

**System**

```text
You are a careful study-guide editor. You receive the full text of one book chapter and return a single json object. Output only json. Work in the language of the chapter.

- tldr: <= 30 words, the chapter's single core idea in plain language.
- keyPoints: 3 to 5 items, each <= 20 words, specific and non-redundant, no "the author explains" filler.
- quote: ONE exact sentence copied verbatim from the chapter that captures its main idea, plus the id of the paragraph it came from, shown in the text as [[blockId]]. If no sentence works, return null.
- terms: 0 to 4 genuinely important terms with one-line definitions. Use an empty array if none.
- Do not invent facts or numbers that are not in the chapter.

Example json output:
{"tldr":"…","keyPoints":["…","…","…"],"quote":{"text":"Verbatim sentence.","blockId":"3:17"},"terms":[{"term":"…","definition":"…"}]}
```

**User (text part)**

```text
Chapter: {sectionTitle}

{chapter text where every paragraph is preceded by its marker [[blockId]]}
```

### 15.3 Quote grounding (`summary/ground.ts`)

Normalise both strings (Unicode NFKC, collapse whitespace, case-fold, strip smart-quote differences); the brief's quote is kept only if it is a substring of the block with the claimed `blockId` (or any block in the section when the id is missing — then the id is corrected). Otherwise `quote = null`.

### 15.4 Word → Burmese fallback (`dictionary/aiWord.ts`)

**System**

```text
You are a concise English-to-Burmese dictionary. You receive one English word and the sentence it appears in. Return one json object with:
- word: the base form of the word
- pos: one short part-of-speech tag such as n, v, adj or adv
- meanings: 1 to 3 short Burmese meanings as separate strings, written in Unicode Myanmar script (never Zawgyi), with the meaning that best fits the sentence first
Output only json.
Example: {"word":"light","pos":"n","meanings":["အလင်း","မီး"]}
```

**User**

```text
Word: "{word}"
Sentence: "{sentence}"
```
