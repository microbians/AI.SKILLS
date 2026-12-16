#!/usr/bin/env bash
# ship installer — ship.sh, deploy-watch.sh and ship-scrub.mjs in ~/.claude/ship, the skill,
# and a permission so the model runs them without a prompt.
# Idempotent: re-running upgrades in place. `--uninstall` removes them.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.claude/ship"
SKILL_DEST="$HOME/.claude/skills/ship"
SETTINGS="$HOME/.claude/settings.json"
PERMISSION='Bash(bash ~/.claude/ship/*)'
VERSION="$(sed -n 's/^version: *//p' "$SCRIPT_DIR/skill/SKILL.md" | head -1)"
command -v node >/dev/null || { echo "node is required"; exit 1; }

set_permission() { # add | remove
  node - "$SETTINGS" "$PERMISSION" "$1" <<'EOF'
const fs = require('fs');
const [path, permission, mode] = process.argv.slice(2);
const s = fs.existsSync(path) ? JSON.parse(fs.readFileSync(path, 'utf8')) : {};
s.permissions = s.permissions || {};
const allow = (s.permissions.allow || []).filter((p) => p !== permission);
if (mode === 'add') allow.push(permission);
s.permissions.allow = allow;
fs.writeFileSync(path, JSON.stringify(s, null, 2) + '\n');
EOF
}

if [ "${1:-}" = "--uninstall" ]; then
  set_permission remove
  rm -rf "$DEST" "$SKILL_DEST"
  echo "ship uninstalled"
  exit 0
fi

for c in git jq gitleaks; do command -v "$c" >/dev/null || echo "warning: $c is not installed (needed by ship)"; done
command -v gh >/dev/null || echo "warning: gh is not installed — deploy-watch will skip CI"
mkdir -p "$DEST" "$SKILL_DEST"
cp "$SCRIPT_DIR/src/ship.sh" "$SCRIPT_DIR/src/deploy-watch.sh" "$SCRIPT_DIR/src/ship-scrub.mjs" "$DEST/"
chmod +x "$DEST"/*
cp "$SCRIPT_DIR/skill/SKILL.md" "$SKILL_DEST/"
set_permission add
echo "ship v$VERSION installed — bash ~/.claude/ship/ship.sh -m \"<message>\" <paths>|--all"
