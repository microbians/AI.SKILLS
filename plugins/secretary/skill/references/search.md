# The Secretary — searching the memory, scope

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
- `[event]` — **a tool call, recorded as it happened**: `[Edit] path`, `[Bash] $ command — description`
  with its last output line or `ERROR: …`, `[Skill] name`, `[Agent] description`. Evidence of what was
  changed or run and how it ended; search a file name, a command or an error word.
- `[cache]` — an LLM-written summary. Paraphrased, so wording may differ from what was said.
- `[said~]` / `[turn~]` — **approximate (vector) match**: found by meaning, not by words. It
  means "similar wording exists", NOT "this was discussed". Never cite it as proof; quote it
  only as a lead, and say it is approximate.

**No literal results is a real answer.** No `[said]`/`[turn]` hit means the phrase is not in
the memory — report that plainly instead of passing a `~` hit off as a quote.

**The index is the whole conversation, verbatim.** Every user and assistant message of every
session is stored in full (in chunks), and every tool call as one `event` row, read straight
from Claude Code's transcripts — it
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
