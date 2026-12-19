# Reflow logo — Turning Leaf

One paper page with a curling corner inside a rounded ink-blue tile: the page turn of the reader, reduced to two shapes.

## Files

| File | Use |
|------|-----|
| `turning-leaf.svg` | Master mark / app icon source (64 grid) — also used as `favicon.svg` |
| `turning-leaf-mono.svg` | Single-colour mark (`currentColor`, transparent background) for UI chrome, favicons on tinted surfaces, print |
| `maskable.svg` | Full-bleed square for PWA maskable icons (`purpose: "maskable"`); mark stays inside the central 80 % safe circle |
| `reflow-lockup.svg` | Horizontal lockup: mark + wordmark. Wordmark = Literata 600 (Georgia fallback), gap = ¼ tile |

## Specs

- **Tile:** 64 × 64 grid, corner radius 15 (23.4 %). Full-bleed for maskable only.
- **Colours:** tile `#2F5D8A` · page `#F7F8FA` · fold `#B5D4F2`. No gradients, no outlines, no effects.
- **Monochrome:** page `currentColor`; fold `currentColor` at 55 % opacity; tile omitted.
- **Lockup:** mark left, wordmark right; clear space = 25 % of tile width on all sides.
- **Minimum size:** 16 px (favicon), 32 px browser tab, 48 px in app chrome, 64 px+ for marketing.
- **Export sizes when wiring the PWA:** 16, 32, 48, 180 (apple-touch), 192, 512, 1024 px PNG from the master; plus `maskable.svg` → 192/512.
- **Don't:** rotate, outline, recolour the page, place the mark directly on a mid-blue background without the tile, or re-typeset the wordmark in another face.
