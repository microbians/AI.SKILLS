---
name: secretary
description: AI-powered context persistence for Claude Code — keeps ONE flat index per project (no memory types) plus conversation summaries, via local LLM hooks and SQLite. Use whenever the user mentions remembering/forgetting something, taking notes, or asks recall questions ("recuerda que...", "olvida que...", "anota...", "borra la nota...", "avísame...", "recuérdame...", "cancela el recordatorio...", "qué recuerdas?", "muestra mis notas", "show my reminders", "remember that...", "forget...", "take note...", "remind me...", "do you remember...?"). Runs entirely in background via hooks; this skill defines the behavior rules and recall commands Claude must follow when interacting with it.
argument-hint: "[ai [local | apple | claude [model] [--account <name | email | folder>]] | account <name | email | folder> | trim]"
version: 2.31.1
updated: 2026-12-16
license: MIT
---

# The Secretary

A local-LLM secretary that auto-summarizes the conversation, captures anything the user asks to save via regex on every tool call, and injects context at session start. It runs entirely in background — Claude does not trigger it manually, but must follow the rules below when responding.

**One flat index, no memory types.** Facts, notes and reminders are not separate categories: every saved item is one row in the same index, stored under the `session_id` of the session that created it — exactly like an automatic summary. There is no due date, no status and no lifecycle.

## Behavior rules

- **DO NOT use Claude's built-in memory.** All persistence is The Secretary (summarizer hooks + SQLite per project at `<projectRoot>/.claude/the-secretary/summaries.db`; items marked "global" live in `~/.claude/the-secretary/summaries.db`).
- **Trust injected context.** When the user asks about previous sessions ("qué hicimos?", "última sesión", "por dónde vamos?", "dónde lo dejamos?", "what did we do?", "where were we?"), respond from the context already injected at session start (the full persisted file when the preview is truncated) — do not re-search files or run commands (`git status`, grep) unless the context is missing.
- **Project first.** "Por dónde vamos" is about the PROJECT. Answer from the latest handoff with project work; anything outside the project (shell config, Claude/tooling setup, accounts, other folders — the `↪ Outside the project` section, `OFF-PROJECT:` lines) gets at most one short line at the end. A search whose hits are off-project is not an answer: look for the project's work.
- **After `/clear`, the verbatim tail is the latest state.** The previous session's closing summary may still be running; nothing waits for it. The `🧵 End of the previous conversation` block is newer than any stored handoff: answer "por dónde vamos" from it first. When the summary lands later, a prompt receives `## 📥 The Secretary: contexto nuevo disponible`.
- **Items under `## Saved items (NEVER ignore these)`** must always be respected.
- **When the user asks "qué recuerdas?", "muestra mis notas", "what do you remember"**: run the recall command below and show its output as the response.
- **`/secretary ai [args]`** (or "qué IA usa el secretary", "cambia el secretary a apple/claude/local"): run `node ~/.claude/the-secretary/summarize.mjs backend [args]` and reply with its output line only. Args: none (show current) | `local` | `apple` | `claude [model] [--account <name | email | folder>]`.
- **`/secretary limit [off|on|<K>]`** (or "salta el límite", "quita el límite del secretary", "vuelve a poner el límite", "pon el límite a 300"): run `node ~/.claude/the-secretary/summarize.mjs limit [off|on|<K>]` and reply with its output line only. For the current session only: `off` skips the context clear limit (no trim, no relaunch, no `/clear` advice), `on` goes back to the default, a number sets it in thousands of tokens (`300` = 300K); no arg shows it.
- **`/trim`** (alias `recorta`) and **`/clean`** (alias `limpia`): handled by the UserPromptSubmit hook. Under the `secretary` launcher `/trim` stops Claude, lists the session's prompts in the terminal (↑↓, Enter, Esc) and cuts everything before the one chosen; `/clean` cuts to the last half of the context limit. Both then resume the session. Never reach you; if they do, tell the user to start Claude with `secretary`.
- **`/secretary account <name>`** (alias `cuenta`): handled by the UserPromptSubmit hook, which reopens the session under that account (only under the `secretary` launcher) and shows its own line. Never reaches you; if it does, tell the user to start Claude with `secretary`.
- **Plan usage.** At 95% of the 5-hour or 7-day usage a `## ⏳ The Secretary` notice gives the percentage and the reset time. Write down what is done and what is next, then keep working: Claude Code waits for the reset and continues a turn the limit cut (`autoContinueAtUsageLimit`, on by default), never one that ended on its own. Asked to work through the night or to go on after the reset, do not answer that you cannot: say that it continues by itself while the session stays open.
- **`/secretary status`** (or "estado del secretary"): run `node ~/.claude/the-secretary/summarize.mjs status` and show its output as is.
- **`/secretary summary|resumen|diario [fecha]`** (or "qué hice esta semana", "diario del mes pasado"): run `node ~/.claude/the-secretary/summarize.mjs summary [fecha]` (the date words as given: `ayer`, `la semana pasada`, `en octubre`…; none = last 7 days) and show its output as is. No AI call: it reads the handoffs.
- **`/secretary recall decisiones|reglas|pendiente|hecho`** (or "qué decidimos", "qué reglas hay", "qué queda pendiente"): run `echo '{"cwd":"'$(pwd)'"}' | node ~/.claude/the-secretary/summarize.mjs recall <filter>` and show its output as is. English works too: `decisions`, `rules`, `pending`, `done`.
- **`/secretary export [file]`** / **`/secretary import <file>`**: run `node ~/.claude/the-secretary/summarize.mjs export [file]` (default `./secretary-notes.md`) or `node ~/.claude/the-secretary/summarize.mjs import <file>` and reply with its output line only.
- **`/secretary send <project> <message>`** (or "avisa a <proyecto> de que…", "dile a <proyecto> que…", "tell <project> that…"): run `node ~/.claude/the-secretary/summarize.mjs send <project> "<message>"` with the message written self-contained (what was solved, where, what the other project must change). `<project>` is a folder name or path; no match lists the known projects — ask which. The message becomes a ⏰ reminder in that project, shown once. If the output lists open sessions there, also `SendMessage` each one the same message so it acts now — to the `ListAgents` row with that name AND that "started N ago" (`name [ref]`); names repeat across projects, so never by name alone. Reply with one line.
- **`📨 De <project>:`** items are messages from another project: treat them like any ⏰ reminder, and drop them once handled.
- **`## 📦 Proyecto renombrado`** at session start: tell the user in one line that the memory moved from the old path to the new one.
- **`## ⏰ Avisos pendientes`** at session start: tell the user each one in one line in your first reply. They stay until the user drops them ("ya hice…", "cancela el recordatorio…").

## Recall commands (run on user request)

```bash
# The whole index (saved items + context):
echo '{"cwd":"'$(pwd)'"}' | node ~/.claude/the-secretary/summarize.mjs recall

# Free-text search across cache + DB (on-demand):
node ~/.claude/the-secretary/summarize.mjs search "query"

# Re-read every transcript still on disk into the index (fills gaps, idempotent):
node ~/.claude/the-secretary/summarize.mjs index-turns --rebuild

# Force an immediate summary:
node ~/.claude/the-secretary/summarize.mjs force

# Inject arbitrary context:
node ~/.claude/the-secretary/summarize.mjs inject --text "your context here"
```

## Searching the memory (how to read the results)

**Dates narrow the search.** A date in the query limits it to that span (local time):
"hoy", "ayer", "anteayer", "el martes (pasado)", "la semana pasada", "esta semana", "este mes",
"el mes pasado", "hace 3 días", "los últimos 5 días", "el 5 de octubre", "en octubre", "28/10",
"2026-10-28", and the English forms ("yesterday", "last tuesday", "2 days ago"…). The other
words are what is searched: `search "microproxy ayer"` = microproxy, only yesterday. A query
that is only a date (`search "qué hicimos el lunes"`) returns that span's session handoffs.
No result for a date means nothing was recorded in this project that day — say so.

`search` returns hits tagged by how they were found. The tag decides how much they prove:

- `[said]` / `[turn]` — **literal FTS5 match**. These words were actually written. This is
  evidence: use it to confirm something was really discussed.
- `[cache]` — an LLM-written summary. Paraphrased, so wording may differ from what was said.
- `[said~]` / `[turn~]` — **approximate (vector) match**: found by meaning, not by words. It
  means "similar wording exists", NOT "this was discussed". Never cite it as proof; quote it
  only as a lead, and say it is approximate.

**No literal results is a real answer.** No `[said]`/`[turn]` hit means the phrase is not in
the memory — report that plainly instead of passing a `~` hit off as a quote.

**The index is the whole conversation, verbatim.** Every user and assistant message of every
session is stored in full (in chunks), read straight from Claude Code's transcripts — it
outlives their 30-day cleanup. Before digging through `~/.claude/projects/*.jsonl` by hand,
search the index: it holds the same text and answers in milliseconds.

**Screenshots are kept.** An image pasted in a message is saved under
`<projectRoot>/.claude/the-secretary/images/` and the turn carries `[imagen: <path>]`. When a
hit shows one and the answer may be in the picture, open that path with Read.

## Triggers (auto-detected by hooks — Claude does not invoke these)

- **Save (all of these write ONE item into the index):** "Recuerda que..." / "Remember that..." / "Toma nota..." / "Anota..." / "Apunta..." / "Take note..." / "Avísame..." / "Recuérdame..." / "Pon un recordatorio..." / "Remind me..."
- **Dates on a saved item:** a reminder ("avísame el lunes…", "recuérdame mañana…", "remind me next friday…") is due on the day it names and shows up under `⏰ Avisos pendientes` from then on. "hasta <fecha>" / "until <date>" ("recuerda hasta el viernes que…") is the item's last day: it is deleted after it.
- **Forget:** "Olvida que..." / "Forget..." / "Borra la memoria de..." / "Borra la nota de..." / "Cancela el recordatorio de..." / "Ya hice..."
- **Recall (auto-injection):** "¿Recuerdas X?" / "Te acuerdas de X?" / "Do you remember X?" / "Do you recall X?" / "Remember when X?"
- **Global modifier:** add the word "global" to make the item visible across all projects ("Anota global...", "Recuerda global...", "Avísame global...").

## Scope

By default saved items are **per-project**: stored in the project's own `<projectRoot>/.claude/the-secretary/` (DB + bullets cache), so memory travels with the folder if you copy it elsewhere. The "global" modifier makes items cross-project (stored in the global DB). Items appear tagged `[global]` when shown.

**Renamed or moved project:** the DB travels with the folder but its rows still name the old path. On the next open, every stored path outside the project root that no longer exists on disk is taken as an old name of the project: its rows (and image paths in turns) are rewritten to the new root and Claude Code's transcripts move to the new `~/.claude/projects/<slug>` folder. A path that still exists is a copy and is left alone. Session start then shows `## 📦 Proyecto renombrado` — tell the user in one line.

## Configuration

`~/.claude/the-secretary/config.json`:
- `summarize_every_n` (default: 15) — tool calls between auto-summaries
- `min_new_chars` (default: 2000) — minimum new content before summarizing
- `max_summary_tokens` (default: 1500) — max tokens per summary
- Which AI summarizes: `/secretary ai [local | apple | claude [model] [--account <name | email | folder>]]` (no argument shows the current one)

## Status check (debugging)

```bash
curl -s http://localhost:8922/v1/models | head -1
sqlite3 <projectRoot>/.claude/the-secretary/summaries.db "SELECT session_id, COUNT(*) FROM summaries GROUP BY session_id"   # project data
sqlite3 ~/.claude/the-secretary/summaries.db "SELECT session_id, COUNT(*) FROM summaries GROUP BY session_id"              # global items
```
