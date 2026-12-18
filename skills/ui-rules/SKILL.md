---
name: ui-rules
description: House rules for web UI details — chevrons, spinners, gradients, hover, nested radius, icon stroke, modal backdrops, spacing, hover-revealed controls. Load BEFORE writing or changing any web UI component or style.
version: 1.0.0
updated: 2026-12-18
license: MIT
---

# UI rules

- **Chevrons: collapsed → RIGHT, open → DOWN.** Never down→up.
- **Spinners: a div ring, never a rotating svg icon** (svg wobbles off-center; `origin-center` doesn't fix it). `rounded-full animate-spin shrink-0`, eased conic-gradient tail, ring cut by `radial-gradient(closest-side, transparent calc(99% - RING), #000 calc(100% - RING))` mask, `currentColor`. One shared `Spinner` per project.
- **Gradients always eased:** smoothstep `t*t*(3-2*t)` over ~8–9 stops via one reused `easedGradient(direction, color, maxAlpha)`; never hard-stop linear.
- **"Rollover" = the control's own `hover:` colors** (background, icon, text) — not its container's layout/position/z-index/clipping.
- **Nested radius = outer radius − padding** (`rounded-2xl` + `p-2` → child `rounded-lg`).
- **Icon stroke follows text weight:** 2px with semibold+, 1.5px with regular, per context.
- **Modal backdrops solid or plain translucent — never full-screen `backdrop-filter: blur()`** (repaints every frame, stutters over video/scroll/animation).
- **~12px between adjacent bordered controls.**
- **Hover-revealed controls toggle `visibility` (`invisible`/`group-hover:visible`), never a fading `opacity`** — Safari leaves them painted in scrolling lists. "Icons stay after mouse out" in one browser = this; don't rewrite the hover logic.
