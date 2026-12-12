#!/usr/bin/env bash
# ship — stage, check, commit, push and watch the deploy in one run.
#
#   ship.sh -m "<commit message>" (<path>... | --all) [--no-watch]
#
# The model decides only what is a decision: which paths and the message. Every other
# step is a check that either passes silently or stops the run with its reason:
#   1. stage the paths given (--all: everything, including untracked files)
#   2. .claude/ship-check.sh at the repo root, when present — the project's own rules
#      (version bumps, files kept out of commits); it may rewrite the index; non-zero aborts
#   3. ship-scrub: personal or secret data in the staged changes aborts
#   4. commit, push (sets the upstream on a first push)
#   5. deploy-watch: CI for the commit, then the live URL from .claude/ship.conf
#      (SHIP_URL=…, SHIP_EXPECT=…, SHIP_TIMEOUT=<minutes>)
#
# Last line: "SHIP OK …" (exit 0) or "SHIP FAILED (<step>): …" (exit 1).
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
MSG=""; ALL=0; WATCH=1; PATHS=()
while [ $# -gt 0 ]; do
  case "$1" in
    -m) MSG="$2"; shift 2 ;;
    --all) ALL=1; shift ;;
    --no-watch) WATCH=0; shift ;;
    --) shift; PATHS+=("$@"); break ;;
    -*) echo "SHIP FAILED (arguments): unknown option $1"; exit 1 ;;
    *) PATHS+=("$1"); shift ;;
  esac
done

fail() { echo "SHIP FAILED ($1): $2"; exit 1; }
[ -n "$MSG" ] || fail arguments 'no commit message (-m "…")'
[ "$ALL" = 1 ] || [ ${#PATHS[@]} -gt 0 ] || fail arguments 'name the paths to ship, or --all'

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || fail arguments "not inside a git repository"
# Paths are taken as given relative to the caller's folder, before moving to the root.
if [ ${#PATHS[@]} -gt 0 ]; then
  OUT="$(git add -- "${PATHS[@]}" 2>&1)" || fail stage "$OUT"
fi
cd "$ROOT" || fail stage "cannot enter $ROOT"
if [ "$ALL" = 1 ]; then
  OUT="$(git add -A 2>&1)" || fail stage "$OUT"
fi

if [ -f .claude/ship-check.sh ]; then
  OUT="$(bash .claude/ship-check.sh 2>&1)" || fail project-check "$OUT"
  [ -n "$OUT" ] && echo "$OUT"
fi

git diff --cached --quiet && fail stage "nothing staged to commit"
echo "staged: $(git diff --cached --name-only | wc -l | tr -d ' ') file(s)"

OUT="$(node "$HERE/ship-scrub.mjs" 2>&1)" || fail scrub $'personal or secret data in the staged changes:\n'"$OUT"

OUT="$(git commit -q -m "$MSG" 2>&1)" || fail commit "$OUT"
SHA="$(git rev-parse HEAD)"
BRANCH="$(git branch --show-current)"
if git rev-parse --abbrev-ref --symbolic-full-name '@{u}' >/dev/null 2>&1; then
  OUT="$(git push -q 2>&1)" || fail push "$OUT"
else
  OUT="$(git push -q -u origin HEAD 2>&1)" || fail push "$OUT"
fi
echo "pushed ${SHA:0:7} to $BRANCH"

WATCH_LINE="not watched"
if [ "$WATCH" = 1 ]; then
  ARGS=(--sha "$SHA")
  if [ -f .claude/ship.conf ]; then
    while IFS='=' read -r KEY VALUE; do
      case "$KEY" in
        SHIP_URL) ARGS+=(--url "$VALUE") ;;
        SHIP_EXPECT) ARGS+=(--expect "$VALUE") ;;
        SHIP_TIMEOUT) ARGS+=(--timeout "$VALUE") ;;
      esac
    done < <(grep -E '^SHIP_[A-Z]+=' .claude/ship.conf)
  fi
  OUT="$(bash "$HERE/deploy-watch.sh" "${ARGS[@]}")"; CODE=$?
  WATCH_LINE="$(tail -1 <<<"$OUT")"
  [ $CODE = 0 ] || { sed '$d' <<<"$OUT"; fail deploy "${SHA:0:7} is pushed; ${WATCH_LINE#WATCH FAILED: }"; }
fi

echo "SHIP OK ${SHA:0:7} on $BRANCH — ${WATCH_LINE#WATCH OK ${SHA:0:7}: }"
