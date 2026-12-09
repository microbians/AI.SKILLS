# DOM and events

The JavaScript that changes the page: when it makes the browser do work, and
how to make it do that work once.

## Forced layout

The browser batches style and layout until the frame. **Reading a geometry
value after a write forces it to do the layout immediately**, inside your
code. Done in a loop, it lays out once per item ("layout thrashing").

Reads that force layout (if something changed since the last one):
`offsetWidth/Height/Top/Left`, `clientWidth/Height`, `scrollWidth/Height`,
`scrollTop/Left` (reading), `getBoundingClientRect()`, `getClientRects()`,
`getComputedStyle()` values that depend on layout, `innerText`,
`focus()`, `scrollIntoView()`.

```js
// Bad: write, read, write, read… one layout per row
for (const row of rows) {
  row.style.height = 'auto';
  row.style.height = row.scrollHeight + 'px';
}

// Good: all reads, then all writes — one layout
const heights = rows.map((row) => row.scrollHeight);
rows.forEach((row, i) => { row.style.height = heights[i] + 'px'; });
```

- Read before writing in the same frame; if a read must come after writes,
  move it to the next frame.
- Cache geometry that does not change (a container's width) and refresh it
  from a `ResizeObserver`, not on every event.

## Events

- **Scroll, wheel, touch, pointermove fire many times per frame.** A handler
  stores the latest value; ONE `requestAnimationFrame` applies it:

  ```js
  let pending = false;
  let latest = 0;
  el.addEventListener('scroll', () => {
    latest = el.scrollTop;
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      apply(latest);
    });
  }, { passive: true });
  ```

- Listeners on `scroll`, `wheel`, `touchstart`, `touchmove` are
  `{ passive: true }` unless they must call `preventDefault()`; otherwise the
  browser waits for them before scrolling.
- **Visibility: `IntersectionObserver`**, never measuring positions on scroll.
- **Size: `ResizeObserver`**, never polling sizes or listening to `window`
  `resize` for an element's size.
- **DOM changes: `MutationObserver`** only when needed, with a narrow target
  and options.
- Delegate: one listener on a list, not one per row.

## Long tasks and input delay

The main thread runs your JavaScript, style, layout and paint, and handles
input. **A task over 50 ms delays the next click or key** (Interaction to Next
Paint: good ≤ 200 ms from input to the next painted frame).

- Split long work and **yield between the pieces**:

  ```js
  async function processAll(items) {
    for (let i = 0; i < items.length; i++) {
      process(items[i]);
      if (i % 200 === 0) await yieldToMain();
    }
  }
  const yieldToMain = () =>
    globalThis.scheduler?.yield
      ? scheduler.yield()
      : new Promise((resolve) => setTimeout(resolve, 0));
  ```

- In a handler, do first what the user sees (the pressed state, the opened
  panel), then the rest after a yield.
- Heavy computation that touches no DOM goes to a **Web Worker**.
- `requestIdleCallback` is for work that may wait; check support — WebKit has
  lacked it for a long time; fall back to `setTimeout`.

## Lists and UI frameworks

The rules hold for any framework; React terms as the example:

- **Per-frame values never go through state that re-renders a tree.** A
  playhead, a scroll position, a drag offset: keep it in a ref and write the
  one element's `transform` directly, or subscribe only the component that
  shows it.
- Rows are memoized and keyed by a stable id (never the index of a list that
  reorders), so an update to one row re-renders one row.
- Long lists are virtualized (see rendering.md).
- A context that changes often re-renders every consumer: split it, or keep
  the fast-changing value out of it.
- Derived data is computed once per change (memoized), not on every render.
- Don't render closed panels "to keep them ready": mount when opened.

## Lifetime

Memory and per-frame work grow with things never released:

- Every `addEventListener` has its `removeEventListener` (or an
  `AbortController` signal) when the element or view goes.
- Every observer is `disconnect()`ed; every interval cleared;
  every `requestAnimationFrame` loop stops when nothing moves.
- Object URLs (`URL.createObjectURL`) are revoked; detached DOM trees are not
  kept in variables.
- An idle page does no work per frame: no animation loop running for
  nothing, no polling timer when the data cannot have changed.
