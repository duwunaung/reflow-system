# Reflow test data — The Lantern Keeper

`lantern-keeper-10-pages.pdf` — an original, 10-page demo book generated for testing Reflow. It contains no third-party text; use it freely.

## What's inside

| Page | Content |
|---|---|
| 1 | Cover — title, subtitle, simple lighthouse illustration, "front matter" |
| 2 | Contents + "Before you begin" |
| 3 | **Chapter 1 — The Harbour at Dawn** (heading, paragraphs, subhead, bullets, blockquote) |
| 4 | **Chapter 2 — The Lighthouse Log** (start) |
| 5 | Chapter 2 continued (subhead, paragraphs, blockquote) |
| 6 | Chapter 2 continued — **dense logbook page (576 words → exercises the half-page 2-crop path)** |
| 7 | **Chapter 3 — Signals in the Fog** (numbered list) |
| 8 | Chapter 3 continued (bullets, quote) |
| 9 | **Chapter 4 — The Keeper's Rule** (bullets, quote) |
| 10 | Chapter 4 continued + "About this demo" note |

- **PDF metadata:** title `The Lantern Keeper`, author `Reflow Test Data`
- **PDF outline (bookmarks):** The Harbour at Dawn (p3), The Lighthouse Log (p4), Signals in the Fog (p7), The Keeper's Rule (p9) → Reflow detects **4 chapters from the PDF outline**
- **Running header** (`THE LANTERN KEEPER` / `Reflow demo test book`), hairline rule and **page numbers** on pages 2–10 → should be omitted by the transcriber
- **Front matter:** pages 1–2 are expected to come back as `front-matter` / `toc` and are skipped when the outline starts on page 3; Chapter 1 begins cleanly with its heading
- **Expected conversion cost** with `deepseek-flash` Vision: 10 pages ≈ **<$0.01–$0.02**, roughly **10–30 seconds** (3 pages in parallel)

## How to try it

1. Start in real mode: `$env:VITE_AI_MODE = 'real'; npm run dev` (demo mode runs a local sample conversion instead)
2. Shelf → **Add a book** → choose `lantern-keeper-10-pages.pdf`
3. The confirm sheet should show **Pages 10** and **Chapters 4 from the PDF outline**
4. **Convert with DeepSeek** → watch the progress card → open **The Lantern Keeper** on the shelf
5. Try the flips, long-press a word for the English → Burmese dictionary, and ✦ **Summarise** → **Full text | Briefs**

## Regenerating

The PDF was generated with ReportLab (A4, Times/Helvetica) from an original text written for this repo. If you change the text, keep the page breaks and the outline entries in step so the "4 chapters · 10 pages" expectations still hold.
