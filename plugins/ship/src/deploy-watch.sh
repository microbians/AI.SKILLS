#!/usr/bin/env bash
# deploy-watch — waits until a pushed commit is live, then prints ONE result line.
#
#   deploy-watch.sh [--sha <commit>] [--url <live url>] [--expect <text>] [--timeout <minutes>]
#
# 1. CI: every GitHub Actions run for the commit (`gh run list --commit`) must finish with
#    success. Runs show up a few seconds after a push; with none after 60 s the repo has no
#    CI for this commit and the step passes.
# 2. Live: the URL must answer 2xx (and contain <text> when given), cache-busted.
#
# Last line: "WATCH OK …" (exit 0) or "WATCH FAILED: …" (exit 1). Meant to run in the
# background so the model is woken once, by the exit, instead of polling.
set -uo pipefail

SHA="$(git rev-parse HEAD 2>/dev/null || true)"
URL=""; EXPECT=""; TIMEOUT_MIN=20
while [ $# -gt 0 ]; do
  case "$1" in
    --sha) SHA="$2"; shift 2 ;;
    --url) URL="$2"; shift 2 ;;
    --expect) EXPECT="$2"; shift 2 ;;
    --timeout) TIMEOUT_MIN="$2"; shift 2 ;;
    *) echo "WATCH FAILED: unknown argument $1"; exit 1 ;;
  esac
done

DEADLINE=$(( $(date +%s) + TIMEOUT_MIN * 60 ))
fail() { echo "WATCH FAILED: $*"; exit 1; }
late() { [ "$(date +%s)" -ge "$DEADLINE" ]; }
SUMMARY=()

# ── 1. CI ──
if [ -n "$SHA" ] && command -v gh >/dev/null && gh repo view --json name >/dev/null 2>&1; then
  APPEAR_BY=$(( $(date +%s) + 60 ))
  while :; do
    RUNS="$(gh run list --commit "$SHA" --json databaseId,name,status,conclusion,url 2>/dev/null || echo '[]')"
    TOTAL="$(jq 'length' <<<"$RUNS")"
    if [ "$TOTAL" = "0" ]; then
      [ "$(date +%s)" -ge "$APPEAR_BY" ] && { SUMMARY+=("no CI runs"); break; }
    elif [ "$(jq '[.[] | select(.status != "completed")] | length' <<<"$RUNS")" = "0" ]; then
      BAD="$(jq -r '.[] | select(.conclusion != "success" and .conclusion != "skipped") | "\(.name): \(.conclusion) \(.url)"' <<<"$RUNS")"
      if [ -n "$BAD" ]; then
        for ID in $(jq -r '.[] | select(.conclusion != "success" and .conclusion != "skipped") | .databaseId' <<<"$RUNS"); do
          gh run view "$ID" --log-failed 2>/dev/null | tail -40
        done
        fail "CI — $BAD"
      fi
      SUMMARY+=("CI passed ($TOTAL run$([ "$TOTAL" = 1 ] || echo s))")
      break
    fi
    late && fail "CI still running after ${TIMEOUT_MIN} min ($(jq -r '[.[].name] | join(", ")' <<<"$RUNS"))"
    sleep 3
  done
fi

# ── 2. Live ──
if [ -n "$URL" ]; then
  SEP='?'; [[ "$URL" == *\?* ]] && SEP='&'
  while :; do
    BODY="$(curl -sfL --max-time 15 "${URL}${SEP}deploy-watch=$RANDOM$RANDOM" 2>/dev/null)" && \
      { [ -z "$EXPECT" ] || LC_ALL=C grep -qF -- "$EXPECT" <<<"$BODY"; } && break
    late && fail "$URL $([ -n "$EXPECT" ] && echo "never showed \"$EXPECT\"" || echo "never answered 2xx") in ${TIMEOUT_MIN} min"
    sleep 3
  done
  SUMMARY+=("live at $URL$([ -n "$EXPECT" ] && echo " (shows \"$EXPECT\")")")
fi

[ ${#SUMMARY[@]} -gt 0 ] || SUMMARY=("nothing to watch")
echo "WATCH OK ${SHA:0:7}: $(IFS=';'; echo "${SUMMARY[*]}" | sed 's/;/; /g')"
