---
name: tools-update-check
description: Weekly check of the shared CLI tools (yt-dlp, global npm packages, Playwright) — report and ask, never update alone. Load at the first session of a week (~/.claude/tools-checked older than 7 days).
version: 1.0.0
updated: 2026-12-18
license: MIT
---

# Weekly tools update check

**Once a week, check the shared tools for updates — report and ASK, never update on your own.**
At the first session of a week (stamp: `~/.claude/tools-checked`, mtime older than 7 days → check, then `touch` it): `brew outdated yt-dlp` (YouTube refuses old yt-dlp: 403s), `npm outdated -g --depth=0`, Playwright (`npx playwright --version` vs `npm view playwright version`, its browsers). List what is outdated with old → new versions, ask; update only what the user approves (`brew upgrade <f>`, `npm i -g <pkg>@latest`, `npx playwright install`). Nothing outdated → one line, no question.
