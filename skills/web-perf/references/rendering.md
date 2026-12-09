# Rendering: style, layout, paint, composite

What the browser does for HTML and CSS each frame, what makes each step
expensive, and how to ask for less.

## Style

Style recalculation decides which rules apply to which elements. Its cost is
the number of elements invalidated times the work of matching them.

**What invalidates many elements at once**

- **A custom property changed on an ancestor.** Custom properties inherit:
  every descendant gets the new value and is restyled, even if none of them
  uses it. Measured on a 3,000-row list in Safari: 106 ms per frame when a
  scroll container rewrote four properties on every scroll, 3 ms without.
- **A class or attribute toggled on `<html>`/`<body>`/a big container** that
  selectors depend on (`.is-dragging .row`, `[data-state] *`).
- **`:has()` on a broad scope** (`html:has(…)`, `body:has(…)`): a change
  anywhere in the subtree can re-evaluate it.
- **Inline styles written to many elements** in one go.

**Fixes**

- Put a per-frame value on the ONE element that reads it, not on its
  container. If a container must hold it, its children must not inherit it.
- Register the property so it does not inherit:

  ```css
  @property --scroll-start {
    syntax: "<length>";
    inherits: false;
    initial-value: 0px;
  }
  ```

  Caveat: WebKit bug 325900 — a child that asks for a non-inherited
  property with `inherit` gets a wrong value in Safari. Use it only when no
  descendant reads the value. A registered property also always has a value,
  so a `var(--x, fallback)` fallback never applies.
- State that changes during an interaction (dragging, hover over a list)
  goes on the element involved, not on an ancestor.
- Keep `:has()` scoped to a small component.

## Layout

Layout computes sizes and positions. It runs on the part of the tree a change
can affect — often far more than the element changed.

- Changes to width, height, padding, margin, border, font size, text, `top`/
  `left` of positioned elements, adding or removing nodes: all lay out.
- A change inside an element whose size depends on its content can relayout
  its ancestors and siblings.
- **Containment** limits that:

  ```css
  .card   { contain: layout paint; }        /* nothing inside affects outside */
  .widget { contain: strict; }              /* + size: must have a fixed size */
  .row    { contain: content; }             /* layout + paint + style */
  ```

  `contain: paint` also clips to the box (like `overflow: hidden`): check
  nothing is meant to overflow.
- Prefer layout the browser does in one pass (flex, grid, `aspect-ratio`,
  `clamp()`) over measuring in JavaScript and writing sizes back.

## Do not render what is not seen

- **Virtualize long lists**: render only the rows in view plus a margin, with
  a spacer for the rest. Past a few hundred non-trivial rows, it is the only
  thing that scales. Rows need a known or measured height.
- **`content-visibility: auto`** on sections of a long page: off-screen
  sections skip style, layout and paint until they approach the viewport.

  ```css
  .section {
    content-visibility: auto;
    contain-intrinsic-size: auto 600px;  /* a placeholder size; `auto` keeps the last real one */
  }
  ```

  Without `contain-intrinsic-size` off-screen sections collapse to zero and
  the scrollbar jumps. Find-in-page and anchor links still work. Supported in
  Chrome, Firefox and Safari 18+.
- Closed panels, tabs and menus are not rendered (unmounted, or
  `display: none`), not kept laid out at `opacity: 0`.

## Paint

Paint turns each layer into pixels. Its cost is the area repainted and how
hard each pixel is.

**Expensive to paint**

- `backdrop-filter` (blur of what is behind): repainted whenever anything
  behind it changes — over video, scrolling content or an animation, every
  frame. Never full-screen; for a modal backdrop use a plain translucent
  colour.
- Large `box-shadow` and `filter: blur()` radii, especially on elements that
  move.
- `background-attachment: fixed`: repaints the background on every scroll.
- Large gradients and masks on elements that change.
- Text with heavy `text-shadow` over large areas.

**Repainted when they should not be**

- An element that animates without its own layer repaints itself and
  whatever it overlaps each frame. Animating `transform`/`opacity` lets the
  browser give it a layer.
- Fixed and sticky headers over scrolling content: keep them simple (no blur,
  small shadows).

## Composite

Layers are put together on the GPU. Cheap per frame, but each layer costs
memory and a layer explosion costs time.

- `will-change: transform` (or `opacity`) asks for a layer ahead of an
  animation. Add it just before, remove it after; never on hundreds of
  elements and never "everywhere for performance".
- Elements that overlap a composited element can be promoted too (implicit
  layers): a single `will-change` under a list can turn every row into a layer.
  Check the Layers panel.
- Very large layers (a full-page element with a transform) use a lot of GPU
  memory; on iOS that ends in tiles drawn late or the tab reloading.

## Animate

| Property | Steps every frame |
|----------|-------------------|
| `transform`, `opacity` (on its own layer) | Composite |
| `color`, `background-color`, `box-shadow`, `filter`, `clip-path` | Paint + Composite |
| `width`, `height`, `top`, `left`, `margin`, `padding`, `font-size` | Layout + Paint + Composite |

- Move with `translate`, size with `scale`, fade with `opacity`.
- CSS transitions and animations, and the Web Animations API, of
  `transform`/`opacity` run on the compositor: they keep going when the main
  thread is busy. JavaScript writing styles each frame does not.
- Scroll-linked effects: CSS scroll-driven animations (`animation-timeline:
  scroll()/view()`) instead of a scroll handler, where supported; otherwise one
  `requestAnimationFrame` per frame writing a `transform`.

## Safari

The traps that are slow (or wrong) mostly in WebKit — Safari on the Mac and
every browser on iOS:

- **Inherited custom properties** rewritten often (see Style): far worse than
  in Chrome. Libraries may skip `@property` registration in WebKit because of
  bug 325900, so a component fine in Chrome can restyle a whole list on each
  scroll in Safari.
- **`backdrop-filter`**: costly; full-screen ones stutter over video and
  scrolling.
- **Hover-revealed controls fading with `opacity`** in scrolling lists can
  stay painted after the pointer leaves: toggle `visibility` instead.
- **Large layers and many layers**: tighter memory on iOS.
- **Rotating SVG icons** wobble off-centre: spin a plain element (a div ring)
  instead.
- Test there, not only in Chrome: the same page can be fine in one and slow
  in the other.
