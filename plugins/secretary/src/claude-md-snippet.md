## Memory / notes / reminders / recall

All persistence (things to remember, recall, summaries) → STRICTLY the `secretary` skill rules; never Claude's built-in memory. **Any memory or recall question → FIRST tool call `Skill` `secretary`**, even when the answer is already in context; no reply before it. One flat index per project, no memory types: facts, notes, reminders are items under the session that created them.

**Everything Secretary does is a tool: `mcp__secretary__*`** (deferred → ToolSearch; not in the session → CLI `node ~/.claude/the-secretary/summarize.mjs`). Pending work that outlives the session, or no TaskCreate → to-do list: `todo_add` (one list per goal), `todo_status` doing/done as it happens, `todo_list` shows what is done and what is left. Something to know, not to do → `note_add`. Never "I have no task/notes tool", never pending items only in the chat.

**"Por dónde vamos" / "dónde lo dejamos" / "qué estábamos haciendo" / "where were we" → answer from the session handoff only** (injected at start; the full persisted file when the preview is truncated). No `git status`, grep or file reads first. No handoff → the skill's `recall`; never rebuild state from the repo.
