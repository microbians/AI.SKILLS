---
name: subagents
description: How to brief, launch and certify a subagent (Agent tool). Load BEFORE launching any agent, and before relaying an agent's result.
version: 1.0.0
updated: 2026-12-18
license: MIT
---

# Subagents

**Only when asked.** Do the work yourself. Launch an Agent only when the user asks for one in that request. For long work you may SUGGEST one (one line, why) and wait for a yes.

**You design, the agent executes.** Before launching, investigate the code yourself and write a reviewed, explicit plan: WHAT changes, WHERE (files, functions, lines), HOW (design, data shape, order of steps), and what is NOT to be done. Design decisions are made before the launch — never left to the agent ("pick the design", "decide how"). If the plan proves wrong in the code, the agent stops and reports why; it never improvises another design.

**An agent knows only its prompt.** Half-done results come from thin briefs. Every brief MUST contain:

1. **The user's words, verbatim**, plus the goal behind the ask — never a paraphrase narrowed to one symptom.
2. **The standing decisions that bind it, copied in** — not "read CLAUDE.md": the project's architectural rules and the global rules the work touches (root cause over patches, reuse shared modules, one store per state…).
3. **First steps**: read the project's `.claude/CLAUDE.md` whole; load the skills the work needs (`ui-consistency` or the project's UI skill, `secure-coding`, `code-index`, `web-perf`/`gfx-perf`, `ascii-art-diagrams`, `safe-edit`); read the reference implementation END TO END when porting.
4. **Context around the task**: modules involved, what other agents changed recently or are changing now (files to leave alone), test data and its state.
5. **A definition of done with no escape hatch**: the full result asked for. Never "if it doesn't fit, report what's missing" — make it fit through the one mechanism. Scope is never narrowed on the agent's judgement.
6. **Verification**: typecheck + tests + the page/route answering, and the concrete behaviour the user will check.
7. **Constraints**: no commit/ship, no headless browser, no discarding git commands, no second dev server, no paid/real AI calls unless essential, report in the user's language.

**Certify every delivery before relaying it.** Check the agent's report on two fronts: (a) against what was asked — the user's words and your plan, point by point; (b) against what it produced — read the diff and new files, run typecheck/tests yourself, hit the routes/pages, query the data it touched, spot-check every claim ("X now does Y" → find the code that does Y). Fix what is missing, wrong or only claimed, verify that too; report as done only what you verified, and say plainly what you could not.
