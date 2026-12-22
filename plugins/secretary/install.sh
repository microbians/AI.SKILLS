#!/bin/bash
# ═══════════════════════════════════════════════════════════════════
# The Secretary — Installer
# AI-powered context persistence for Claude Code
# Usage: bash install.sh [--uninstall]
# ═══════════════════════════════════════════════════════════════════

set -e

DEST="$HOME/.claude/the-secretary"
LEGACY_DEST="$HOME/.claude/summarizer"
SKILL_DEST="$HOME/.claude/skills/secretary"
LEGACY_SKILL_DEST="$HOME/.claude/skills/the-secretary"
SETTINGS="$HOME/.claude/settings.json"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

# ─── VERSION ─────────────────────────────────────────────────────
# Read from the skill's frontmatter — ONE source of truth, so the installer can
# never announce a version the skill doesn't carry. Reported on install so an
# upgrade is visible instead of a silent overwrite.
PKG_VERSION="$(sed -n 's/^version: *//p' "$SCRIPT_DIR/skill/SKILL.md" 2>/dev/null | head -1)"
[ -n "$PKG_VERSION" ] || PKG_VERSION="0.0.0"
PKG_INSTALLED="$(sed -n 's/^version: *//p' "$HOME/.claude/skills/secretary/SKILL.md" 2>/dev/null | head -1)"
if [ -z "$PKG_INSTALLED" ]; then
  echo "the-secretary v$PKG_VERSION — installing..."
elif [ "$PKG_INSTALLED" != "$PKG_VERSION" ]; then
  echo "the-secretary — upgrading v$PKG_INSTALLED → v$PKG_VERSION..."
else
  echo "the-secretary v$PKG_VERSION — reinstalling (same version)..."
fi
MODEL_URL="https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf"
MODEL_FILE="qwen2.5-3b-instruct-q4_k_m.gguf"

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

info()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn()  { echo -e "${YELLOW}[!]${NC} $1"; }
error() { echo -e "${RED}[✗]${NC} $1"; exit 1; }

# Match patterns for identifying our hooks in settings.json
HOOK_MATCH="summarize\|start-llm"
# Match patterns for identifying our sections in CLAUDE.md (legacy + current names)
SNIPPET_MATCH="ClaudeSumarizer\|The Secretary\|Memory / notes / reminders"

# The MCP server is registered per account (.claude.json), hooks per settings.json: every
# account folder whose settings.json is ours gets it. Runs `claude mcp …` once in each.
for_each_account() {
  env -u CLAUDE_CONFIG_DIR claude "$@" </dev/null >/dev/null 2>&1 || return 1
  local dir
  for dir in "$HOME"/.*/; do
    dir="${dir%/}"
    if [ -f "$dir/.claude.json" ] && [ "$dir/settings.json" -ef "$SETTINGS" ]; then
      CLAUDE_CONFIG_DIR="$dir" claude "$@" </dev/null >/dev/null 2>&1 || return 1
    fi
  done
}

# ─── UNINSTALL ───────────────────────────────────────────────────

if [ "$1" = "--uninstall" ]; then
  echo "Uninstalling The Secretary..."

  if command -v claude &>/dev/null; then
    for_each_account mcp remove --scope user secretary && info "Tools (MCP server) unregistered" || warn "Could not unregister the MCP server — run: claude mcp remove --scope user secretary"
  fi

  # Stop LLM server (try both current and legacy locations)
  for d in "$DEST" "$LEGACY_DEST"; do
    if [ -f "$d/start-llm.sh" ]; then
      bash "$d/start-llm.sh" stop 2>/dev/null || true
    fi
  done

  # Remove hooks from settings.json
  if [ -f "$SETTINGS" ] && command -v node &>/dev/null; then
    node -e "
      const fs = require('fs');
      const s = JSON.parse(fs.readFileSync('$SETTINGS', 'utf-8'));
      if (s.hooks) {
        for (const [event, matchers] of Object.entries(s.hooks)) {
          s.hooks[event] = matchers.filter(m =>
            !m.hooks?.some(h => h.command?.includes('summarize') || h.command?.includes('start-llm'))
          );
          if (s.hooks[event].length === 0) delete s.hooks[event];
        }
        if (Object.keys(s.hooks).length === 0) delete s.hooks;
      }
      // Remove our status line (never someone else's)
      if (s.statusLine?.command?.includes('summarize')) delete s.statusLine;
      // Remove permissions
      if (s.permissions?.allow) {
        s.permissions.allow = s.permissions.allow.filter(p => !p.includes('summarize') && !p.includes('start-llm') && p !== 'mcp__secretary');
      }
      fs.writeFileSync('$SETTINGS', JSON.stringify(s, null, 2) + '\n');
    " 2>/dev/null && info "Hooks removed from settings.json" || warn "Could not clean settings.json — remove hooks manually"
  fi

  # Remove CLAUDE.md snippet (handles legacy + current section names)
  for f in "$HOME/.claude/CLAUDE.md" ".claude/CLAUDE.md" "CLAUDE.md"; do
    if [ -f "$f" ] && grep -qE "ClaudeSumarizer|The Secretary|Memory / notes / reminders" "$f" 2>/dev/null; then
      node -e "
        const fs = require('fs');
        let md = fs.readFileSync('$f', 'utf-8');
        // Remove legacy ClaudeSumarizer section
        md = md.replace(/\n*## ClaudeSumarizer[\s\S]*?(?=\n## [^C]|\n## $|$)/, '');
        // Remove legacy 'The Secretary' section
        md = md.replace(/\n*## The Secretary[\s\S]*?(?=\n## [^T]|\n## $|$)/, '');
        // Remove current 'Memory / notes / reminders / recall' section
        md = md.replace(/\n*## Memory \/ notes \/ reminders[\s\S]*?(?=\n## [^M]|\n## $|$)/, '');
        md = md.trimEnd();
        if (md.length === 0) { fs.unlinkSync('$f'); } else { fs.writeFileSync('$f', md + '\n'); }
      " 2>/dev/null && info "Removed section from $f" || warn "Could not clean $f"
    fi
  done

  # Remove skill
  rm -rf "$SKILL_DEST" "$LEGACY_SKILL_DEST"
  rm -f "$HOME/.claude/commands/trim.md" "$HOME/.claude/commands/clean.md"
  info "Removed $SKILL_DEST"

  # Remove the launcher link (never someone else's `secretary`)
  if [ "$(readlink "$HOME/.local/bin/secretary")" = "$DEST/secretary.mjs" ]; then
    rm -f "$HOME/.local/bin/secretary"
    info "Removed ~/.local/bin/secretary"
  fi

  # Remove directories (current + legacy)
  rm -rf "$DEST"
  info "Removed $DEST"
  if [ -d "$LEGACY_DEST" ]; then
    rm -rf "$LEGACY_DEST"
    info "Removed legacy $LEGACY_DEST"
  fi
  info "The Secretary uninstalled successfully."
  exit 0
fi

# ─── INSTALL ─────────────────────────────────────────────────────

echo ""
echo "════════════════════════════════════════════════"
echo "  The Secretary — Installer"
echo "════════════════════════════════════════════════"
echo ""

# Check prerequisites
command -v node &>/dev/null || error "Node.js is required but not found. Install it first."
command -v npm &>/dev/null || error "npm is required but not found. Install it first."

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
[ "$NODE_VERSION" -ge 18 ] 2>/dev/null || error "Node.js 18+ is required (found: $(node -v))"

# Detect LLM backend
HAS_MLX=false
HAS_LLAMA=false
if python3 -c "import mlx_lm" 2>/dev/null; then
  HAS_MLX=true
  info "MLX backend detected (Apple Silicon optimized)"
fi
if command -v llama-server &>/dev/null; then
  HAS_LLAMA=true
  info "llama.cpp backend detected"
fi
if [ "$HAS_MLX" = false ] && [ "$HAS_LLAMA" = false ]; then
  warn "No LLM backend found."
  echo "  Option 1 (recommended for Apple Silicon): pip install mlx-lm"
  echo "  Option 2: brew install llama.cpp"
  echo "  The Secretary will be installed but won't work until a backend is available."
  echo ""
fi

# 0. Migrate legacy install (~/.claude/summarizer → ~/.claude/the-secretary)
if [ -d "$LEGACY_DEST" ] && [ ! -d "$DEST" ]; then
  warn "Legacy install detected at $LEGACY_DEST"
  info "Migrating to $DEST (preserves DB, models, watermarks, cache)..."
  # Stop legacy LLM server before moving
  if [ -f "$LEGACY_DEST/start-llm.sh" ]; then
    bash "$LEGACY_DEST/start-llm.sh" stop 2>/dev/null || true
  fi
  mv "$LEGACY_DEST" "$DEST"
  info "Migrated legacy data to $DEST"
elif [ -d "$LEGACY_DEST" ] && [ -d "$DEST" ]; then
  warn "Both $LEGACY_DEST and $DEST exist. Leaving legacy untouched — please remove manually if no longer needed."
fi

# 1. Create directory structure
info "Creating $DEST"
mkdir -p "$DEST/models"

# 2. Copy source files
info "Copying source files..."
cp "$SCRIPT_DIR/src/summarize.mjs" "$DEST/"
cp "$SCRIPT_DIR/src/todos.mjs" "$DEST/"
cp "$SCRIPT_DIR/src/mcp.mjs" "$DEST/"
cp "$SCRIPT_DIR/src/embed.py" "$DEST/"
cp "$SCRIPT_DIR/src/start-llm.sh" "$DEST/"
# config.json holds the user's choices (provider, model, thresholds): only a
# fresh install gets the shipped one. Keys added later need no merge here,
# summarize.mjs fills any missing key from its own defaults.
[ -f "$DEST/config.json" ] || cp "$SCRIPT_DIR/src/config.json" "$DEST/"
cp "$SCRIPT_DIR/src/package.json" "$DEST/"
cp "$SCRIPT_DIR/src/inject-claude-md.mjs" "$DEST/"
cp "$SCRIPT_DIR/src/secretary.mjs" "$DEST/"
cp "$SCRIPT_DIR/src/search.mjs" "$DEST/"   # shared with CodeIndex (AI.SKILLS/lib/search.mjs)
chmod +x "$DEST/secretary.mjs"
mkdir -p "$HOME/.local/bin"
ln -sf "$DEST/secretary.mjs" "$HOME/.local/bin/secretary"
chmod +x "$DEST/start-llm.sh"

# 2b. Install skill
info "Installing the secretary skill..."
rm -rf "$LEGACY_SKILL_DEST" # renamed to "secretary" in 2.11.0 (/secretary)
rm -rf "$SKILL_DEST" # the skill's own files only: a file dropped from it must not linger
mkdir -p "$SKILL_DEST"
cp -R "$SCRIPT_DIR/skill/." "$SKILL_DEST/"
info "Skill installed at $SKILL_DEST"
mkdir -p "$HOME/.claude/commands"
cp "$SCRIPT_DIR/commands/trim.md" "$SCRIPT_DIR/commands/clean.md" "$HOME/.claude/commands/"
info "Commands /trim and /clean installed"

# 3. Install npm dependencies
info "Installing dependencies..."
cd "$DEST" && npm install --production --silent 2>/dev/null
cd "$SCRIPT_DIR"
info "Dependencies installed."

# 4. Download model
if [ "$HAS_MLX" = true ]; then
  info "MLX will download the model automatically on first use (picked by unified memory, see start-llm.sh)"
  info "Skipping GGUF model download."
elif [ ! -f "$DEST/models/$MODEL_FILE" ]; then
  echo ""
  warn "Downloading GGUF model (~2GB). This may take a few minutes..."
  echo "  URL: $MODEL_URL"
  echo ""

  if command -v curl &>/dev/null; then
    curl -L --progress-bar -o "$DEST/models/$MODEL_FILE" "$MODEL_URL"
  elif command -v wget &>/dev/null; then
    wget --show-progress -O "$DEST/models/$MODEL_FILE" "$MODEL_URL"
  else
    error "Neither curl nor wget found. Download the model manually to: $DEST/models/$MODEL_FILE"
  fi

  if [ -f "$DEST/models/$MODEL_FILE" ]; then
    SIZE=$(du -h "$DEST/models/$MODEL_FILE" | cut -f1)
    info "Model downloaded ($SIZE)"
  else
    error "Model download failed. Download manually from: $MODEL_URL"
  fi
else
  info "GGUF model already present."
fi

# 5. Merge hooks and permissions into settings.json
info "Configuring Claude Code hooks and permissions..."

if [ ! -f "$SETTINGS" ]; then
  mkdir -p "$(dirname "$SETTINGS")"
  echo '{}' > "$SETTINGS"
fi

HOOKS_FILE="$SCRIPT_DIR/hooks.json"
STATUSLINE_FILE="$SCRIPT_DIR/statusline.json"

node -e "
  const fs = require('fs');

  const settings = JSON.parse(fs.readFileSync('$SETTINGS', 'utf-8'));
  const newHooks = JSON.parse(fs.readFileSync('$HOOKS_FILE', 'utf-8'));
  const newStatusLine = JSON.parse(fs.readFileSync('$STATUSLINE_FILE', 'utf-8'));

  if (!settings.hooks) settings.hooks = {};

  for (const [event, matchers] of Object.entries(newHooks)) {
    if (!settings.hooks[event]) settings.hooks[event] = [];

    // Remove existing summarizer hooks (avoid duplicates on re-install)
    settings.hooks[event] = settings.hooks[event].filter(m =>
      !m.hooks?.some(h => h.command?.includes('summarize') || h.command?.includes('start-llm'))
    );

    settings.hooks[event].push(...matchers);
  }

  // The status line shows the context bar, usage and the wait for the previous
  // session's handoff after /clear. Claude Code has ONE status line: a foreign one is left alone.
  if (!settings.statusLine || settings.statusLine.command?.includes('summarize')) {
    settings.statusLine = newStatusLine;
  } else {
    console.log('[!] settings.json already has a statusLine — kept as is; the Secretary status line will not be shown (see INSTALL.md step 5)');
  }

  if (!settings.permissions) settings.permissions = {};
  if (!settings.permissions.allow) settings.permissions.allow = [];

  const perms = [
    'Bash(node ~/.claude/the-secretary/summarize.mjs*)',
    'Bash(bash ~/.claude/the-secretary/start-llm.sh*)',
    'mcp__secretary'
  ];

  for (const perm of perms) {
    if (!settings.permissions.allow.includes(perm)) {
      settings.permissions.allow.push(perm);
    }
  }

  fs.writeFileSync('$SETTINGS', JSON.stringify(settings, null, 2) + '\n');
" || error "Failed to merge hooks into settings.json"

info "Hooks and permissions configured."

# 5b. Register the tools (MCP server)
if command -v claude &>/dev/null; then
  for_each_account mcp remove --scope user secretary || true # absent on a first install
  if for_each_account mcp add --scope user secretary -- node "$DEST/mcp.mjs"; then
    info "Tools registered (MCP server \"secretary\"); open sessions see them after a restart"
  else
    warn "Could not register the tools — run: claude mcp add --scope user secretary -- node $DEST/mcp.mjs"
  fi
else
  warn "claude not found in PATH — register the tools with: claude mcp add --scope user secretary -- node $DEST/mcp.mjs"
fi

# 6. Inject CLAUDE.md snippet
SNIPPET="$SCRIPT_DIR/src/claude-md-snippet.md"
GLOBAL_CLAUDE_MD="$HOME/.claude/CLAUDE.md"

inject_snippet() {
  local target="$1"
  local label="$2"

  # Every branch must emit the version marker, or check-versions.sh cannot see
  # which version is installed.
  local marked
  marked="$(printf '<!-- skill: secretary v%s -->\n' "$PKG_VERSION"; cat "$SNIPPET")"

  if [ ! -f "$target" ]; then
    printf '%s\n' "$marked" > "$target"
    info "Created $label with The Secretary docs"
    return
  fi

  # Remove any existing section (legacy ClaudeSumarizer / The Secretary, or current Memory/notes/reminders)
  if grep -qE "ClaudeSumarizer|The Secretary|Memory / notes / reminders" "$target" 2>/dev/null; then
    node "$SCRIPT_DIR/src/inject-claude-md.mjs" "$target" "$SNIPPET" "$PKG_VERSION"
    info "Updated The Secretary section in $label"
  else
    printf '\n%s\n' "$marked" >> "$target"
    info "Added The Secretary section to $label"
  fi
}

inject_snippet "$GLOBAL_CLAUDE_MD" "~/.claude/CLAUDE.md (global)"

LOCAL_CLAUDE_MD=""
if [ -f ".claude/CLAUDE.md" ]; then
  LOCAL_CLAUDE_MD=".claude/CLAUDE.md"
elif [ -f "CLAUDE.md" ]; then
  LOCAL_CLAUDE_MD="CLAUDE.md"
fi

if [ -n "$LOCAL_CLAUDE_MD" ]; then
  inject_snippet "$LOCAL_CLAUDE_MD" "$LOCAL_CLAUDE_MD (project)"
fi

# 7. Verify installation
echo ""
info "Verifying installation..."

[ -f "$DEST/summarize.mjs" ] || error "summarize.mjs not found"
[ -f "$DEST/start-llm.sh" ] || error "start-llm.sh not found"
[ -f "$DEST/config.json" ] || error "config.json not found"
[ -d "$DEST/node_modules/better-sqlite3" ] || error "better-sqlite3 not installed"
[ -x "$HOME/.local/bin/secretary" ] || error "~/.local/bin/secretary is missing or does not point to an executable launcher"

echo '{}' | node "$DEST/summarize.mjs" incremental 2>/dev/null
info "Secretary script works."

# Try to start LLM
if [ "$HAS_MLX" = true ] || { [ "$HAS_LLAMA" = true ] && [ -f "$DEST/models/$MODEL_FILE" ]; }; then
  echo ""
  info "Starting LLM server..."
  bash "$DEST/start-llm.sh" start
  if curl -s http://localhost:8922/v1/models > /dev/null 2>&1; then
    info "LLM server is running and responding."
  else
    warn "LLM server started but not responding yet. It may need more time to load."
  fi
fi

# Done
echo ""
echo "════════════════════════════════════════════════"
echo "  Installation complete!"
echo "════════════════════════════════════════════════"
echo ""
echo "  Files:    $DEST/"
echo "  Config:   $DEST/config.json"
echo "  Data:     <project>/.claude/the-secretary/ (per project; global notes in $DEST/summaries.db)"
echo ""
echo "  Features:"
echo "    - Every conversation stored verbatim (screenshots included), searchable by words and meaning"
echo "    - Conversation summarization (automatic)"
echo "    - One flat index, no memory types"
echo "    - Save:   \"recuerda que...\" / \"toma nota:\" / \"avísame el viernes...\""
echo "    - Forget: \"olvida que...\" / \"borra la nota de...\" / \"ya hice...\""
echo ""
if [ ! -x "$DEST/venv/bin/python" ]; then
  echo "  Optional semantic search (not installed): see INSTALL.md step 4"
  echo ""
fi
# Upgrades from before 2.5 leave gaps in each project's verbatim index that
# only a rebuild repairs; say so instead of letting the gap go unnoticed.
case "$PKG_INSTALLED" in
  1.*|2.[0-4].*)
    warn "Upgraded from v$PKG_INSTALLED: once per project, from its root, run"
    echo "    node $DEST/summarize.mjs index-turns --rebuild && node $DEST/summarize.mjs index-vectors"
    echo ""
    ;;
esac
echo "  Restart Claude Code to activate the hooks."
echo "  Start it with \`secretary\` (same arguments as \`claude\`) so \`/clean\` and \`/trim\` can reopen a session trimmed."
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) warn "~/.local/bin is not in your PATH — add it to use \`secretary\`" ;; esac
echo "  To uninstall: bash $SCRIPT_DIR/install.sh --uninstall"
echo ""
