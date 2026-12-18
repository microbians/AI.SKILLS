---
name: ascii-art-diagrams
description: Rules for diagrams drawn with Unicode box-drawing characters (boxes, trees, flow charts).
version: 1.1.0
updated: 2026-12-18
license: MIT
compatibility: opencode
metadata:
  type: formatting
  font: Fira Code
---

# ASCII Art Diagrams

## Rules

1. **Unicode box-drawing only**: `┌ ┐ └ ┘ ─ │ ├ ┤ ┬ ┴ ┼`, never `+ - |`.
2. **Every line of a box has the same character count**; pad with spaces before the right `│`.
3. **At least 2 spaces** between content and border; content compact (line-height 1), no spacer lines between text lines.
4. **No tree connectors (`├── └──`) mixed with text inside a `│…│` box**: they misalign on GitHub. Inside boxes use a nested box, indentation or `-` bullets.
5. **Standalone trees**: `├──` has more siblings below, `└──` is the last; `│` continues while siblings follow; nested levels indented 4 spaces.
6. **Flow**: arrows `▼ ▲ ◀ ▶` on their own line between boxes; horizontal connector `──▶──`; YES/NO labels beside the branch.

## Mandatory check — before showing any box

Count REAL characters, never bytes (`wc -c`, `awk length` count bytes). Every line of a box must print the same number:

```bash
python3 -c "
import sys
for ln in sys.stdin: print(f'{len(ln.rstrip(chr(10))):3d}: {ln}', end='')
" <<'EOF'
┌──────────┐
│  text    │
└──────────┘
EOF
```

On a file: `python3 -c "for i,l in enumerate(open('F').readlines()[A:B],A+1): print(i,len(l.rstrip(chr(10))),l,end='')"`. A different number → fix the spaces, re-run until equal.

## Patterns

Flow charts with branches and return lines, procedural trees, labeled note boxes, info boxes with trees, section titles, shade grids (`░ ▒ ▓ █`) and the full character reference: `references/patterns.md`.
