---
name: project-structure
description: Generates .claude/structure.md, a map of the project's folders, entry points, config files, largest files, imports and tests. Use when it is missing, older than 7 days, or after a reorganisation.
version: 1.1.0
updated: 2026-12-18
license: MIT
compatibility: opencode
metadata:
  type: documentation
  output: .claude/structure.md
  scope: all-codebases
---

# Project Structure

`.claude/structure.md` holds the directory tree (4 levels, common folders described), entry points, config files, the largest source files, files with many imports, file-type counts, a source-to-test map and totals.

## Generate or refresh

From the project root: `bash ~/.claude/skills/project-structure/scripts/generate-structure.sh`, then `head -50 .claude/structure.md`.

Regenerate when it is missing, older than 7 days (`stat -f %m .claude/structure.md`), after new major folders or a reorganisation, or when file locations were guessed wrong.

## Use

`cat .claude/structure.md` to orient; `fd`/`rg` for anything it does not cover.
