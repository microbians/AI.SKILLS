## Memory / notes / reminders / recall

All persistence (things to remember, recall, summaries) → STRICTLY the `secretary` skill rules; never Claude's built-in memory. **Any memory or recall question → FIRST tool call `Skill` `secretary`**, even when the answer is already in context; no reply before it. One flat index per project, no memory types: facts, notes, reminders are items under the session that created them.

**Claude writes notes too: Secretary is the notes and task tool.** No TaskCreate in the session, or something must outlive it → `node ~/.claude/the-secretary/summarize.mjs note "<text>"`, one per pending item (Markdown; `--image <file>` attaches a picture); done → `forget <id>`; list → `notes`. Never "I have no task/notes tool", never pending items only in the chat.

**"Por dónde vamos" / "dónde lo dejamos" / "qué estábamos haciendo" / "where were we" → answer from the session handoff only** (injected at start; the full persisted file when the preview is truncated). No `git status`, grep or file reads first. No handoff → the skill's `recall`; never rebuild state from the repo.
