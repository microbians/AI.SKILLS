# Loading

How fast the first useful view appears, and whether it stays still while the
rest arrives.

## The numbers (Core Web Vitals, good at the 75th percentile of visits)

| Metric | What it measures | Good |
|--------|------------------|------|
| LCP — Largest Contentful Paint | When the main content (biggest image or text block) is shown | ≤ 2.5 s |
| INP — Interaction to Next Paint | Delay from an input to the next frame shown | ≤ 200 ms |
| CLS — Cumulative Layout Shift | How much visible content jumps | ≤ 0.1 |

## The critical path

- **CSS blocks rendering**: the first view waits for every stylesheet in the
  `<head>`. Keep it to what the first view needs; load the rest later.
- **Scripts**: `<script defer>` or `type="module"` (deferred by default);
  `async` only for independent ones. A plain `<script>` in the head blocks
  parsing.
- Split code: what a page does not need on load is imported when it is used.
- `preconnect` to the origins the first view needs (font host, image CDN).

## Images

- **The main (LCP) image**: in the HTML (not set later by JavaScript or as a
  CSS background), never `loading="lazy"`, with `fetchpriority="high"`; preload
  it if it is discovered late.
- **Everything below the fold**: `loading="lazy"`.
- **Always a size**: `width` and `height` attributes, or `aspect-ratio`, so the
  space is reserved before it loads.
- **Right size for the slot**: `srcset` + `sizes`; never a 4,000 px image shown
  at 300 px — it costs download AND decode memory.
- Modern formats (AVIF, WebP), `decoding="async"` for large ones.
- A thumbnail is an image, never a `<video>` element.

## Video

- `preload="none"` (or `"metadata"`) unless it plays at once; a `poster`.
- Players are mounted when asked for, not one per card on a grid.

## Fonts

- Few files, `woff2`, subset to the characters used.
- Preload the one or two the first view needs
  (`<link rel="preload" as="font" type="font/woff2" crossorigin>`).
- `font-display`: `swap` shows text at once in the fallback (then swaps:
  can shift layout); `optional` uses the font only if it is already there.
- Reduce the swap jump with a matched fallback (`size-adjust`,
  `ascent-override` on the fallback `@font-face`).

## Layout shift

Content jumps when space was not reserved:

- Images, video, iframes and embeds without dimensions.
- Banners, notices or ads inserted above content already shown — reserve
  their space or put them below.
- Web fonts swapping with different metrics.
- Content loaded late into a container that grows: give it a minimum size or
  a skeleton of the same size.
- Animations of `top`/`height` instead of `transform` also count as shifts.
