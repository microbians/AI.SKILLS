# Measuring

A slow page is fixed by reading a recording, not by guessing. The protocol
for timing code (real browser, warm-up, median, interleaved A/B) is
`gfx-perf`'s `references/measuring.md`; this file is what to record and read
for a page.

## Conditions

- **The real worst case**: the longest list, the heaviest page, logged in,
  with real data.
- **The browsers people use**, Safari included: the same page can be fast in
  Chrome and slow in WebKit.
- **A slower device or CPU throttling** (Chrome: Performance panel → CPU 4×
  slowdown) for anything users open on phones or old laptops.
- Extensions off (a private window), nothing else heavy running.
- Same steps, same duration, same scroll distance in each recording you
  compare; several recordings, not one.

## Chrome DevTools

- **Performance panel** → record the interaction. In the main thread track:
  - **Long yellow (Scripting)**: your JavaScript — open the bottom-up view.
  - **Purple "Recalculate Style"**: click it — "Elements affected" says how
    many nodes; thousands on a scroll = an inherited or broad change.
  - **Purple "Layout"**: "Nodes that need layout"; a red corner and
    "Forced reflow" = a read after a write (the stack shows where).
  - **Green "Paint" / "Composite Layers"**: area and layers; long ones point
    at blur, shadows, big repaints.
  - **Red marks on frames**: dropped frames; **long tasks** are flagged.
- **Rendering drawer** (⋮ → More tools → Rendering): Paint flashing (what
  repaints), Layout shift regions, Layer borders, Frame rendering stats.
- **Layers panel**: how many layers, why each was created, memory.
- **Performance insights / Lighthouse** for loading: LCP element and its
  timeline, render-blocking resources, CLS sources.

## Safari Web Inspector

- **Timelines** tab → record. Instruments: *JavaScript & Events*, *Layout &
  Rendering* (style recalculations, layouts, paints and composites with their
  times), *CPU* (main thread vs others), *Media*, *Memory*. Turn on the ones
  you need before recording.
- In *Layout & Rendering*, many "Styles Recalculated" or "Layout" entries per
  scroll frame, each long, is the inherited-property / broad-invalidation
  pattern.
- **Elements → Layers** sidebar: layer count, memory, reasons.
- Develop menu → **Show Compositing Borders** / **Show Repaint Counters**
  (on some versions under Develop → Experimental or the inspector's
  settings): what is a layer and what repaints.
- iPhone/iPad: connect it and inspect from the Mac's Develop menu — memory
  limits there are tighter.

## In code

```js
performance.mark('open-start');
openPanel();
requestAnimationFrame(() => setTimeout(() => {   // after the frame painted
  performance.mark('open-end');
  performance.measure('open panel', 'open-start', 'open-end');
}));
```

- Marks and measures show up in both browsers' timelines.
- `PerformanceObserver` for what the user lived through:
  `largest-contentful-paint`, `layout-shift`, `event` (interaction delays),
  `longtask`, and `long-animation-frame` (Chrome: which scripts made a frame
  late). Check support per browser; WebKit exposes fewer of them.
- A debug flag that logs counts per frame (elements rendered, handlers run,
  style writes) finds "too much, too often" faster than timing.

## Field

Lab recordings miss slower devices, bigger data and other browsers. For a
public page, collect the Web Vitals from real visits (the `web-vitals`
library, or the analytics the site already has) and look at the 75th
percentile per browser and device type.
