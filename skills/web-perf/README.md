# WebPerf

A skill for AI agents doing performance work on ordinary web pages: the HTML,
CSS and DOM JavaScript that make the browser style, lay out, paint and load.
It loads as `web-perf`. Its sibling `gfx-perf` covers per-frame JavaScript
loops, Canvas2D and WebGPU, and the timing protocol both use.

## What is it

A method and a set of rules, not a tool. It makes the agent:

1. **Record before changing anything** — in Chrome DevTools or Safari Web
   Inspector — and find which step of the frame (script, style, layout,
   paint, composite) or of loading is long.
2. **Remove work instead of speeding it up** — fewer elements touched,
   fewer times per frame, nothing rendered that is not seen.
3. **Check Safari**, where several of these costs are much worse.

## What it covers

| Area | Reference | The headline |
|------|-----------|--------------|
| Method | [`SKILL.md`](SKILL.md) | The frame pipeline, a symptom → cause table, the rules by step |
| Rendering | [`references/rendering.md`](references/rendering.md) | Never change an inherited custom property or a class on a container every frame; animate `transform`/`opacity`; no full-screen `backdrop-filter`; virtualize and `content-visibility` |
| DOM and events | [`references/dom-and-events.md`](references/dom-and-events.md) | Read then write; one update per frame; passive listeners; observers; no task over 50 ms; per-frame values outside framework state |
| Loading | [`references/loading.md`](references/loading.md) | LCP image early and sized, lazy below the fold, deferred scripts, fonts, no layout shift |
| Measuring | [`references/measuring.md`](references/measuring.md) | What to read in a recording in each browser, performance APIs, field data |

## Install

Linked, so it is always the repo's version:

```bash
ln -s "$(pwd)/skills/web-perf" ~/.claude/skills/web-perf
```

The global `CLAUDE.md` (`claude-md/`) carries the "Web performance" section
that makes the agent load it without being asked.
