/** Versioned PDF page → semantic HTML prompt (ARCHITECTURE.md §15.1). */
export const PDF_CONVERT_PROMPT_VERSION = 'pdf-convert@1'

export const PDF_CONVERT_SYSTEM_PROMPT = `You are a precise book-page transcriber. You receive an image of one printed book page (or two vertical halves of one page, top first) and return a single json object. Output only json.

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
{"pageType":"text","chapterTitle":null,"html":"<p>First paragraph …</p><h3>A sub-heading</h3><p>More text …</p>"}`

export function buildPagePrompt(pageNumber: number, pageCount: number, crops: 1 | 2): string {
  const halves =
    crops === 2 ? ' The two images are the top half then the bottom half of this single page.' : ''
  return `Transcribe page ${pageNumber} of ${pageCount} into json.${halves}`
}
