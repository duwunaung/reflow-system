# Reflow

Private, local-first ebook reader PWA — DeepSeek-powered PDF → reflowed chapters, a page-flip reader, chapter briefs and tap-to-translate Burmese. Everything runs in the browser on the user's own device; there is no backend.

- **Architecture spec:** [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Design system & brand:** [`design-system/design-preview.html`](design-system/design-preview.html) · logo assets in [`design-system/logo/`](design-system/logo/)
- **Prototype status:** end-to-end prototype — DeepSeek-key gate → local library (IndexedDB) → add a **PDF** (converted page-by-page with DeepSeek Vision) or **EPUB** (parsed on-device) → paginated 3D page-flip reader → per-chapter **Briefs edition** (DeepSeek `chapter-summary@1`, grounded quotes, cached) → **tap-to-translate EN → မြန်မာ**. Demo mode (`VITE_AI_MODE=mock`) runs the whole flow locally without a key; real mode (`VITE_AI_MODE=real`) calls DeepSeek with your own API key.

## Stack

- Vite 8 + React 19 + TypeScript 7
- Tailwind CSS v4 (`@tailwindcss/vite`) with semantic colour utilities mapped to the design tokens (`bg-bg`, `text-ink`, `bg-accent-soft`, …)
- `vite-plugin-pwa` (auto-update service worker, manifest, icons)
- Self-hosted variable fonts via `@fontsource-variable/*` (Inter, Literata, Source Serif 4, Noto Sans Myanmar)
- `pdfjs-dist` (lazy-loaded on first PDF upload) for PDF page rendering + text extraction; `fflate` for EPUB unzip; `idb` for IndexedDB (`reflow` v2: `books`, `briefs`, `translations`)
- No backend, no analytics, no router — GitHub Pages static hosting

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build → dist/
npm run preview    # serve the production build
```

## Demo mode vs real mode

The prototype defaults to **demo mode** (`VITE_AI_MODE=mock`) so you never need a real DeepSeek key or credit while building and sharing the prototype.

| | Demo mode (default) | Real mode (`VITE_AI_MODE=real`) |
|---|---|---|
| Gate | **Demo mode** badge, **Use demo key** button, any key passes | Real `GET {baseUrl}/user/balance` check |
| Balance | Fake `¥20.00` | Your actual DeepSeek balance |
| Network | **No requests at all** | Key + balance call to `api.deepseek.com` |
| PDF conversion | Local sample (first 2 chapters of the demo book, 2 fake chapters) | `deepseek-flash` Vision, one call per page |
| Chapter briefs | Derived locally from chapter text | `deepseek-flash` `chapter-summary@1`, one call per chapter |
| Translation | 11 hand-written Chapter-1 Burmese fixtures + demo notice | `deepseek-flash` `translate-my@1`, one call per tapped paragraph |

**Demo keys you can type on the gate**

- any non-empty value (or press **Use demo key** → `sk-demo-local`) → connected, `¥20.00`
- `sk-invalid` (anything starting with `sk-invalid`) → shows the 401 inline error
- `sk-zero` → connected with an empty balance → shows the top-up warning notice

**Flipping the mode**

```powershell
# local
$env:VITE_AI_MODE = 'real'; npm run dev
$env:VITE_AI_MODE = 'real'; npm run build
```

On GitHub Pages: repo **Settings → Secrets and variables → Actions → Variables** → add `REFLOW_AI_MODE = real`. The workflow reads `vars.REFLOW_AI_MODE || 'mock'`. Unset (or `mock`) keeps the deployed prototype in demo mode.

> The stored key is shared between modes: a `sk-demo-local` key left over from demo mode gets a 401 in real mode → the shelf shows "Balance unavailable / Change key". Disconnect and paste a real key.

## What works right now

1. **Gate (hard gate, first open)** — demo mode: **Demo mode** badge, **Use demo key** button, any key passes (no network). Real mode: paste a DeepSeek key → `Test & continue` calls `GET {baseUrl}/user/balance`; `401` shows an inline error and stays on the gate; success saves the key and opens the shelf. Key lives in `localStorage` (remember) or `sessionStorage` (session-only).
2. **Library shelf** (IndexedDB `reflow` → `books`)
   - Bundled demo book (**The Art of War**, 13 chapters · ~10,400 words) is seeded once; the shelf lists every book with generated cover, source badge, reading progress (percent + chapter)
   - **Add a book** accepts `.pdf` and `.epub`
   - Remove book (× on the cover → confirm sheet) deletes the book, its progress and its briefs; cached translations stay
   - Balance chip + **Settings** icon (sliders) in the header; zero-balance / balance-error notices on the home screen
   - **Settings is its own screen** (back arrow returns to the library): Connection card (masked key, remember state, balance + refresh, endpoint override in real mode, Demo mode / Key valid badge), theme switcher (Paper / Sepia / Night), Disconnect + privacy note. Nothing about the connection is shown on the home shelf.
3. **EPUB import (on-device, no AI)** — `fflate` unzip → DRM check (`META-INF/encryption.xml`) → OPF metadata/spine/manifest → `nav.xhtml` / NCX table of contents → XHTML walked into `paragraph / heading / listItem / quote` blocks (text only, never raw HTML) → cover extracted and downscaled. Chapters keep the book's real titles.
4. **PDF → BookDoc with DeepSeek Vision** (`src/convert/`, lazy-loaded `pdfjs-dist`)
   - Select PDF → confirm sheet shows page count, chapter detection (PDF outline → model chapter hints → automatic ~10-page parts), rough cost/time estimate (`deepseek-flash`, 1,024 image tokens + prompt per page; 3 pages in parallel)
   - Per page: render to canvas (≈1400 px wide JPEG; text-dense pages >450 words are split into top/bottom crops with overlap) → `POST /chat/completions` (`deepseek-flash`, `thinking: disabled`, temperature 0, `json_object`, `pdf-convert@1` prompt) → strict JSON → HTML-subset parsed into text blocks (no raw HTML rendered)
   - Failsafe: a page that fails after one retry falls back to local pdf.js text extraction; `401/402` abort the job; 429/5xx retry; **Cancel** aborts cleanly; progress card shows `done / total`
   - Assembly: blocks grouped into chapters, stable block ids `${sectionIndex}:${blockIndex}`, duplicate leading headings dropped, cover rendered from page 1
   - Demo mode replaces the AI call with a local sample conversion (first 2 chapters of the demo book) so the whole flow can be previewed without a key
5. **Reader** (pagination, no scrolling)
   - CSS multi-column pagination measured per section; chapter openers with drop caps; renders `paragraph`, `heading`, `listItem`, `quote`
   - Tap zones: left 30 % previous · right 30 % next · centre toggles chrome
   - Swipe / mouse drag turns the page with a **3D flip that follows the finger** (leaf over revealed page); `Slide` and `Off` styles in `Aa`
   - Chapter boundary turns; TOC sheet with page counts; `Aa` sheet (Paper/Sepia/Night, Literata / Source Serif 4 / Inter, text size 15–28, line height, margins, page-turn style)
   - Per-book reading position (`reflow.progress.<bookId>`) restored on reopen; progress bar + percentage
   - Keyboard: ←/→, PageUp/PageDown, Space, Esc; respects `prefers-reduced-motion`
6. **Chapter briefs + Briefs edition** (`src/summary/`)
   - Spark button in the reader top bar → **Summarise** sheet: per-chapter list with status, chapter count, rough cost estimate, **Summarise N chapters** (2 parallel calls, resumable, Stop cancels queued work; finished chapters are saved)
   - Real mode: one `deepseek-flash` call per chapter (`chapter-summary@1`, thinking off, temperature 0.3, `json_object`, `[[blockId]]`-marked chapter text) → `{ tldr, keyPoints[3–5], quote, terms }`; **quote grounding** verifies the quote is a verbatim substring of a real block (otherwise dropped); one repair retry; briefs persisted in IndexedDB `briefs`
   - Demo mode: deterministic local briefs built from chapter sentences (labelled as demo)
   - Once any brief exists the footer shows **Full text | ✦ Briefs**; the Briefs edition is a real paginated, flippable book (TL;DR, bullets, pull quote, key terms per chapter; placeholders for unsummarised chapters) sharing the same reader engine
7. **Tap-to-translate — EN → မြန်မာ** (paragraph on-demand, draft beta · ARCHITECTURE.md §6.7)
   - `EN→မြန်မာ` pill toggles Burmese mode; tap any paragraph → a **paragraph-anchored overlay** appears exactly over that paragraph's box showing *only* the Burmese translation (Noto Sans Myanmar, `lang="my"`, 1.95 line-height; surface card with a thin accent rule and a small × button). **The page never reflows** — page count, position and paragraph DOM stay identical. Longer translations scroll inside the card. Loading shows slim shimmer bars only; errors show one retry line ("Couldn't translate — tap to retry"). Dismiss by tapping outside, the × button, or Esc; page turns wait until the overlay is closed. The footer carries the `AI draft` label; offline toast
   - While on: tap translates blocks; page turns via drag-flip, margin taps and footer ‹ › chevrons (chrome stays visible)
   - Cache: IndexedDB `translations`, key `sha256(normalised text):my:deepseek-flash:translate-my@1`; cached cards re-appear whenever mode is switched on (works in both Full text and Briefs)
   - Real mode: `translate-my@1` (thinking off, temperature 0.2, `json_object`), Myanmar-script/length checks, one repair retry; demo mode: 11 hand-written Chapter-1 Burmese fixtures + a demo notice
8. **PWA** — installable, offline shell; pdf.js worker/engine and fonts are bundled (large assets are precached after first load).

## Design tokens → Tailwind

| Token (CSS variable) | Tailwind utility examples |
|---|---|
| `--bg`, `--surface`, `--surface-2` | `bg-bg`, `bg-surface`, `bg-surface-2` |
| `--ink`, `--ink-muted` | `text-ink`, `text-ink-muted` |
| `--rule` | `border-rule` |
| `--accent`, `--accent-ink`, `--accent-soft`, `--accent-hover` | `bg-accent`, `text-accent`, `text-accent-ink`, `bg-accent-soft` |
| `--sem-success`, `--sem-warning`, `--sem-error`, `--sem-info` | `text-success`, `text-warning`, `text-error`, `text-info` |

Components (`.btn`, `.field`, `.switch`, `.seg`, `.chip`, `.badge`, `.notice`, `.cover`, `.spinner`) live in `src/styles/index.css`. Themes live in `src/styles/themes.css` (`html[data-theme="paper|sepia|night"]`).

## Project layout

```
reflow-system/
├─ ARCHITECTURE.md                full product + technical architecture (incl. §6.7 translation)
├─ design-system/                 design-preview.html + brand logo assets
├─ .github/workflows/deploy.yml   GitHub Pages deploy (set Pages source to "GitHub Actions")
├─ public/
│  ├─ favicon.svg                 Turning Leaf mark
│  └─ icons/                      icon-192/512, maskable-512, apple-touch-icon
├─ src/
│  ├─ main.tsx, App.tsx           screen state: gate → shelf; theme + balance orchestration
│  ├─ config.ts                   constants, storage keys, AI mode, theme metadata
│  ├─ ai/
│  │  ├─ chat.ts                  shared DeepSeek chat-completions client (text/vision/json)
│  │  ├─ client.ts                fetchBalance() facade → mock or real based on AI_MODE
│  │  ├─ mock.ts                  demo backend (any key passes; sk-invalid / sk-zero)
│  │  └─ deepseek.ts              real balance adapter + AiError taxonomy
│  ├─ book/types.ts               BookDoc / Section / Block / BookRecord contract
│  ├─ library/                    IndexedDB db (v2), books CRUD + demo seed, per-book progress, briefs store
│  ├─ import/epub.ts              on-device EPUB parser (fflate, OPF/spine/nav/NCX, XHTML → blocks, cover)
│  ├─ convert/                    pdfjs wrapper, PDF prompts, Vision page call, HTML → blocks, chapter assembler, job engine, estimate
│  ├─ summary/                    chapter brief prompts, engine (grounding, repair retry), briefDoc (Briefs edition), types
│  ├─ demo/                       artOfWar.json fixture (13 chapters) + demo book
│  ├─ reader/                     Reader.tsx (pagination, 3D flip, TOC, Aa, Summarise, translate), paginator.ts, prefs.ts
│  ├─ translate/                  engine.ts, prompt.ts, cache.ts (IndexedDB), mockTranslations.json
│  ├─ lib/                        storage helpers (key/base URL/theme), image downscale
│  ├─ onboarding/Gate.tsx         hard-gate screen
│  ├─ shelf/Shelf.tsx             library shelf, EPUB import, PDF confirm/progress, delete confirm, Settings screen (Connection)
│  ├─ ui/                         Logo, Icons, Switch
│  └─ styles/                     tokens.css · themes.css · typography.css · index.css
├─ vite.config.ts                 Vite + Tailwind + PWA manifest/workbox
└─ index.html
```

## Branches & deploying

- `main` — reviewed baseline (docs + design system); merge PRs here
- `development` — active prototype work; PRs go `development → main`

To deploy on GitHub Pages: repository **Settings → Pages → Source = GitHub Actions**. The workflow builds with `VITE_BASE_PATH=/<repo-name>/` so assets, manifest and the service worker resolve under the project path. For a user/org site (`<user>.github.io`), remove `VITE_BASE_PATH` (the base falls back to `/`). Pages requires a public repo on GitHub's free plan; private repos need GitHub Pro (or add a paid plan) for Pages.

## Testing with a real DeepSeek key

```powershell
$env:VITE_AI_MODE = 'real'; npm run dev
```

Open http://localhost:5173 → paste your key → `Test & continue` (shows your real balance). Then:
- **EPUB**: Add a book → choose a DRM-free `.epub` (parsed locally, zero tokens).
- **PDF**: Add a book → choose a `.pdf` → review pages/estimate → **Convert with DeepSeek** (costs ~$0.001–0.002 per page; cancel any time).
- **Briefs**: open a book → ✦ (top bar) → **Summarise N chapters** → then flip with **Full text | ✦ Briefs**.
- **Burmese**: `EN→မြန်မာ` pill → tap any paragraph → overlay with the Burmese AI draft; cached in IndexedDB.

## Security notes

- The DeepSeek key never leaves the browser except as the `Authorization` header sent to the configured endpoint (default `https://api.deepseek.com`).
- No third-party scripts; fonts are bundled.
- Disconnecting removes the key from both storages and returns to the gate.
- Uploaded books and briefs live only in this browser's IndexedDB; PDF page images and text are sent to DeepSeek only when you start a conversion, summary or translation.

## Milestones

- ✅ Scaffold, PWA shell, design tokens, GitHub Pages workflow
- ✅ Hard-gate onboarding (demo mode + real DeepSeek balance check) + shelf
- ✅ Demo book fixture (The Art of War) + paginated 3D page-flip reader, TOC, `Aa` sheet, progress
- ✅ Tap-to-translate EN → မြန်မာ (paragraph-anchored overlay, Noto Sans Myanmar, IndexedDB cache, mock fixtures)
- ✅ IndexedDB library (books + progress), on-device EPUB import, book removal
- ✅ AI-assisted PDF → BookDoc conversion with DeepSeek Vision (estimate, progress, cancel, local fallback, demo sample)
- ✅ Per-chapter briefs with quote grounding + flippable Briefs edition
- ⏳ Evals harness (`evals/`), original-page peek, resumable conversion after reload, real-phone beta, build-log post
