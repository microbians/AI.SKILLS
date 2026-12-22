# AI.SKILLS

Skills, plugins, and tools for AI coding agents (OpenCode, Claude Code).

A collection of drop-in components that give AI agents persistent memory, safer coding habits, auto-generated documentation, and better local development workflows.

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  AI.SKILLS                                                      │
│                                                                 │
│  plugins/          hooks + engine + skill, own install.sh       │
│    - secretary/              Local LLM context summarizer       │
│                              + recall-on-demand ("remember?")   │
│    - safe-edit/              sed -i replacement: diff preview,  │
│                              backups + auto-prune (Node CLI)    │
│    - code-index/             Incremental symbol index +         │
│                              relational edge graph (SQLite)     │
│    - ship/                   One-run ship: checks, scrub,       │
│                              commit, push, CI + live watch      │
│    - edit-check/             Silent post-edit syntax/project    │
│                              check, speaks only on failure      │
│                                                                 │
│  skills/           instructions only (SKILL.md + references)    │
│    - gfx-perf/               Measured perf work: JS, Canvas2D,  │
│                              WebGPU                             │
│    - web-perf/               Pages: style, layout, paint,       │
│                              loading (HTML, CSS, DOM)           │
│    - ascii-art-diagrams/     Unicode diagram formatting rules   │
│    - defensive-development/  Verify-first coding practices      │
│    - project-structure/      Auto-gen directory structure docs  │
│    - project-api/            Auto-gen API reference docs        │
│    - secure-coding/          Security + data-integrity rules    │
│                                                                 │
│  tools/            standalone programs                          │
│    - microproxy/             <folder>.localhost for any server  │
│    - claude-launcher/        VS Code extension (Activity Bar +  │
│                              Status Bar launcher for Claude)    │
│                                                                 │
│  fonts/                      Meslo Code: Menlo spacing +        │
│                              ligatures + Nerd Fonts icons       │
│                                                                 │
│  claude-md/                  The global CLAUDE.md               │
│                                                                 │
│  boilerplate/                Project template + instructions    │
│                                                                 │
│  others/ (local only)                                           │
│    - microbrain/             Persistent SQLite memory system    │
│    - block-destructive/      Block destructive Bash commands    │
│    - opencodemlx/            Local AI coding assistant (MLX)    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Table of Contents

- [Plugins](#plugins)
  - [TheSecretary](#thesecretary) ⭐
  - [SafeEdit](#safeedit)
  - [CodeIndex](#codeindex)
  - [Ship](#ship)
  - [EditCheck](#editcheck)
- [Skills](#skills)
  - [GFXPerf](#gfxperf)
  - [WebPerf](#webperf)
  - [Defensive Development](#defensive-development)
  - [ASCII Art Diagrams](#ascii-art-diagrams)
  - [Project Structure](#project-structure)
  - [Project API](#project-api)
  - [Secure Coding](#secure-coding)
- [Others](#others)
  - [Microbrain](#microbrain)
  - [Block Destructive](#block-destructive)
- [Tools](#tools)
  - [Microproxy](#microproxy)
  - [Claude Launcher](#claude-launcher)
- [Fonts](#fonts)
  - [Meslo Code](#meslo-code)
- [OpenCode MLX](#opencode-mlx)
- [Boilerplate](#boilerplate)
- [Installation](#installation)
- [Compatibility](#compatibility)
- [Changelog](#changelog)
- [License](#license)

---

## Plugins

Change how Claude Code itself works: hooks that run on every session, an engine, and a skill with the rules. Each one has its own `install.sh`.


### TheSecretary

> [`plugins/secretary/`](plugins/secretary/) · [landing page](https://microbians.github.io/AI.SKILLS/plugins/secretary/)

Local LLM-powered conversation summarizer for Claude Code. Preserves context across `/clear` and session restarts using a small local model (Llama-3.2-3B-4bit, MLX), and auto-injects relevant past context when you ask "do you remember...?" (also "¿recuerdas...?" in Spanish).

```
┌───────────────────────────────────────────────────────┐
│                                                       │
│  TheSecretary                                         │
│                                                       │
│  Claude Code ──▶ Hooks ──▶ Local LLM + regex          │
│                                  │                    │
│                                  ▼                    │
│                            ┌───────────┐              │
│                            │ SQLite DB │              │
│                            │ summaries │              │
│                            │ memories  │              │
│                            │ notes     │              │
│                            │ reminders │              │
│                            └─────┬─────┘              │
│                                  │                    │
│  "do you remember X?" ───────────▶ search & inject    │
│  /clear               ───────────▶ restore context    │
│                                                       │
└───────────────────────────────────────────────────────┘
```

**Key features:**
- **Per-project storage (memory travels with the folder)** — each project keeps its own SQLite DB + bullets cache inside the project at `<projectRoot>/.claude/the-secretary/`; copy or sync the folder anywhere and its memory goes with it. Only items marked `global` live in the shared DB at `~/.claude/the-secretary/`. Legacy global data is migrated automatically (non-destructively) the first time a project opens
- **Verbatim conversation index (v2.5.0)** — every user/assistant message is read straight from Claude Code's transcripts by every hook (its own cursor, so no turn is skipped), stored whole in 800-char chunks with pasted screenshots saved to `images/`, and kept after Claude Code deletes the transcript. Search fuses FTS5 (literal) and sqlite-vec (meaning) with reciprocal rank fusion; exact matches always first. Upgrade: `index-turns --rebuild` once per project
- **Handoff wait after `/clear` (v2.8.0)** — an async SessionStart hook waits for the previous session's handoff and wakes Claude with it, so no first prompt is needed; a status line shows the wait
- **Local hooks (v2.9.0)** — machine-specific behaviour lives in `~/.claude/the-secretary/local/`, which `install.sh` never overwrites
- **`secretary` launcher (v2.13.0)** — start Claude with `secretary` (same arguments as `claude`); past the context limit the session is trimmed and reopened by itself with the prompt you just sent. `-limit 80` sets that session's limit in thousands
- **Status line (v2.14.0–v2.16.0)** — an animated `( ∵ᴖ ᴗ ᴖ∵ ) Secretary` face that never shifts the line, a context bar against the limit (`56K/500K`), model and effort, cost, 5 h / 7 d plan usage, prompt-cache minutes left and the account
- **Pick the summarizing AI from the chat (v2.11.0)** — `/secretary ai local | apple | claude [model] [--account <name | email | folder>]`; with several Claude accounts, `--account` finds one by config folder, email (with or without `@`) or a fragment of either
- **Recall-on-demand** — detects recall-style prompts (`do you remember`, `do you recall`, `remember when`, plus `¿recuerdas?` / `te acuerdas?` in Spanish) via UserPromptSubmit hook and auto-injects matching snippets from cache + DB before Claude replies
- **Chunked summarization + immediate LLM call** — conversation is broken into bounded chunks (every `summarize_every_n` tool calls, minimum `min_new_chars` of new content), each chunk is sent to the local LLM right away for a fresh summary, then stored with an incremental `chunk_index` in SQLite and appended to the per-project `.md` cache. This keeps every LLM call small and fast, prevents context blow-up, and ensures no long conversation is ever summarized in a single oversized request
- **Consolidation + compaction pass** — on session end / restore, chunks are consolidated into a single summary; if the merged summary exceeds the size budget, a second LLM pass compacts it under 3500 chars while preserving critical info
- Per-project pre-generated cache `.md` files for fast SessionStart restores
- PreCompact hook warns before Claude Code's native compaction, suggests `/clear` to use local summaries instead
- SessionStart hook injects saved summaries on `/clear`, `startup`, or `resume`
- Memories, notes, reminders with regex detection + bilingual date parsing (EN/ES)
- Global scope: memories, notes, and reminders can be shared across all projects
- SQLite storage for persistent summaries across sessions (per-project DB + attached global DB, unified `all_items` view)
- Configurable: model, summarization frequency (`summarize_every_n`), min content threshold (`min_new_chars`), token limits, remote LLM support

**Includes:** `summarize.mjs`, `secretary.mjs` (launcher, linked to `~/.local/bin/secretary`), `embed.py`, `start-llm.sh`, `config.json`, `inject-claude-md.mjs`, `hooks.json`, `statusline.json`, `install.sh`, `claude-md-snippet.md`, `skill/SKILL.md` (behavior rules skill, installed to `~/.claude/skills/secretary/`)

**Install path:** `~/.claude/the-secretary/` (engine, config, LLM; auto-migrates from legacy `~/.claude/summarizer/` on re-install). Project data lives in each project's `.claude/the-secretary/`.

**Requirements:** macOS/Linux, Node.js 18+, llama-server (llama.cpp) or MLX in PATH, ~1–15 GB disk for the summary model (sized by RAM; none with `provider: claude_cli`). Optional semantic search: a venv with `mlx-embeddings` (Apple Silicon, ~600 MB model) — see `plugins/secretary/INSTALL.md`

---

### SafeEdit

> [`plugins/safe-edit/`](plugins/safe-edit/)

Safer replacement for `sed -i`, `perl -i`, and `awk -i inplace` in Claude Code sessions. Ships as a Node CLI plus a `PreToolUse` hook that **blocks the dangerous commands** and points the agent at the safer one.

- **Dry-run by default** — shows a unified diff; `--apply` is opt-in
- **Backups to `.safe-edit-backups/<timestamp>/`** with auto-prune (default: keep 7 days, max 20 batches)
- **Literal match by default**, `--regex` opt-in (with `$1`/`$2`/`$&` backrefs)
- **Multiple globs in one invocation**
- **Hook only blocks WRITES** — read-only sed/awk/perl (`cat | sed`, `awk '{print}'`, `sed -n`) still work

**Includes:** `src/safe-edit.mjs`, `src/block-inplace-edit.mjs`, `hooks.json`, `install.sh`, `skill/SKILL.md`, `claude-md-snippet.md`

**Install path:** `~/.claude/safe-edit/` (CLI + hook), `~/.claude/skills/safe-edit/` (behavior rules).

**Requirements:** Node.js 18+, npm.

---

### CodeIndex

> [`plugins/code-index/`](plugins/code-index/) · [landing page](https://microbians.github.io/AI.SKILLS/plugins/code-index/)

A fast, incremental **symbol index** so the agent can answer *"where is `X` defined?"*, *"what references it?"*, and *"how does this project wire together?"* in milliseconds instead of reading thousands of files or spawning search agents on every change. Thin layer over **universal-ctags** (symbol extraction, ~150 languages) + **SQLite** (`node:sqlite`, symbols + a relational edge graph, queried in ms).

- **Per-project**, stored at `<project-root>/.claude/codeindex.db` (git root, else cwd)
- **Incremental** — only files whose content hash changed are re-parsed; a no-op reindex touches zero files
- **Auto-fresh** — a `SessionStart` hook reindexes each session; manual `index` / `index --full` available
- **Symbol commands:** `where` (also `where Class.member`), `refs`, `file`, `members`, `grep`, `stats`, `index`
- **Loose search** — `grep` takes plain words and finds a symbol by the words of its name (`_loadUser` → load, user), its doc or its signature, ranked by bm25 (FTS5, accents ignored); a misspelt name gets the closest names
- **Mixins** — a class whose methods are kept in other classes laid onto its prototype (`Object.assign(T.prototype, S.prototype)`, `mixInto(T, S)`, `applyMixins`) is indexed as one: members show `in Source → Target (mixin)`
- **Relational thread** (deterministic edge graph, no LLM): `callers` (who uses a symbol), `deps` (what a file imports + calls into), `arch` (module dependency map), `flow` (up/downstream of a module)
- **Lint** — deep modules, narrow interfaces (after [deslop-please](https://github.com/deterministic-machines/deslop-please)): `module-cycle`, `tangle`, `field-leak`, `shallow-module`, `hidden-modules`; runs at session start, and a `Stop` hook runs `lint --new` after a turn that edited files, handing Claude only the new problems, once
- **Also indexes** JS embedded in PHP/HTML templates; non-git projects fall back to a scoped file scan
- **Shortcut, not a replacement** — ctags indexes definitions; `refs` augments with a ripgrep textual scan

**Includes:** `src/codeindex.mjs`, `src/reindex-hook.mjs`, `src/lint-hook.mjs`, `hooks.json`, `install.sh`, `skill/SKILL.md`, `src/claude-md-snippet.md`

**Install path:** `~/.claude/codeindex/` (engine + hook), `~/.claude/skills/code-index/` (behavior rules).

**Requirements:** Node.js 22+ (built-in `node:sqlite`), universal-ctags (`brew install universal-ctags`).

---

### Ship

> [`plugins/ship/`](plugins/ship/)

A ship is always the same steps, and only two of them are decisions: which paths, and the message. `ship.sh` runs the rest as checks that pass silently or stop the run with their reason, so the agent is woken once, by the result, instead of thinking after every step.

```bash
bash ~/.claude/ship/ship.sh -m "<message>" <path>...   # or --all; run it in the background
```

- **Stage → project check → scrub → commit → push → watch**, stopping at the first failure
- **`.claude/ship-check.sh`** — the project's own rules (version bumps, files kept out of commits); may rewrite the index
- **Scrub** of the staged changes: home paths, your git email, databases, backups, env and memory files, the words in `.claude/ship-private.txt`, and keys and tokens through [`gitleaks`](https://github.com/gitleaks/gitleaks) (required: `brew install gitleaks`)
- **`deploy-watch.sh`** — every GitHub Actions run of the commit must pass, then the live URL (`.claude/ship.conf`) must answer and show the expected text; also runs alone
- One last line to act on: `SHIP OK …` or `SHIP FAILED (<step>): …`

**Includes:** `src/ship.sh`, `src/deploy-watch.sh`, `src/ship-scrub.mjs`, `install.sh`, `skill/SKILL.md`

**Install path:** `~/.claude/ship/`, `~/.claude/skills/ship/`.

**Requirements:** git, Node.js 18+, jq; `gh` for the CI watch.

---

### EditCheck

> [`plugins/edit-check/`](plugins/edit-check/)

A `PostToolUse` hook that checks every file the agent writes and says nothing when it passes: the agent is not spent reading "OK", and a broken file comes back as feedback on the edit that broke it.

- **Syntax by extension**, with each stack's own parser and no dependencies: JS (`node --check`), JSON, shell, Python, PHP, Swift
- **`.claude/edit-check.sh <file>`** — the project's own check (typecheck, lint, a test), from the nearest folder that has one
- Exit 2 with the error on failure, which Claude Code hands back to the agent

**Includes:** `src/edit-check.mjs`, `hooks.json`, `install.sh`, `skill/SKILL.md`

**Install path:** `~/.claude/edit-check/` (hook), `~/.claude/skills/edit-check/`.

**Requirements:** Node.js 18+.

---

## Skills

Skill files (`.md`) that teach the agent specific behaviors and workflows. Drop them into `.claude/skills/` or `.opencode/skills/` and the agent picks them up automatically.


### GFXPerf

> [`skills/gfx-perf/`](skills/gfx-perf/)

A skill for performance work on **graphics code in the browser** — JavaScript hot loops, Canvas2D and WebGPU. A method and a set of rules, not a tool: it makes the agent measure properly before and after, find the slow layer before touching it, and write down what was tried.

- **The loop:** reproduce and count → baseline → locate (script, garbage collection, state changes, fill rate, GPU) → change one thing → measure interleaved → keep or delete → write it down
- **Measuring:** a real browser on the real display (never headless), a button starts it, warm-up, a plain loop (never inside `requestAnimationFrame`), the median, variants interleaved, numbers shown on the page
- **JavaScript:** allocate nothing per frame — arrays, typed arrays and objects created once and reused —, do less before doing it faster, one shape per object and one kind per array
- **Canvas2D:** group by style, one path for many shapes, static layers cached, no readback in the frame
- **WebGPU:** pipelines, bind groups and buffers created once; one upload per buffer per frame; few draw calls and passes; fragments are the bill
- **Also ships:** a measuring harness for a page with a Run button, the findings log's format, and a script that downloads the WebGPU and WGSL specifications for local search

**Includes:** `skill/SKILL.md`, `skill/references/` (`javascript.md`, `canvas2d.md`, `webgpu.md`, `measuring.md`), `skill/templates/` (`measure.js`, `findings.md`), `skill/scripts/fetch-specs.sh`, `src/claude-md-snippet.md`, `install.sh`

**Install path:** `~/.claude/skills/gfx-perf/` (or a project's `.claude/skills/gfx-perf/` with `--project`).


### WebPerf

> [`skills/web-perf/`](skills/web-perf/)

A skill for performance work on **ordinary web pages** — the HTML, CSS and DOM JavaScript that make the browser style, lay out, paint and load. The sibling of GFXPerf, which keeps per-frame JavaScript loops, Canvas2D, WebGPU and the timing protocol.

- **The frame:** JavaScript → style → layout → paint → composite; a change runs from where it lands to the end, and costs (elements touched) × (work per element)
- **Style:** never change an inherited custom property, a class or an attribute on a container every frame — Safari restyles every descendant (106 ms → 3 ms per frame on a 3,000-row list); `@property { inherits: false }` and its WebKit caveat
- **Layout:** read geometry before writing styles, containment, layout in CSS instead of measured in JavaScript
- **Paint and composite:** animate `transform`/`opacity` only, no full-screen `backdrop-filter`, `will-change` only around an animation
- **Not rendered when not seen:** virtualized lists, `content-visibility: auto`
- **Events and tasks:** one update per frame, passive listeners, observers instead of polling, no task over 50 ms, per-frame values outside framework state
- **Loading:** the main image early and sized, lazy below the fold, deferred scripts, fonts, no layout shift
- **Measuring:** what to read in Chrome DevTools and Safari Web Inspector recordings, performance APIs, field data

**Includes:** `SKILL.md`, `references/` (`rendering.md`, `dom-and-events.md`, `loading.md`, `measuring.md`), `README.md`

**Install path:** `~/.claude/skills/web-perf/`, linked to the repo (`ln -s "$(pwd)/skills/web-perf" ~/.claude/skills/web-perf`); the global `CLAUDE.md` carries its "Web performance" section.


### Defensive Development

> [`skills/defensive-development/`](skills/defensive-development/)

A set of verification-first coding practices that prevent the most common AI agent mistakes: inventing property names, forgetting imports, calling methods that don't exist, and breaking code during refactors.

```
┌───────────────────────────────────────────────────────────────┐
│                                                               │
│  DEFENSIVE DEVELOPMENT                                        │
│                                                               │
│  Protocol: READ → MAP → LIST → PRESENT → WAIT → EXECUTE       │
│                                                               │
│  Before editing     Read the file first, verify API names     │
│  Before deleting    Confirmation based on line count          │
│  Before refactoring Grep ALL references across codebase       │
│  Before debugging   Add logs first, then change code          │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

**Key features:**
- READ-VERIFY protocol for every file operation
- API discovery rules: find properties, constructors, getters/setters before using them
- Safe refactoring: grep all references (code, tests, docs, config, comments)
- Deletion thresholds: 1-10 proceed, 11-50 explain, 51-100 justify, 100+ break down
- Debug first: add logs before changing code

**Includes:** `SKILL.md`, `README.md`

---

### ASCII Art Diagrams

> [`skills/ascii-art-diagrams/`](skills/ascii-art-diagrams/)

Rules for the agent to generate consistent, well-formatted ASCII diagrams using Unicode box-drawing characters.

```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│  Boxes     Equal-length lines, correct corners          │
│  Trees     │ spacers between siblings                   │
│  Arrows    Own line, never inline with text             │
│  Titles    ─── separators (not ═══)                     │
│  Font      Fira Code recommended, line-height 1         │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

**Includes:** `SKILL.md`, `README.md`

---

### Project Structure

> [`skills/project-structure/`](skills/project-structure/)

Self-healing skill that auto-generates and maintains a `.claude/structure.md` file documenting the project's directory tree, key files, their purposes, and relationships.

```
┌───────────────────────────────────────────────────────────┐
│                                                           │
│  PROJECT STRUCTURE SKILL                                  │
│                                                           │
│  1. Agent detects .claude/structure.md is missing         │
│     - Scans codebase with find + file analysis            │
│     - Builds annotated directory tree                     │
│     - Writes organized docs to .claude/structure.md       │
│                                                           │
│  2. Self-healing: regenerates when outdated               │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

**Includes:** `SKILL.md`, `README.md`

---

### Project API

> [`skills/project-api/`](skills/project-api/)

Self-healing skill that auto-generates and maintains a `.claude/api.md` reference documenting the project's public API: classes with methods, inheritance hierarchies, constructor parameters, and exported functions.

```
┌───────────────────────────────────────────────────────────┐
│                                                           │
│  PROJECT API SKILL                                        │
│                                                           │
│  Extracts:                                                │
│  - Class hierarchies (Parent -> Child)                    │
│  - Methods, constructors, getters/setters                 │
│  - Standalone exported functions with parameters          │
│                                                           │
│  Output: .claude/api.md                                   │
│  Self-healing: regenerates when missing or stale          │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

**Includes:** `SKILL.md`, `README.md`

---

### Secure Coding

> [`skills/secure-coding/`](skills/secure-coding/)

Security and data-integrity rules for server-side code. Distilled from a real audit that found a one-click admin-takeover CSRF, a `..` that reached a recursive delete, and three separate bugs that destroyed user content. Every rule is shown twice — **PHP** (classic server app) and **TypeScript / Next.js** (App Router, Drizzle) — because the same failure wears different clothes in each stack.

```
┌───────────────────────────────────────────────────────────┐
│                                                           │
│  FAIL CLOSED — missing info is never permission to act    │
│                                                           │
│  Writes    Empty payload never overwrites stored data     │
│  Auth      Unmapped action = strictest permission         │
│  CSRF      GET read-only, enforced by allowlist           │
│  Paths     Validate, resolve, verify containment          │
│  SQL       Allowlist identifiers, sync with live schema   │
│  Escape    Per-context: HTML is not JS is not URL         │
│                                                           │
│  Every rule maps to a bug that actually existed           │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

Also covers the auditing method itself: fan out over independent vectors, verify by reading the code before reporting, and reproduce before believing — a draft-leak finding tested false at first only because the database had no drafts.

**Includes:** `SKILL.md`, `README.md`

---

## Others

Full-featured plugins with runtime logic that hook into the agent's lifecycle events.


### Microbrain

> [`others/microbrain/`](others/microbrain/)

Persistent SQLite memory system for OpenCode. A single TypeScript file that registers custom tools and lifecycle hooks directly in the agent runtime.

```
┌───────────────────────────────────────────────────────────┐
│                  MICROBRAIN ARCHITECTURE                  │
├───────────────────────────────────────────────────────────┤
│                                                           │
│  PLUGIN (.opencode/plugins/microbrain.ts)                 │
│  - session.created: auto-load high-importance memories    │
│  - session.compacting: extract + save (LLM/heuristic)     │
│  - registers custom tools:                                │
│      memory_search   FTS5 full-text search                │
│      memory_save     insert/update with validation        │
│      memory_delete   delete memories by ID                │
│      memory_stats    overview of stored knowledge         │
│                                                           │
│  STORAGE                                                  │
│  - .opencode/memory.db (SQLite + FTS5)                    │
│                                                           │
│  OPTIONAL LLM                                             │
│  - .opencode/models/qwen2.5-0.5b-instruct-q4_k_m.gguf     │
│    (used for extraction on compaction, ~500MB)            │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

**Key features:**
- Auto-loads the 8 most important memories at session start
- Auto-extracts learnings before context compaction (LLM or heuristic fallback)
- FTS5 full-text search with filters by type, file, importance
- Auto-deduplication (updates if subject matches)
- Six memory types: `error`, `api`, `decision`, `pattern`, `context`, `preference`
- Bilingual pattern matching (English + Spanish)

**Includes:** `others/microbrain/plugins/microbrain.ts`, `others/microbrain/plugins/README.md`, `INSTALL.md`, `package.json.example`

**Requirements:** OpenCode with plugin support, Bun runtime, optionally Node.js >= 18 for LLM extraction

---

### Block Destructive

> [`others/block-destructive/`](others/block-destructive/)

A Claude Code `PreToolUse` hook that blocks destructive Bash commands — `rm -rf`, `git reset --hard`, `DROP TABLE`, `--no-verify`, and more — even in auto / bypass-permissions mode. Includes an `# approved` escape hatch for intentional destructive operations.

```
┌──────────────────────────────────────────────────────────────────┐
│                                                                  │
│  BLOCK-DESTRUCTIVE                                               │
│                                                                  │
│  Claude runs:     rm -rf /path/to/something                      │
│        │                                                         │
│        ▼                                                         │
│  Hook inspects:   matches "rm -rf" pattern                       │
│        │                                                         │
│        ▼                                                         │
│  Decision:        deny  →  Claude must re-plan or ask the user   │
│                                                                  │
│  Escape hatch:    rm -rf /path # approved    →  allowed          │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

**What it blocks:**
- Filesystem: `rm -rf`, `mkfs`, `dd if=…`, writes to `/dev/sd*|disk*|nvme*`
- Git: `reset --hard`, `push --force`, `clean -f`, `branch -D`, `checkout .`, `stash drop/clear`, any `--no-verify`
- SQL: `DROP TABLE/DATABASE/SCHEMA`, `TRUNCATE`, `DELETE`/`UPDATE` without `WHERE`
- DB CLIs: `dropdb`, mongo `dropDatabase()`/`deleteMany({})`, redis `FLUSHDB`/`FLUSHALL`

**Escape hatch:** append `# approved` to any command to skip all checks.

**Install:** `bash install.sh` (auto-merges hook into `~/.claude/settings.json`)

**Includes:** `src/block-destructive.sh`, `src/hooks.json`, `install.sh`, `INSTALL.md`, `README.md`

**Requirements:** `jq`, `node` (for installer), Claude Code

---

## Tools

Standalone programs for development workflows. They work without the agent; some ship a skill to control them.


### Microproxy

> [`tools/microproxy/`](tools/microproxy/)

Zero-config local subdomain routing with auto-start for any project type (PHP, Node, Python, static).

```
┌───────────────────────────────────────────────────────────┐
│                                                           │
│  MICROPROXY                                               │
│                                                           │
│  Browser -> myapp.localhost:80                            │
│          -> microproxy (ports 80 + 53, user, no root)     │
│          -> routes by Host header                         │
│          -> auto-starts server if not running             │
│          -> 127.0.0.1:PORT (your dev server)              │
│                                                           │
├───────────────────────────────────────────────────────────┤
│                                                           │
│  FEATURES                                                 │
│  - Finds servers started by hand (folder = subdomain)     │
│  - Auto-detect project type (PHP, Node, Python, static)   │
│  - Auto-start servers on first request                    │
│  - Persistent registry survives reboots                   │
│  - Idle cleanup after 15min inactivity                    │
│  - CLI tool: devproxy list/start/stop/remove              │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

**Includes:** `central/proxy.js`, `client/devproxy.js`, `central/install.sh`, `INSTALL.md`, `README.md`

**Requirements:** macOS, Node.js 18+

---

### Claude Launcher

> [`tools/claude-launcher/`](tools/claude-launcher/)

VS Code extension that adds one-click launchers for Claude Code in the Activity Bar (left) and the Status Bar (bottom). Opens Claude as an editor tab (not the terminal panel) with an optional `--dangerously-skip-permissions` flag, and keeps a live counter of open sessions.

```
┌─────────────────────────────────────────────────────────┐
│                                                         │
│  CLAUDE LAUNCHER (VS Code extension)                    │
│                                                         │
│  Activity Bar  ──▶  icon     ──▶  opens Claude tab      │
│  Status Bar    ──▶  Claude   ──▶  opens Claude tab      │
│                                                         │
│  Internally uses vscode.window.createTerminal with      │
│    location = TerminalLocation.Editor                   │
│    shellArgs = claude --dangerously-skip-permissions    │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

**Includes:** `extension.js`, `package.json`, `icon.svg`, `claude-terminal-launcher-0.1.0.vsix`, `INSTALL.md`, `README.md`, `LICENSE`

**Install:** `code --install-extension claude-terminal-launcher-0.1.0.vsix`

**Requirements:** VS Code 1.85+, Claude Code CLI (`claude`) in PATH

---

## Fonts

### Meslo Code

> [`fonts/`](fonts/) · [landing page](https://microbians.github.io/AI.SKILLS/fonts/)

A monospaced font for code: Meslo LG with Menlo's exact line spacing, Fira Code programming ligatures and the complete Nerd Fonts icon set (10,611 icons). Regular, Bold, Italic and Bold Italic, as desktop `.ttf` and web `.woff2` with a ready `@font-face` stylesheet. SIL Open Font License 1.1.

**Install:** download [`fonts/MesloCode.zip`](fonts/MesloCode.zip) and install the four `.ttf` files. Editor, terminal and web setup in [`fonts/README.md`](fonts/README.md); `fonts/build/build.sh` rebuilds everything from pinned sources.

---

## OpenCode MLX

> [`opencodemlx/`](opencodemlx/)

Local AI coding assistant powered by Apple Silicon. Runs Qwen3.5-4B with TurboQuant KV cache compression for fast, private inference on-device.

```
┌───────────────────────────────────────────────────────┐
│                                                       │
│  OpenCode MLX + TurboQuant                            │
│                                                       │
│  ┌─────────────────────────────────────────────────┐  │
│  │  OpenCode (TUI)                                 │  │
│  │  /v1/chat/completions + tool calling            │  │
│  ├─────────────────────────────────────────────────┤  │
│  │  MLX + TurboQuant Server (localhost:8899)       │  │
│  │  Qwen3.5-4B-MLX-8bit, KV cache 3-6x compress    │  │
│  │  Tool calling, document/codebase pre-loading    │  │
│  ├─────────────────────────────────────────────────┤  │
│  │  Apple Silicon GPU (Metal)                      │  │
│  └─────────────────────────────────────────────────┘  │
│                                                       │
└───────────────────────────────────────────────────────┘
```

**Key features:**
- ~78 tok/s prefill, ~42 tok/s decode on M4 Pro
- Up to 262K token context with TurboQuant 4-bit KV cache compression
- OpenAI-compatible API with streaming and tool calling
- Pre-load codebases or documents into KV cache for instant queries
- One-command installer with Python virtualenv

**Includes:** `server.py`, `install.sh`, `start-server.sh`, `stop-server.sh`, `status.sh`

**Requirements:** macOS with Apple Silicon, Python 3.11+, ~10 GB disk, 16 GB+ RAM (64 GB+ for full 256K context)

---

## Boilerplate

> [`boilerplate/`](boilerplate/)

Project template with configuration files and instructions. No pre-installed components -- you choose what to install.

```
┌───────────────────────────────────────────────────────────┐
│                                                           │
│  BOILERPLATE                                              │
│                                                           │
│  - AGENTS.md      Agent instructions template             │
│  - .gitignore     Standard ignores for agent projects     │
│  - tasks/         Planning docs folder                    │
│  - SETUP.md       Step-by-step install guide              │
│                                                           │
│  Placeholders: {{PROJECT_NAME}}, {{TECH_STACK}}, {{PORT}} │
│                                                           │
└───────────────────────────────────────────────────────────┘
```

**Quick start:**
```bash
cp boilerplate/AGENTS.md /path/to/your/project/
cp boilerplate/.gitignore /path/to/your/project/
mkdir -p /path/to/your/project/.opencode/skills
mkdir -p /path/to/your/project/.opencode/plugins
ln -s .opencode .claude
# Install skills/plugins you need (see boilerplate/SETUP.md)
```

See [`boilerplate/SETUP.md`](boilerplate/SETUP.md) for the full guide.

---

## Installation

Each component has its own installation docs. General pattern:

```bash
# Skills -- copy to your project's .claude/skills/ or .opencode/skills/
mkdir -p /path/to/project/.claude/skills
cp -r skills/defensive-development /path/to/project/.claude/skills/

# Plugins -- copy to .opencode/plugins/
mkdir -p /path/to/project/.opencode/plugins
cp others/microbrain/plugins/microbrain.ts /path/to/project/.opencode/plugins/

# Symlink for Claude Code compatibility
cd /path/to/project && ln -s .opencode .claude
```

Or use the [boilerplate](#boilerplate) to get everything set up at once.

---

## Compatibility

```
┌──────────────┬────────────────────────────────────────────────┐
│  Platform    │  Support                                       │
├──────────────┼────────────────────────────────────────────────┤
│  OpenCode    │  Native (.opencode/skills/ and /plugins/)      │
│  Claude Code │  Via .claude/ symlink to .opencode/            │
│  macOS       │  Full support (tools require lsof, pfctl)      │
│  Linux       │  Skills and plugins work. Tools are macOS-only │
└──────────────┴────────────────────────────────────────────────┘
```

---

## Changelog

| Date       | Change                                                                                      |
|------------|---------------------------------------------------------------------------------------------|
| 2026-12-22 | CLAUDE.Global v1.7.1: waits always end — polling uses a fixed number of tries instead of `until`/`while` + `sleep`, a background command is never waited for (its end is notified), events go through the `Monitor` tool, and `pgrep -f` is never a wait condition |
| 2026-12-22 | CodeIndex v1.6.4: a session opened in the home folder no longer hangs indexing the whole account — the home folder, the disk's root and folders above home are skipped; one run per project, and one stuck for over 5 minutes is killed by the next; a dead run's progress bar no longer shows |
| 2026-12-22 | TheSecretary v2.35.0: to-do lists — named, per project, what is done next to what is left, shown at session start — and everything Secretary does as tools Claude can call (MCP server `secretary`) |
| 2026-12-22 | TheSecretary v2.34.0: Claude can take notes — `note` (Markdown, images), `notes` and `forget <id>` on the same index; in a session with no task tool they are the task list |
| 2026-12-18 | TheSecretary v2.33.1: finished shells no longer stay in the status line — a row shows only while a process holds the command's output file open |
| 2026-12-18 | TheSecretary v2.33.0: each shell command still running gets a row under the status line, with its description and the last line it printed |
| 2026-12-18 | CLAUDE.Global v1.7.0: written telegraphically — the same rules, banned phrases and commands with the explanations and repeats cut, grouped by topic (Language, Obey, Output, Investigate, Design, Editing, Shell & tools, Files, Servers, Ship) and one "Skills to load first" list; 18 KB → 14.5 KB. The secretary, secure-coding and gfx-perf snippets match their sections |
| 2026-12-18 | CLAUDE.Global v1.6.0: 26 KB → 18 KB in context every turn — situational rules moved to skills loaded when needed, each left as one line saying when: Subagents, UIRules, FTPTransfer, DevServer, ToolsUpdateCheck (new, v1.0.0); the CodeIndex, GFXPerf and WebPerf sections cut to their trigger line |
| 2026-12-18 | Skills load less context: every description cut to one or two sentences (the part always in context), and the long skills keep only their rules in `SKILL.md` with the detail in `references/*.md`, read when needed — ASCIIArtDiagrams v1.1.0, SecureCoding v1.1.0, DefensiveDevelopment v1.1.0, TheSecretary, CodeIndex v1.6.3, SafeEdit v1.0.1, GumroadPublish v1.2.0. TheSecretary v2.32.0: no summary every 15 tool calls — the hook indexes each turn verbatim and each tool call as an `[event]` row (file edited, command run, its last line or error), with no model; the handoff is the one summary per session. ProjectAPI v1.1.0 and ProjectStructure v1.1.0: the generators are scripts (`scripts/generate-*.sh`) instead of text to copy. GFXPerf v1.2.3, WebPerf v1.0.1, Ship v1.1.1, EditCheck v1.0.1: shorter descriptions. Installers copy the whole skill folder |
| 2026-12-16 | TheSecretary v2.30.0: a renamed or moved project keeps its memory — on open, stored paths outside the root that no longer exist are rewritten to the new root (summaries, turns, image paths), Claude Code's transcripts move to the new projects folder, and session start says so once (`📦 Proyecto renombrado`); a path that still exists is a copy and is left alone |
| 2026-12-16 | Ship v1.1.0: the scrub finds keys and tokens with gitleaks and its maintained rules instead of hand-written patterns; no gitleaks refuses the commit. CLAUDE.Global v1.5.5: which CLI tool to reach for (`fd`, `rg`, `yq`, `jq`, `difft`, `hyperfine`, `lnav`), installed together with gitleaks from `claude-md/Brewfile` (`brew bundle --file=claude-md/Brewfile`); `check-versions.sh` lists any that are missing |
| 2026-12-09 | CLAUDE.Global v1.5.2: scripts are Node or Python, never Perl (not even read-only one-liners); backups of anything on an external disk go to a `backups/` folder at that disk's root, never `~/backups` or inside a repo |
| 2026-12-04 | CLAUDE.Global v1.5.1: dev servers outlive the session — one `scripts/dev-server.sh start|stop|restart|status|log` per project, any stack, started detached in a session of its own (never a session background task), reusing this project's server, with a watcher that stops it after 30 min with no Claude Code session open in the project |
| 2026-12-04 | CLAUDE.Global v1.5.0: "Agents" section — agents only when asked; you design, the agent executes; every brief carries the user's words, the standing decisions, first steps, context, a definition of done with no escape hatch, verification and constraints; every delivery is certified against the ask and the code before it is relayed. Behavior rule: every ship/deploy is watched to the end |
| 2026-11-26 | CodeIndex v1.6.2: outside a git repo the index honors `.gitignore` patterns at any depth and nested `.gitignore` files; build/vendor folders (`.next`, `.turbo`, `build`, `out`, `coverage`, `dist`, `node_modules`) are skipped at any depth |
| 2026-11-25 | CodeIndex v1.6.1: the Stop hook lints in the background and no longer holds up the end of a turn; the problems it finds are handed over at the next turn's end |
| 2026-11-25 | CodeIndex v1.6.0: `field-leak` looks at every file and lists who reads a leaked field, fields a class hands out on purpose are declared with `@contract-fields`, `shallow-module` counts all of a file's methods, the Stop hook runs only `module-cycle` and `tangle` and raises a problem again only if it grows, `lint --all` / `--json` show everything |
| 2026-11-24 | TheSecretary v2.26.2: a session opened right after closing a window mid-turn resumes from that turn — restore adds the verbatim tail of the previous session when its own handoff is still being written |
| 2026-11-24 | CodeIndex v1.5.1: `lint` leaves test files out — a test exercising a module's whole interface is not a client, so it no longer raises `shallow-module` (or any other rule) |
| 2026-11-24 | CodeIndex v1.5.0: `hidden-modules` lint rule — a big file whose functions fall into groups that never call each other (most-called shared helpers set aside first); `field-leak` counts writes and reaching into a field, not plain reads; the landing presents CodeIndex as an opinionated linter too |
| 2026-11-24 | CodeIndex v1.4.0: `lint` — deep modules, narrow interfaces (`module-cycle`, `tangle`, `field-leak`, `shallow-module`); the session-start hook lints the whole project, and a `Stop` hook runs `lint --new` after a turn that edited files. CLAUDE.Global v1.4.12: `lint` in the CodeIndex commands |
| 2026-11-18 | Add WebPerf v1.0.0: performance method and rules for web pages (HTML, CSS, DOM JavaScript) — the frame pipeline, style recalculation and inherited custom properties, forced layout, compositing-only animation, content-visibility and virtualization, events and long tasks, loading, Safari traps, measuring in Chrome and Safari. CLAUDE.Global v1.4.13: "Web performance" section |
| 2026-11-23 | TheSecretary v2.26.1: a `/secretary send` message is shown once — a later session start or `/clear` no longer repeats it |
| 2026-11-23 | TheSecretary v2.26.0: `/secretary send <project> <message>` leaves a message for another project — shown at its next session start, or delivered to its open sessions |
| 2026-11-22 | TheSecretary v2.25.1: the `secretary` launcher waits for the next typed prompt instead of restarting while Claude or a background agent is working |
| 2026-11-20 | TheSecretary v2.25.0: `/secretary account <name>` moves the running session to another Claude account without losing its context (the `secretary` launcher copies the transcript and resumes it there) |
| 2026-11-16 | TheSecretary v2.24.1: the status line face turns nervous (amber bar) only when one bar cell is left before the clear mark, not at 75% of the limit |
| 2026-11-14 | TheSecretary v2.24.0: its background sync (the turn and vector indexes refreshed at session start) shows its own progress bar in the status line, next to CodeIndex's instead of hidden by it |
| 2026-11-13 | TheSecretary v2.23.0: uses CodeIndex when installed — indexing progress bar in the status line, handoff names the functions each changed file's edits touched, a symbol search also finds turns about its file. CodeIndex v1.3.0: `read.mjs` read side for other tools, `.claude/codeindex.progress` while indexing. Search helpers shared in `lib/search.mjs` |
| 2026-11-13 | CodeIndex v1.2.0: loose `grep` (several plain words, matched as prefixes of a name's words, its doc or signature; FTS5 + bm25, accents ignored; typos → closest names, also on a `where` miss). v1.1.0: mixins — `where Class.member`, `members <Class>`, mixed-in members shown as `in Source → Target (mixin)`. CLAUDE.Global v1.4.8 |
| 2026-10-30 | TheSecretary v2.18.0: softer status line palette; context bar on a gray background with the solid end at the head and a centered limit mark |
| 2026-10-30 | TheSecretary v2.17.0: no more macOS notifications; "memory recovered" and "handoff included" show for 15 s in the status line after the face and `Secretary` |
| 2026-10-30 | TheSecretary v2.16.0: status line face `( ∵ᴖ ᴗ ᴖ∵ )` with blinks and gestures, always the same width; shorter context bar; launcher documented in the install steps |
| 2026-10-30 | TheSecretary v2.15.0: status line starts with an animated `(·_·) Secretary` face that blinks and now and then plays a short gesture without shifting the line |
| 2026-10-30 | TheSecretary v2.14.0: status line shows context against the limit (`56K/500K`), model and effort, cost, 5 h / 7 d plan usage, prompt-cache minutes left and the account |
| 2026-10-30 | TheSecretary v2.13.0: `secretary` launcher — start with `secretary` (same arguments as `claude`) and a trimmed session reopens by itself with the prompt just sent; status line shows the account |
| 2026-10-28 | TheSecretary v2.11.0: `/secretary ai` shows or switches the summarizing AI (`local`, `apple`, `claude [model]`) and, with `--account`, which Claude account the CLI bills (by folder, email or fragment); the skill is renamed `the-secretary` → `secretary`; off-project sessions get one `OFF-PROJECT:` line instead of the handoff. GFXPerf v1.2.0. CLAUDE.Global v1.4.0: The Secretary section marker bumped to `secretary` v2.11.0 |
| 2026-10-16 | TheSecretary v2.10.0: after `/clear`, restore injects the verbatim end of the previous conversation (~5000 chars) so Claude can tell whether it broke off mid-task; the "Memory recovered" notification waits for the previous handoff to land. CLAUDE.Global v1.3.3: The Secretary section marker bumped to v2.10.0 |
| 2026-10-11 | Add GFXPerf v1.0.0: performance method and rules for graphics code in the browser (JavaScript, Canvas2D, WebGPU), with a measuring harness, a findings log format and a WebGPU / WGSL specification fetcher |
| 2026-10-10 | TheSecretary v2.9.8: short LLM answers (intents, ids to forget, notification blurb) are no longer discarded as empty summaries; docs brought in line with the code (model table by RAM, hook table, installer steps). CLAUDE.Global v1.3.2: two rules added (read what an edit refers to first; hover-revealed controls toggle `visibility`) |
| 2026-10-09 | TheSecretary v2.8.0–v2.9.7: handoff wait after `/clear` (async `await-handoff --rewake` hook + status line), local hooks folder, idle reaper for the shared LLM server, `claude_cli` provider no longer spawns itself, recall and "where were we" questions answered from the skill and the handoff — see `TheSecretary/README.md` changelog |
| 2026-09-25 | TheSecretary v2.5.0: transcript as source of truth — index reads transcripts with its own cursor from every hook (pure-chat turns were dropped), full turns in 800-char chunks, pasted screenshots persisted, `index-turns --rebuild`; search fuses FTS5 + vectors (RRF, exact-first, dedupe), vector floor 0.62 → 0.5; INSTALL.md rewritten (hooks from `hooks.json`, embedding venv, upgrade steps) |
| 2026-07-22 | TheSecretary: per-project storage — DB + bullets cache move into `<projectRoot>/.claude/the-secretary/` so memory travels with the folder; global DB keeps only `global` items (attached via unified `all_items` view); filesystem-based project-root resolution; automatic non-destructive migration from the old global DB and legacy cache |
| 2026-07-09 | CLAUDE.Global: restructure behavior rules as terse headline + enforcement detail        |
| 2026-06-22 | CodeIndex: relational edge graph (`callers`/`deps`/`arch`/`flow`), JS embedded in PHP/HTML templates, hardened non-git fallback + OOM/large-line guards |
| 2026-06-22 | Add CodeIndex plugin: incremental symbol index with signatures + doc hints (`where`/`refs`/`file`/`grep`/`stats`) |
| 2026-04-22 | TheSecretary: chunked LLM summarization — conversation split into bounded chunks (every N tool calls / min M chars), each chunk sent to the local LLM immediately for a fresh summary, stored with incremental `chunk_index` in SQLite + per-project `.md` cache. Consolidation pass merges chunks on session end; second LLM pass compacts if merged summary exceeds size budget. Keeps every call small, prevents context blow-up, no oversized single-shot summaries |
| 2026-04-22 | TheSecretary: use Llama-3.2-3B-4bit (MLX) on all chips, drop chip-based model gating         |
| 2026-04-22 | TheSecretary: optimize startup for low-power machines (M1 base)                              |
| 2026-04-20 | TheSecretary: English context blurb in session-end notification                              |
| 2026-04-17 | TheSecretary: recall-on-demand — UserPromptSubmit hook auto-injects context when user asks "do you remember?" (EN) or "¿recuerdas?" (ES), with cache-first + DB fallback search |
| 2026-04-17 | Add claude-launcher tool: VS Code extension with Activity Bar + Status Bar launchers for Claude Code |
| 2026-04-17 | Add block-destructive plugin: PreToolUse hook to block dangerous Bash commands with `# approved` escape hatch |
| 2026-04-16 | TheSecretary: per-project pre-generated cache to speed up SessionStart restores              |
| 2026-04-05 | devproxy: auto-start servers, persistent project registry, CLI tool, multi-language support  |
| 2026-04-05 | TheSecretary: global scope for memories, notes, and reminders across all projects            |
| 2026-04-01 | Add OpenCode MLX: local AI coding assistant with TurboQuant on Apple Silicon                  |
| 2026-03-30 | Add TheSecretary: local LLM context summarizer for Claude Code                               |
| 2026-03-18 | devproxy: retry with backoff, styled error page, route naming support                       |
| 2026-03-18 | ASCII skill: add character count verification rule (Rule 8)                                 |
| 2026-03-12 | devproxy: replace pfctl with LaunchDaemon listening directly on port 80                     |
| 2026-03-12 | Restructure microlocalhostproxy into central/client modules with install script             |
| 2026-03-10 | Unify all tree structures to Unicode characters and fix box widths                          |
| 2026-03-10 | Rewrite all READMEs with ASCII art diagrams using Unicode box-drawing characters            |
| 2026-03-10 | Initial release: skills, plugins, tools, and boilerplate for AI coding agents               |

---

## License

MIT
