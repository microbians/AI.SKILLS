---
name: safe-edit
description: Replacement for sed -i / perl -i / awk -i inplace (blocked by a hook). Use for find-and-replace across many files, project-wide renames, version bumps or regex transforms over a glob.
version: 1.0.1
updated: 2026-12-18
license: MIT
---

# safe-edit

Node CLI for mass edits: shows a unified diff, writes only with `--apply`, backs up every changed file to `.safe-edit-backups/YYYYMMDD-HHMMSS/`. For a targeted edit in one file use the Edit tool.

## Hard rule

A PreToolUse hook blocks `sed -i`, `perl -i`, `awk -i inplace`, `gawk -i inplace`. Read-only sed/awk/perl (`sed -n`, `awk '{print}'`, piped to stdout) still works. Don't bypass it.

Only when the user explicitly allows in-place edits for this session ("permite sed -i siempre", "allow in-place for this session"): `touch /tmp/mp-allow-inplace-$CLAUDE_SESSION_ID`. Never create it preemptively.

## Invocation

```bash
node ~/.claude/safe-edit/safe-edit.mjs replace \
  --find 'PATTERN' --with 'REPLACEMENT' \
  --files 'GLOB' [--files 'GLOB2' ...] \
  [--regex] [--flags g] [--apply] [--no-backup] \
  [--keep-days N] [--keep-batches N] [--root DIR] [--quiet]
```

- Literal match by default; `--regex` for regex (backrefs `$1`, `$&`).
- **Single quotes** around `--find`/`--with`: double quotes let the shell eat `$1`.
- Dry-run first, read the diff and the count; then the same command with `--apply`.
- Backups kept 7 days / 20 batches, pruned at each `--apply`.

Undoing a batch, backup layout and retention: `references/undo-and-backups.md`. Examples and the exact list of what the hook blocks: `references/examples.md`.
