---
name: secretary
description: Project memory (notes, reminders, past sessions) kept by The Secretary in SQLite. Use for anything to remember, forget or recall ("recuerda que…", "anota…", "avísame…", "olvida…", "¿te acuerdas…?", "qué recuerdas", "remember…", "remind me…") and for /secretary commands.
argument-hint: "[ai [local | apple | claude [model] [--account <name | email | folder>]] | account <name | email | folder> | trim]"
version: 2.33.0
updated: 2026-12-18
license: MIT
---

# The Secretary

Background hooks index every turn verbatim and every tool call as an event, save what the user asks to save, write one handoff per session with a model, and inject context at session start. Claude does not run it by hand; it follows these rules.

**One flat index, no memory types.** A fact, a note and a reminder are each one row in the same index, stored under the `session_id` that created it, like an automatic summary.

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
- **"qué recuerdas", "muestra mis notas"** → run `echo '{"cwd":"'$(pwd)'"}' | node ~/.claude/the-secretary/summarize.mjs recall` and show its output.
- **Every other `/secretary …` command** (`ai`, `limit`, `status`, `summary`, `recall <filter>`, `export`, `import`, `send`) and its natural-language forms → `references/commands.md`.
- **Searching the memory** (`summarize.mjs search "query"`, what `[said]`, `[cache]`, `[said~]` prove, date words, screenshots, scope, renamed projects) → `references/search.md` before answering from a search.

## Triggers (detected by hooks — Claude does not invoke these)

- **Save** (one item): "Recuerda que…", "Toma nota…", "Anota…", "Apunta…", "Avísame…", "Recuérdame…", "Pon un recordatorio…", "Remember that…", "Take note…", "Remind me…".
- **Dates**: a reminder is due on the day it names and shows under `⏰ Avisos pendientes` from then on. "hasta <fecha>" / "until <date>" is the item's last day.
- **Forget**: "Olvida que…", "Borra la nota de…", "Cancela el recordatorio de…", "Ya hice…", "Forget…".
- **Recall** (auto-injected): "¿Recuerdas X?", "¿Te acuerdas de X?", "Do you remember X?".
- **"global"** in the phrase makes the item visible in every project.
