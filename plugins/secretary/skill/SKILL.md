---
name: secretary
description: Project memory (to-do lists, notes, reminders, past sessions) kept by The Secretary in SQLite. Use for anything to remember, forget or recall ("recuerda que…", "anota…", "avísame…", "olvida…", "¿te acuerdas…?", "qué recuerdas", "remember…", "remind me…"), for to-do lists ("lista de tareas", "todo list", "qué falta de…") and pending work that must outlive the session, and for /secretary commands.
argument-hint: "[ai [local | apple | claude [model] [--account <name | email | folder>]] | account <name | email | folder> | trim]"
version: 2.35.0
updated: 2026-12-22
license: MIT
---

# The Secretary

Background hooks index every turn verbatim and every tool call as an event, save what the user asks to save, write one handoff per session with a model, and inject context at session start. Claude does not run the hooks by hand; it follows these rules and uses its tools.

**One flat index, no memory types.** To-do lists apart, a fact, a note and a reminder are each one row in the same index, stored under the `session_id` that created it, like an automatic summary.

## Behavior rules

- **Never Claude's built-in memory.** Storage: `<projectRoot>/.claude/the-secretary/summaries.db`; "global" items in `~/.claude/the-secretary/summaries.db`.
- **Trust injected context.** "qué hicimos", "por dónde vamos", "dónde lo dejamos", "where were we" → answer from the context injected at session start (the full persisted file when the preview is truncated). No `git status`, grep or file reads unless that context is missing.
- **Project first.** Answer from the latest handoff with project work. Off-project work (`↪ Outside the project`, `OFF-PROJECT:`) gets at most one short line at the end.
- **After `/clear` the verbatim tail is the latest state**: the `🧵 End of the previous conversation` block is newer than any stored handoff. A later `## 📥 The Secretary: contexto nuevo disponible` brings the summary that landed afterwards.
- **`## Saved items (NEVER ignore these)`** are always respected.
- **`## ⏰ Avisos pendientes`** at session start, and **`📨 De <project>:`** messages: tell each in one line in the first reply; they stay until the user drops them ("ya hice…", "cancela el recordatorio…").
- **`## 📦 Proyecto renombrado`**: tell the user in one line that the memory moved to the new path.
- **Plan usage at 95% (`## ⏳ The Secretary`)**: write down what is done and what is next, then keep working. Claude Code continues a turn cut by the limit after the reset (`autoContinueAtUsageLimit`); asked to work through the night, say it continues by itself while the session stays open.
- **`/trim` (`recorta`), `/clean` (`limpia`), `/secretary account <name>` (`cuenta`)** are handled by the UserPromptSubmit hook and need the `secretary` launcher. If one reaches you, tell the user to start Claude with `secretary`.
- **"qué recuerdas", "muestra mis notas"** → `recall` tool, show its output.
- **Every other `/secretary …` command** (`ai`, `limit`, `status`, `summary`, `recall <filter>`, `export`, `import`, `send`) and its natural-language forms → `references/commands.md`.
- **Searching the memory** (`summarize.mjs search "query"`, what `[said]`, `[cache]`, `[said~]` prove, date words, screenshots, scope, renamed projects) → `references/search.md` before answering from a search.

## Tools (MCP server `secretary`)

Everything Secretary does is a tool, `mcp__secretary__<name>` (deferred → `ToolSearch`). The CLI (`node ~/.claude/the-secretary/summarize.mjs …`) is the same code: use it when the tools are not in the session.

| Tools | CLI |
|---|---|
| `todo_list` `todo_add` `todo_from_notes` `todo_status` `todo_edit` `todo_move` `todo_remove` | `todo show\|add\|pending\|doing\|done\|edit\|move\|remove` |
| `note_add` `note_list` `note_forget` `notes_export` `notes_import` | `note` `notes` `forget` `export` `import` |
| `search` `recall` `summary` `status` `index_rebuild` | `search` `recall` `summary` `status` `index-turns --rebuild` |
| `send_message` `ai_backend` `session_limit` `session_handoff` | `send` `backend` `limit` `force` |
| `session_reopen` (`clean`, `trim`, `account`): only when the user asks; runs when the turn ends | `reopen` |

## To-do lists

Named lists in the project's DB, apart from notes. Each shows **Falta** (pending, doing) and **Hecho** (done, with its day). Lists with something left are shown at every session start.

- **Pending work that must outlive the session, or no TaskCreate in it → a to-do list**, one list per goal (`Release 2.0`), never one per session. TaskCreate available → use it for the session's own steps.
- User says "lista de tareas", "todo list", "apunta en la lista…", "qué falta de X" → `todo_*`. The hook does not save "apunta en la lista…" as a note: if Claude does not add it, it is lost.
- Look first (`todo_list`): add to the list that fits, no second list for the same goal.
- `doing` when starting a task, `done` only when finished and checked, at that moment. Done tasks stay: `todo_remove` is for mistakes or when the user asks.
- Each task self-contained: what, where (file, project). No "esto", "lo de antes". No secrets.
- A saved note that is really a task → `todo_from_notes` (removes the note).

## Notes Claude writes

Same index as the user's "anota…", shown at every session start. A note is something to know; something to do goes in a to-do list.

```bash
node ~/.claude/the-secretary/summarize.mjs note --image <file> - <<'EOF'   # Markdown from stdin; --image repeatable (png, jpg, gif, webp); --global; --remind
<title line>

<Markdown body>
EOF
```

- **Markdown only when it helps** (steps, code, a table): first line = title, readable alone; session start shows the body up to 600 characters.
- **Image** the note depends on → `images` with its path (a pasted one: the `[Image: source: …]` path). It is copied to `the-secretary/images/`; the note carries `[imagen: <path>]` → open it with Read when working on that note.
- Text self-contained, no secrets. Ids: `12` project, `g12` global. Forget only items Claude wrote or the user says to drop.
- The user's own "anota…", "recuerda que…" is saved by the hook, with the images pasted in that message: do not save it again.

## Triggers (detected by hooks — Claude does not invoke these)

- **Save** (one item): "Recuerda que…", "Toma nota…", "Anota…", "Apunta…", "Avísame…", "Recuérdame…", "Pon un recordatorio…", "Remember that…", "Take note…", "Remind me…".
- **Dates**: a reminder is due on the day it names and shows under `⏰ Avisos pendientes` from then on. "hasta <fecha>" / "until <date>" is the item's last day.
- **Forget**: "Olvida que…", "Borra la nota de…", "Cancela el recordatorio de…", "Ya hice…", "Forget…".
- **Recall** (auto-injected): "¿Recuerdas X?", "¿Te acuerdas de X?", "Do you remember X?".
- **"global"** in the phrase makes the item visible in every project.
