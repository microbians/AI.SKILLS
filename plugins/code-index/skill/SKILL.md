---
name: code-index
description: Per-project symbol index (SQLite + ctags). Use BEFORE Read/Grep or a search agent to find where a class or function is defined, who calls it, and how modules depend on each other.
version: 1.6.4
updated: 2026-12-18
license: MIT
metadata:
  type: code-intelligence
  output: .claude/codeindex.db
  scope: all-codebases
---

# CodeIndex

Query the index instead of reading files to find *where* something lives: it answers `file:line (kind)` with signature and one-line doc. Then Read exactly that spot. A SessionStart hook reindexes incrementally, so it is normally fresh. Runs from anywhere inside the repo (git root, else cwd).

## Commands

```bash
CI="node ~/.claude/codeindex/codeindex.mjs"
$CI where <Name>          # definitions: file:line (kind) + doc; <Class.name> for one member
$CI refs <Name>           # definitions + every textual reference
$CI file <path>           # symbols defined in one file
$CI members <Class>       # every member, mixins included
$CI grep <words…>         # loose search over name words, doc, signature; typos → closest names
$CI callers <Name>        # who uses it — run before changing or removing
$CI deps <file>           # what a file imports + local files it calls into
$CI arch                  # module dependency map
$CI flow <module>         # up/downstream of a module
$CI lint [rule…] [path…]  # structural smells (exit 1 when found); --new, --all, --json
$CI stats                 # files, symbols, edges, languages, freshness
$CI index [--full]        # incremental reindex (after creating files) / full rebuild
```

`where`/`callers` are ground truth; `arch`/`flow` are name-matched hints (noisy where subprojects share names like `init`).

## Lint

Rules: `module-cycle`, `tangle`, `field-leak`, `shallow-module`, `hidden-modules`. After a turn that edited files a Stop hook runs `lint --new module-cycle tangle` in the background; the next turn receives the new or grown problems: fix them if a recent change introduced them, else tell the user in one line. Rule meanings, `@contract-fields`, and how to fix each from first principles: `references/lint.md`.

## More

- How `grep` ranks, and how mixed-in class members are found: `references/search-and-mixins.md`.
- A `where` miss on a symbol you just wrote → `index`; stale after a big refactor → `index --full`; what gets indexed and the known limits: `references/freshness-limits.md`.
