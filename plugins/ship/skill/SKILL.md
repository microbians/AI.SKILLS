---
name: ship
description: Ship a change in one script run — stage, project checks, personal/secret data scrub, commit, push, then wait for CI and the live site — so the model decides only the paths and the message and is woken once, by the result. Use whenever the user says ship, commit and push, sube, publica, despliega, or a deploy has to be watched.
version: 1.1.0
updated: 2026-12-16
license: MIT
metadata:
  type: workflow
  scope: git-repositories
  stacks: [bash, node, gh]
---

# Ship

The steps of a ship are always the same; only two things in it are decisions. The script runs
the steps and stops at the first check that fails, with the reason; the model writes the
message, picks the paths, and acts only on a failure.

## Run

```bash
bash ~/.claude/ship/ship.sh -m "<commit message>" <path>...   # or --all
```

Always in the background (`run_in_background: true`): it waits for CI and the live site, and
its exit is the one notification. Read only its last line:

- `SHIP OK <sha> on <branch> — CI passed (1 run); live at <url>` → report it in one line.
- `SHIP FAILED (<step>): <reason>` → fix forward at once. Steps: `arguments`, `stage`,
  `project-check`, `scrub` (lists `path:line reason excerpt`), `commit`, `push`, `deploy`
  (the commit IS pushed; the failed CI log is printed above the line).

Never commit or push by hand around it, and never repeat its checks by hand.

## What it does

1. Stages the paths given (`--all`: everything, untracked included).
2. `.claude/ship-check.sh` at the repo root, when present: the project's own rules (version
   bumps, files kept out of the commit — it may rewrite the index). Non-zero aborts.
3. `ship-scrub.mjs` over the staged changes: database/backup/env/key/memory files, the home
   path, your git email, and the words in `.claude/ship-private.txt` (one per line: private
   project names, domains, clients); keys and tokens through `gitleaks` and its maintained
   rules. No gitleaks, or a gitleaks error, aborts. A false positive is silenced the gitleaks
   way: `gitleaks:allow` on the line, or its fingerprint in `.gitleaksignore`.
4. Commit, push (sets the upstream on a first push).
5. `deploy-watch.sh`: every GitHub Actions run of the commit must succeed (none within 60 s =
   no CI), then `SHIP_URL` must answer 2xx and contain `SHIP_EXPECT`. Both come from
   `.claude/ship.conf` (`SHIP_URL=…`, `SHIP_EXPECT=…`, `SHIP_TIMEOUT=<minutes>`, default 20).

`--no-watch` skips step 5. `deploy-watch.sh --sha <c> --url <u> --expect <t>` also runs alone,
for a deploy started some other way.

## Per project

| File (repo root) | Purpose |
|---|---|
| `.claude/ship-check.sh` | Project rules run after staging; prints why and exits non-zero to stop |
| `.claude/ship-private.txt` | Words that must never be committed |
| `.claude/ship.conf` | Live URL, expected text, timeout |
