---
name: project-api
description: Generates .claude/api.md, a reference of the project's JS/TS classes, methods, exports, getters and setters. Use when it is missing, older than 7 days, or names were used wrong.
version: 1.1.0
updated: 2026-12-18
license: MIT
compatibility: opencode
metadata:
  type: documentation
  output: .claude/api.md
  scope: all-codebases
---

# Project API

`.claude/api.md` lists the class hierarchy, classes with constructor and methods, exported functions, getters/setters, event names, entry points and a quick lookup table — so names are checked without reading every source file.

## Generate or refresh

From the project root: `bash ~/.claude/skills/project-api/scripts/generate-api.sh`, then `head -50 .claude/api.md`.

Regenerate when it is missing, older than 7 days (`stat -f %m .claude/api.md`), after adding classes or a big refactor, or when a method name turned out wrong.

## Use

- A class: `grep -A 20 "#### ClassName" .claude/api.md`.
- Before using a method: confirm it in the source (`rg -n "methodName\(" src/`) and find a working usage in tests — the file is a map, the source is the truth.
- Symbol lookups (`where`, `callers`) are faster with the `code-index` skill when it is installed.
