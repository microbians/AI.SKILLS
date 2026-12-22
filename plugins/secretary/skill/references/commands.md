# The Secretary — commands

Run on the user's request; show the output as the reply unless a line says otherwise. Each one is also a tool (table in `SKILL.md`): prefer the tool when the session has it.

## Slash commands

- **`/secretary ai [args]`** (or "qué IA usa el secretary", "cambia el secretary a apple/claude/local"): run `node ~/.claude/the-secretary/summarize.mjs backend [args]` and reply with its output line only. Args: none (show current) | `local` | `apple` | `claude [model] [--account <name | email | folder>]`.
- **`/secretary limit [off|on|<K>]`** (or "salta el límite", "quita el límite del secretary", "vuelve a poner el límite", "pon el límite a 300"): run `node ~/.claude/the-secretary/summarize.mjs limit [off|on|<K>]` and reply with its output line only. For the current session only: `off` skips the context clear limit (no trim, no relaunch, no `/clear` advice), `on` goes back to the default, a number sets it in thousands of tokens (`300` = 300K); no arg shows it.
- **`/secretary status`** (or "estado del secretary"): run `node ~/.claude/the-secretary/summarize.mjs status` and show its output as is.
- **`/secretary summary|resumen|diario [fecha]`** (or "qué hice esta semana", "diario del mes pasado"): run `node ~/.claude/the-secretary/summarize.mjs summary [fecha]` (the date words as given: `ayer`, `la semana pasada`, `en octubre`…; none = last 7 days) and show its output as is. No AI call: it reads the handoffs.
- **`/secretary recall decisiones|reglas|pendiente|hecho`** (or "qué decidimos", "qué reglas hay", "qué queda pendiente"): run `echo '{"cwd":"'$(pwd)'"}' | node ~/.claude/the-secretary/summarize.mjs recall <filter>` and show its output as is. English works too: `decisions`, `rules`, `pending`, `done`.
- **`/secretary note [--global] [--remind] [--image <file>] <text>`** / **`/secretary notes [id…]`** / **`/secretary forget <id…>`**: run `node ~/.claude/the-secretary/summarize.mjs note|notes|forget …` and show its output as is.
- **`/secretary todo [show [--all | --list <name>] | add [--list <name>] "<task>"… | pending|doing|done <id…> | edit <id> "<text>" | move --list <name> <id…> | remove <id…>]`**: run `node ~/.claude/the-secretary/summarize.mjs todo …` and show its output as is. `add --note <id>…` turns saved notes into tasks.
- **`/secretary export [file]`** / **`/secretary import <file>`**: run `node ~/.claude/the-secretary/summarize.mjs export [file]` (default `./secretary-notes.md`) or `node ~/.claude/the-secretary/summarize.mjs import <file>` and reply with its output line only.
- **`/secretary send <project> <message>`** (or "avisa a <proyecto> de que…", "dile a <proyecto> que…", "tell <project> that…"): run `node ~/.claude/the-secretary/summarize.mjs send <project> "<message>"` with the message written self-contained (what was solved, where, what the other project must change). `<project>` is a folder name or path; no match lists the known projects — ask which. The message becomes a ⏰ reminder in that project, shown once. If the output lists open sessions there, also `SendMessage` each one the same message so it acts now — to the `ListAgents` row with that name AND that "started N ago" (`name [ref]`); names repeat across projects, so never by name alone. Reply with one line.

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

## Configuration

`~/.claude/the-secretary/config.json`:
- `max_summary_tokens` (default: 800) — max tokens per handoff
- Which AI summarizes: `/secretary ai [local | apple | claude [model] [--account <name | email | folder>]]` (no argument shows the current one)

## Status check (debugging)

```bash
curl -s http://localhost:8922/v1/models | head -1
sqlite3 <projectRoot>/.claude/the-secretary/summaries.db "SELECT session_id, COUNT(*) FROM summaries GROUP BY session_id"   # project data
sqlite3 ~/.claude/the-secretary/summaries.db "SELECT session_id, COUNT(*) FROM summaries GROUP BY session_id"              # global items
```
