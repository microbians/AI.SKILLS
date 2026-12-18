---
name: defensive-development
description: Verify-then-trust coding — read before editing, grep names before using them, safe renames and deletes, debug with logs before changing code.
version: 1.1.0
updated: 2026-12-18
license: MIT
compatibility: opencode
metadata:
  type: methodology
  scope: all-codebases
---

# Defensive Development

Verify, then trust: never assume behaviour, signatures or property names. WRONG/CORRECT examples, grep recipes per language (JS/TS, Python, Go, Ruby) and the full checklists: `references/examples.md`.

## Protocol

READ → MAP → LIST → PRESENT → WAIT → EXECUTE → VERIFY
- **Read** the files you change, their imports and their tests. **Map** structure, side effects and every reference. **List** changes, files and risks.
- **Present** the plan, **wait** for confirmation before destructive operations. **Execute** small focused changes, one at a time. **Verify**: it works, no regressions, edge cases (0, null, empty, missing).

## Mindset

- Execute instructions literally ("search X" → run the search now; "use Redis" → find how Redis is used).
- Say "you're right" only after reading the code and confirming.
- Never blame cache, environment, network or races first: check syntax (`node --check`), the real response (`curl -v`), that the file was saved, a minimal repro. The code is wrong until proven otherwise.

## API discovery — before using any API

- Grep the property/method name; read the class (constructor, methods); find working usages in tests.
- Getter/setter ≠ constructor option (a setter passed to the constructor is silently ignored).
- In constructors assign before computing from a property. Verify the import exists.

## Safe refactoring

- Delete a file: name it, say why, show zero references, wait for confirmation. Deleting 11–50 lines: explain and confirm; 51–100: justify; 100+: split. 5+ files: stop and discuss.
- Rename/move: grep every reference first (code, tests, docs, config, build scripts, comments), plan, then verify zero leftovers after.
- No sed/awk/perl for code edits: use the editor tool with exact matching.

## Debug before changing

Log the inputs, types and whether the callback ran before changing code; understand the bug, then fix. Test edge cases: `0 -1 NaN`, `"" null undefined`, `[] [one] [many]`, `{}`, omitted optional params.
