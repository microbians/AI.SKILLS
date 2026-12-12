---
name: edit-check
description: PostToolUse hook that checks every file Claude writes (syntax by extension, plus the project's own .claude/edit-check.sh) and stays silent when it passes, so the model is woken only by a failure. Use when a project needs a typecheck, lint or test run after each edit, or when an "edit-check:" error comes back after an edit.
version: 1.0.0
updated: 2026-12-12
license: MIT
metadata:
  type: hook
  scope: all-codebases
  stacks: [node]
---

# Edit check

After every Edit/Write/MultiEdit the hook checks the file. Passing is silent; a failure comes
back as `edit-check: <file> fails its check:` plus the error. Fix that file before anything
else: never run the same check again by hand to confirm it.

## Built in (by extension, no dependencies)

`.js .mjs .cjs` node --check · `.json` JSON.parse (tsconfig/jsconfig are JSONC: skipped) ·
`.sh .bash` bash -n · `.zsh` zsh -n · `.py` ast.parse · `.php` php -l · `.swift` swiftc -parse.
A missing tool skips its check.

## Per project: `.claude/edit-check.sh`

The nearest `.claude/edit-check.sh` above the edited file runs with the file's path as `$1`,
from that folder, after the built-in check passes. Non-zero exit = failure, its output is the
error. Keep it fast (it runs on every edit, 50 s limit) and scoped to the file:

```bash
#!/usr/bin/env bash
# TypeScript project: typecheck only when a .ts/.tsx file changed
case "$1" in *.ts|*.tsx) npx --no-install tsc --noEmit -p . ;; esac
```
