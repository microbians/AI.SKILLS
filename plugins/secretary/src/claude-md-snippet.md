## Memory / notes / reminders / recall

All persistence (things to remember, recall, summaries) → STRICTLY the `secretary` skill rules; never Claude's built-in memory. **Any memory or recall question → FIRST tool call `Skill` `secretary`**, even when the answer is already in context; no reply before it. One flat index per project, no memory types: facts, notes, reminders are items under the session that created them.

**"Por dónde vamos" / "dónde lo dejamos" / "qué estábamos haciendo" / "where were we" → answer from the session handoff only** (injected at start; the full persisted file when the preview is truncated). No `git status`, grep or file reads first. No handoff → the skill's `recall`; never rebuild state from the repo.
