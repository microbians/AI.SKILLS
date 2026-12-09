---
name: web-perf
description: Performance of ordinary web pages and apps in the browser — HTML, CSS and the JavaScript that drives the DOM. Use BEFORE fixing a page that scrolls, types, opens or animates slowly, janks only in Safari, loads slowly or jumps while loading; before adding a scroll/resize/pointer handler, an animation, a long list, a sticky or fixed layer, a blur or shadow, a big image, a web font; and when a change "should be faster". Gives the browser's frame pipeline (style → layout → paint → composite), a symptom → cause guide, the rules for style recalculation (inherited custom properties, broad selectors), forced layout, compositing-only animation, content-visibility and containment, long lists, event handlers, long tasks and input delay, images, fonts and scripts, the Safari-specific traps, and how to measure each in Chrome DevTools and Safari Web Inspector. For per-frame JavaScript loops, Canvas2D and WebGPU, use gfx-perf.
version: 1.0.0
updated: 2026-11-18
license: MIT
compatibility: opencode
metadata:
  type: methodology
  scope: client-side web pages
  stacks: [html, css, javascript, dom]
---

# web-perf

Rules for making web pages fast in the browser — what they cost to style,
lay out, paint and load — and for proving that they got faster. It covers
the work the BROWSER does for your HTML and CSS, and the JavaScript that
makes it do that work. JavaScript that computes a lot per frame on its own
(a parser, a render loop) and drawing on a canvas are `gfx-perf`'s.

The rule underneath all of it:

> **The browser does what the page asks, every time it asks. Most slow
> pages ask for too much, too often, on too many elements.**

## The frame

Every visual change goes through the same pipeline, and each step is only as
cheap as the elements it has to touch:

```
JavaScript ──▶ Style ──▶ Layout ──▶ Paint ──▶ Composite
 (handlers,     (which rules   (sizes and    (pixels of     (layers put
  timers)        apply, to      positions)    each layer)    together, GPU)
                 which nodes)
```

- **A change starts the pipeline where it lands and runs it to the end.** A
  colour skips layout; `transform` and `opacity` on an element with its own
  layer skip layout AND paint. Width, top, margin or text run all of it.
- **The cost is (elements touched) × (work per element).** A rule change on
  `<body>` touches every node; the same change on one row touches one row.
- **The budget is one frame:** 16.7 ms at 60 Hz, 8.3 ms at 120 Hz (ProMotion
  Macs and iPhones) — for all five steps together, plus whatever else the
  page runs.

## The loop

Same as `gfx-perf`, applied to the pipeline:

1. **Reproduce** on a fixed page with fixed content (the real worst case: the
   longest list, the biggest course, Safari if it is slow there).
2. **Record it** ([references/measuring.md](references/measuring.md)) and find
   the step that is long: Script, Recalculate Style, Layout, Paint, Composite,
   or loading. Note the element counts the tools report — how many nodes a
   style recalculation or a layout touched says more than its time.
3. **Change one thing**, the one that removes work rather than speeds it up.
4. **Record again** under the same conditions and compare the same step.
   Keep a change that makes no number worse and improves at least one;
   delete it otherwise. Check the page still looks and behaves the same.
5. **Write down** what was tried, kept and dropped.

## Where the time goes

| Symptom | Likely step | Look at |
|---------|-------------|---------|
| Scrolling a long list janks, Script is small, "Recalculate Style" is long and touches thousands of nodes | Style | A custom property or class changed on a container on every scroll ([rendering.md](references/rendering.md) § Style) |
| Janks only in Safari | Style or Paint | Inherited custom properties, `backdrop-filter`, huge layers ([rendering.md](references/rendering.md) § Safari) |
| A handler takes long and the profile shows Layout inside it, repeatedly | Forced layout | Reads of sizes after writes in the same task ([dom-and-events.md](references/dom-and-events.md) § Forced layout) |
| An animation stutters, Layout or Paint every frame | Animating the wrong property | Width, height, top, left, margin, box-shadow, filter: animate `transform`/`opacity` instead ([rendering.md](references/rendering.md) § Animate) |
| Every frame repaints a large area that did not change | Paint | Fixed/sticky layers with blur or shadow, `background-attachment: fixed`, an element that needs its own layer ([rendering.md](references/rendering.md) § Paint) |
| Opening a page or panel is slow, the DOM is huge | Layout and style of things nobody sees | Off-screen content rendered anyway: virtualize, `content-visibility` ([rendering.md](references/rendering.md) § Do not render what is not seen) |
| Typing or clicking feels late (high INP) | Long tasks | Work on the main thread over 50 ms; handlers that re-render too much ([dom-and-events.md](references/dom-and-events.md) § Long tasks) |
| Smooth when idle, slow while anything moves | Work per event | Scroll, pointermove, resize handlers doing the work each event instead of once per frame ([dom-and-events.md](references/dom-and-events.md) § Events) |
| Memory and frame time grow while the page stays open | Leaks | Listeners, observers, timers and layers never released ([dom-and-events.md](references/dom-and-events.md) § Lifetime) |
| Slow first view, blank for long | Loading | Render-blocking CSS/JS, the main image found late ([loading.md](references/loading.md)) |
| Content jumps while it loads (CLS) | Loading | Images without size, fonts swapping, content injected above ([loading.md](references/loading.md) § Layout shift) |
| Fast in the lab, slow for users | Another path | Slower device, more data, another browser ([measuring.md](references/measuring.md) § Field) |

Tell the steps apart before changing anything: a recording names them. If
Script is small and frames are still late, the cost is in style, layout,
paint or compositing — no JavaScript optimization will help.

## The rules, by step

### Style ([rendering.md](references/rendering.md))

- **Never change a custom property, a class or an attribute on a container
  every frame** (scroll, pointer, playhead, resize). Custom properties inherit:
  every descendant is restyled each time. Set the value on the one element
  that reads it.
- `@property … { inherits: false }` stops the inheritance, but WebKit bug
  325900 gives a wrong value to a child that asks for it with `inherit`: only
  when nothing below reads it.
- Keep selectors that change with state narrow: a class on the row, not on
  `<body>`; `:has()` on a small subtree, not on `html`.

### Layout ([rendering.md](references/rendering.md), [dom-and-events.md](references/dom-and-events.md))

- **Read, then write — never interleave.** Reading a size or position after a
  style change forces a layout there and then; in a loop, once per item.
- Size what you can in CSS (flex, grid, aspect-ratio) instead of measuring and
  setting it in JavaScript.
- Isolate parts that change on their own with `contain` so a change inside
  does not relayout the page.

### Paint and composite ([rendering.md](references/rendering.md))

- **Animate `transform` and `opacity` only.** Everything else lays out or
  paints every frame.
- **No full-screen `backdrop-filter`**, no big blurred shadows on things that
  move or sit over scrolling content: they repaint every frame.
- `will-change` only on what is about to animate, removed after. Every layer
  costs memory; hundreds of them cost more than they save.

### Not rendering what is not seen ([rendering.md](references/rendering.md))

- Long lists are **virtualized** (only the rows in view, plus a margin, exist).
- Long pages of sections use `content-visibility: auto` with
  `contain-intrinsic-size`, so off-screen parts skip style, layout and paint.

### JavaScript and events ([dom-and-events.md](references/dom-and-events.md))

- **One update per frame, not per event**: scroll and pointer handlers store
  the latest value and one `requestAnimationFrame` applies it.
- Listeners on scroll, wheel and touch are `{ passive: true }`.
- Visibility by `IntersectionObserver`, size by `ResizeObserver`, never by
  polling sizes.
- **No task over 50 ms** on the main thread while the user is acting: split
  it and yield between parts.
- Per-frame values (a playhead, a scroll position) never go through a UI
  framework's state for a whole tree: a ref and a direct `transform` on the
  one element.

### Loading ([loading.md](references/loading.md))

- The main image is found early, not lazy, with `fetchpriority="high"`;
  everything below the fold is `loading="lazy"`.
- Every image and video has its size (width/height or `aspect-ratio`).
- Scripts are `defer` or modules; CSS that blocks rendering is only what the
  first view needs.
- Web fonts: few files, `woff2`, preloaded when critical, `font-display`
  chosen on purpose.

## What NOT to do

- Fix a slow page by **guessing** which line is slow — record it.
- Speed up JavaScript when the recording says Style or Paint is the cost.
- Add `will-change: transform` everywhere "for performance".
- Hide an element with `opacity: 0` and leave it in the layout with handlers
  and animations still running — use `visibility`/`display` or remove it.
- Debounce a handler with a timer to hide its cost: the work still lands, just
  later and in bigger pieces. Do it once per frame, or not at all.
- Trust a test on a fast desktop in Chrome for a page people open on a phone
  or in Safari.

## Files

| File | What it covers |
|------|----------------|
| [references/rendering.md](references/rendering.md) | Style recalculation, layout, paint, compositing, containment, content-visibility, animation, Safari traps |
| [references/dom-and-events.md](references/dom-and-events.md) | Forced layout, events, observers, long tasks and yielding, lists and frameworks, lifetime |
| [references/loading.md](references/loading.md) | Critical path, images, video, fonts, scripts, layout shift, Core Web Vitals |
| [references/measuring.md](references/measuring.md) | Chrome DevTools and Safari Web Inspector, what to read in a recording, performance APIs, field data |
