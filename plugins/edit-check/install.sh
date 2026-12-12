#!/usr/bin/env bash
# edit-check installer — the hook script, its skill and the PostToolUse hook in ~/.claude.
# Idempotent: re-running upgrades in place. `--uninstall` removes all three.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.claude/edit-check"
SKILL_DEST="$HOME/.claude/skills/edit-check"
SETTINGS="$HOME/.claude/settings.json"
VERSION="$(sed -n 's/^version: *//p' "$SCRIPT_DIR/skill/SKILL.md" | head -1)"
command -v node >/dev/null || { echo "node is required"; exit 1; }

# Drops every edit-check hook from settings.json, then (install) merges hooks.json back in.
merge_hooks() {
  node - "$SETTINGS" "$1" <<'EOF'
const fs = require('fs');
const [settingsPath, hooksPath] = process.argv.slice(2);
const s = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {};
s.hooks = s.hooks || {};
for (const event of Object.keys(s.hooks)) {
  s.hooks[event] = s.hooks[event]
    .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !/edit-check\.mjs/.test(h.command || '')) }))
    .filter((g) => g.hooks.length);
  if (!s.hooks[event].length) delete s.hooks[event];
}
if (hooksPath) {
  for (const [event, groups] of Object.entries(JSON.parse(fs.readFileSync(hooksPath, 'utf8')).hooks)) {
    s.hooks[event] = s.hooks[event] || [];
    for (const g of groups) {
      const target = s.hooks[event].find((x) => x.matcher === g.matcher);
      if (target) target.hooks.push(...g.hooks); else s.hooks[event].push(g);
    }
  }
}
fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2) + '\n');
EOF
}

if [ "${1:-}" = "--uninstall" ]; then
  merge_hooks ""
  rm -rf "$DEST" "$SKILL_DEST"
  echo "edit-check uninstalled"
  exit 0
fi

mkdir -p "$DEST" "$SKILL_DEST"
cp "$SCRIPT_DIR/src/edit-check.mjs" "$DEST/"
cp "$SCRIPT_DIR/skill/SKILL.md" "$SKILL_DEST/"
merge_hooks "$SCRIPT_DIR/hooks.json"
echo "edit-check v$VERSION installed — PostToolUse hook on Edit|Write|MultiEdit"
