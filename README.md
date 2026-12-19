# Reflow

Private, local-first ebook reader PWA — DeepSeek-powered PDF → reflowed chapters, a page-flip reader, chapter briefs and tap-to-translate Burmese. Everything runs in the browser on the user's own device; there is no backend.

- **Architecture spec:** [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Design system & brand:** [`design-system/design-preview.html`](design-system/design-preview.html) · logo assets in [`design-system/logo/`](design-system/logo/)
- **Prototype status:** demo-mode prototype — gate + shelf, a readable demo book (*The Art of War*, 13 chapters) with paginated 3D page-flip reader, TOC, `Aa` typography sheet, reading progress and **tap-to-translate EN → မြန်မာ** with inline AI-draft cards (IndexedDB-cached). PDF/EPUB conversion and chapter briefs are the next milestones.

## Stack

- Vite 8 + React 19 + TypeScript 7
- Tailwind CSS v4 (`@tailwindcss/vite`) with semantic colour utilities mapped to the design tokens (`bg-bg`, `text-ink`, `bg-accent-soft`, …)
- `vite-plugin-pwa` (auto-update service worker, manifest, icons)
- Self-hosted variable fonts via `@fontsource-variable/*` (Inter, Literata now; Source Serif 4 + Noto Sans Myanmar are installed for the reader / Burmese milestones)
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
| Later AI calls | Fixture outputs (conversion / briefs / translation) | Real DeepSeek API |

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

1. **Gate (hard gate, first open)** — in the default demo mode: **Demo mode** badge, **Use demo key** button, any key passes (no network). In real mode: paste a DeepSeek key → `Test & continue` calls `GET {baseUrl}/user/balance`; `401` shows an inline error and stays on the gate; success saves the key and opens the shelf.
2. **Key storage** — `localStorage` when "Remember on this device" is on, `sessionStorage` when off (clears with the tab). *Session-only keys survive a reload of the same tab.*
3. **Shelf**
   - Balance chip in the header (loading / ok / unavailable)
   - Empty-balance warning notice with a top-up link
   - **The Art of War** demo book (bundled public-domain BookDoc: 13 chapters · ~10,400 words) — tap to open the reader; shows live reading progress (percent, chapter)
   - "Add a book" placeholder (PDF/EPUB conversion arrives in Evening 2–3)
   - Connection card: masked key, remember state, balance + refresh, endpoint (editable — escape hatch for a custom CORS proxy), theme switcher (Paper / Sepia / Night), Disconnect
4. **Demo reader** (120 Hz-friendly pagination, no scrolling)
   - CSS multi-column pagination measured per section; chapter openers with drop caps
   - Tap zones: left 30 % previous · right 30 % next · centre toggles chrome
   - Swipe / mouse drag turns the page with a **3D flip that follows the finger** (leaf layer over the revealed page); also `Slide` and `Off` turn styles
   - Chapter boundary turns (last page ↔ next chapter), 13-chapter TOC sheet with page counts
   - `Aa` sheet: Paper/Sepia/Night theme, Literata / Source Serif 4 / Inter, text size 15–28, line height, margins, page-turn style — re-paginates and keeps position
   - Reading position persisted (`reflow.demoProgress`) and restored on reopen; progress bar + percentage
   - Keyboard: ←/→, PageUp/PageDown, Space, Esc; respects `prefers-reduced-motion`
5. **Tap-to-translate — EN → မြန်မာ** (paragraph on-demand, draft beta · ARCHITECTURE.md §6.7)
   - `EN→မြန်မာ` pill in the reader top bar toggles Burmese mode (session-only)
   - Tap any paragraph → an inline AI-draft card appears right below it: Noto Sans Myanmar, `lang="my"`, 1.95 line-height, accent-soft card with 2px accent rule and `✦ AI draft · cached · tap to hide`
   - Tap a card (or the paragraph) again to hide; tap the paragraph again to re-show instantly from cache ($0)
   - Loading card with shimmer while translating; error card with tap-to-retry; offline toast
   - While mode is on: tap = translate a block; page turns stay via drag-flip, margin taps, and prev/next chevrons in the footer (chrome stays visible)
   - Cache: IndexedDB database `reflow` → store `translations`, key `sha256(normalised text):my:deepseek-flash:translate-my@1`; cached cards re-appear automatically whenever mode is switched on
   - Demo mode (`VITE_AI_MODE=mock`): the first 11 paragraphs of Chapter 1 have hand-written Burmese fixtures (`src/translate/mockTranslations.json`); other paragraphs return a short Burmese demo notice. Real mode (`VITE_AI_MODE=real`) calls DeepSeek with `translate-my@1` (thinking off, `json_object`, validation checks, one repair retry)
6. **PWA** — installable, offline shell after first load; Turning Leaf icons (`public/icons/`).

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
│  ├─ config.ts                   constants, storage keys, theme metadata
│  ├─ ai/
│  │  ├─ client.ts                fetchBalance() facade → mock or real based on AI_MODE
│  │  ├─ mock.ts                  demo backend (any key passes; sk-invalid / sk-zero)
│  │  └─ deepseek.ts              real adapter: fetchBalance(), parseBalance(), AiError
│  ├─ book/types.ts               BookDoc / Section / Block contract
│  ├─ demo/                       artOfWar.json fixture (13 chapters), demo book + progress
│  ├─ reader/                     Reader.tsx (pagination, 3D flip, sheets, translate UI), paginator.ts, prefs.ts
│  ├─ translate/                  engine.ts, prompt.ts, cache.ts (IndexedDB), mockTranslations.json
│  ├─ lib/storage.ts              key / base URL / theme persistence helpers
│  ├─ onboarding/Gate.tsx         hard-gate screen
│  ├─ shelf/Shelf.tsx             shelf + demo book card + connection card
│  ├─ ui/                         Logo, Icons, Switch
│  └─ styles/                     tokens.css · themes.css · typography.css · index.css
├─ vite.config.ts                 Vite + Tailwind + PWA manifest/workbox
└─ index.html
```

## Branches & deploying

- `main` — reviewed baseline (docs + design system); merge PRs here
- `development` — active prototype work; PRs go `development → main`

To deploy on GitHub Pages: repository **Settings → Pages → Source = GitHub Actions**. The workflow builds with `VITE_BASE_PATH=/<repo-name>/` so assets, manifest and the service worker resolve under the project path. For a user/org site (`<user>.github.io`), remove `VITE_BASE_PATH` (the base falls back to `/`). Pages requires a public repo on GitHub's free plan; private repos need GitHub Pro (or add a paid plan) for Pages.

## Security notes

- The DeepSeek key never leaves the browser except as the `Authorization` header sent to the configured endpoint (default `https://api.deepseek.com`).
- No third-party scripts; fonts are bundled.
- Disconnecting removes the key from both storages and returns to the gate.

## Milestones

- ✅ Scaffold, PWA shell, design tokens, GitHub Pages workflow
- ✅ Hard-gate onboarding (demo mode + real DeepSeek balance check) + shelf
- ✅ Demo book fixture (The Art of War) + paginated 3D page-flip reader, TOC, `Aa` sheet, progress
- ✅ Tap-to-translate EN → မြန်မာ (inline AI-draft cards, Noto Sans Myanmar, IndexedDB cache, mock fixtures)
- ⏳ PDF page render → DeepSeek Vision conversion job engine → chapter assembly (+ fallback local reflow)
- ⏳ EPUB import + IndexedDB library + original-page peek
- ⏳ Per-chapter briefs + summary edition
- ⏳ Evals, real-phone beta, README build-log polish
