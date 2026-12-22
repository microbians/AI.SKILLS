#!/usr/bin/env node
// CodeIndex — incremental symbol index for a codebase, backed by SQLite + universal-ctags.
//
// Purpose: give Claude a fast shortcut to "where is symbol X?" and "what references it?"
// without reading thousands of files. The index is per-project (scoped to the git root or
// cwd), updated incrementally (only files whose content hash changed), and queried in ms.
//
// Storage: <project-root>/.claude/codeindex.db  (SQLite, via the built-in node:sqlite module).
//
// Commands:
//   index            Incremental reindex: rescan changed/added/removed files only.
//   index --full     Drop everything and reindex from scratch.
//   index -v         Verbose: list each added/changed/removed file as it's indexed.
//   where <name>     Print definitions of a symbol  ->  file:line  signature  (kind) + doc.
//   refs <name>      Print every line that mentions a symbol (definitions + plain references).
//   file <path>      List all symbols defined in one file.
//   members <Class>  Every member of a class: its own and those mixed into it from other classes.
//   grep <words…>    Loose search, ranked: words as prefixes of a name's words, its doc or
//                    signature, then substrings; misspelt → the closest names.
//   stats            Index summary: files, symbols, edges, languages, freshness.
//   callers <name>   Relational thread: who calls/uses a symbol (symbol→symbol edges).
//   deps <file>      Relational thread: what a file imports + the local files it calls into.
//   arch             Relational thread: module dependency map, derived from the edge graph.
//   flow <module>    Relational thread: up/downstream of a module.
//   lint [rule…] [path…]  Structure: module-cycle, tangle, field-leak, shallow-module, hidden-modules.
//   lint --new       Only the problems new or worse since the last lint of those rules.
//   lint --all       Nothing cut short.  lint --json: the findings as JSON.
//   --help
//
// Requires: universal-ctags (NOT the BSD ctags shipped with macOS) and node >= 22 (node:sqlite).

import { DatabaseSync } from 'node:sqlite';
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { readFileSync, writeFileSync, statSync, existsSync, mkdirSync, unlinkSync, readdirSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { foldAccents, ftsPrefixQuery, editDistance } from './search.mjs';

// ─── Project root resolution ─────────────────────────────────────
// Climb to the git root so the index is stable regardless of cwd inside the repo.
// Falls back to cwd when not in a git repo.
function projectRoot() {
  try {
    const root = execSync('git rev-parse --show-toplevel', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (root) return root;
  } catch { /* not a git repo */ }
  return process.cwd();
}

const ROOT = projectRoot();
const DB_DIR = join(ROOT, '.claude');
const DB_PATH = join(DB_DIR, 'codeindex.db');

// The index DB lives inside the project — keep it out of version control.
// Idempotent: only appends the entry if a .gitignore exists and lacks it.
function ensureGitignored() {
  const giPath = join(ROOT, '.gitignore');
  const entry = '.claude/codeindex.db';
  let body = '';
  if (existsSync(giPath)) {
    body = readFileSync(giPath, 'utf-8');
    // Skip if already covered — by the exact entry OR by an existing glob/dir rule
    // that already matches the DB (e.g. `*.db`, `.claude/`, `.claude/*`).
    const covered = body.split('\n').map((l) => l.trim()).some((l) =>
      l === entry || l === '/' + entry ||
      l === '*.db' || l === '*.db*' ||
      l === '.claude/' || l === '.claude' || l === '.claude/*'
    );
    if (covered) return;
  } else {
    return; // no .gitignore — don't create one, the project may not be a repo
  }
  const sep = body.endsWith('\n') || body === '' ? '' : '\n';
  writeFileSync(giPath, body + sep + entry + '\n');
}

// ─── ctags discovery ─────────────────────────────────────────────
// macOS ships a BSD ctags at /usr/bin/ctags that does NOT support --output-format=json
// nor modern languages. We must use universal-ctags. Detect it explicitly.
function findUniversalCtags() {
  const candidates = ['ctags', 'universal-ctags', '/opt/homebrew/bin/ctags', '/usr/local/bin/ctags'];
  for (const bin of candidates) {
    try {
      const out = execFileSync(bin, ['--version'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (/Universal Ctags/i.test(out)) return bin;
    } catch { /* not this one */ }
  }
  return null;
}

const CTAGS = findUniversalCtags();

function requireCtags() {
  if (!CTAGS) {
    console.error('[CodeIndex] universal-ctags not found.');
    console.error('  macOS ships an incompatible BSD ctags. Install universal-ctags:');
    console.error('    brew install universal-ctags          (macOS)');
    console.error('    apt-get install universal-ctags       (Debian/Ubuntu)');
    process.exit(2);
  }
}

// ─── DB schema ───────────────────────────────────────────────────
function openDb() {
  if (!existsSync(DB_DIR)) mkdirSync(DB_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      path  TEXT PRIMARY KEY,   -- relative to project root
      hash  TEXT NOT NULL,      -- sha1 of contents at last index
      mtime INTEGER NOT NULL    -- mtimeMs, used as a cheap pre-filter
    );
    CREATE TABLE IF NOT EXISTS symbols (
      name  TEXT NOT NULL,
      kind  TEXT,               -- class, function, method, variable, …
      path  TEXT NOT NULL,
      line  INTEGER NOT NULL,
      scope TEXT,               -- enclosing class/namespace, if any
      lang  TEXT,
      sig   TEXT,               -- signature (params/types), from ctags
      doc   TEXT                -- one-line intent: leading comment/docstring above the symbol
    );
    CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(name);
    CREATE INDEX IF NOT EXISTS idx_symbols_path ON symbols(path);
    -- The relational thread: how the project wires together. One row per edge
    -- src → dst, extracted deterministically (no LLM) during the same per-file
    -- scan that fills symbols. Two edge kinds:
    --   import — src_path's file imports/requires the module dst_name (dst_path
    --            is the resolved on-disk target when it could be located, else NULL).
    --   uses   — the symbol src_name (defined at src_path) calls/references the
    --            known symbol dst_name (resolved against the symbols table; only
    --            edges whose dst is an indexed definition are kept, to stay exact).
    -- The module-level architecture map is DERIVED from these rows by aggregating
    -- per directory at query time — no separate table, one source of truth.
    CREATE TABLE IF NOT EXISTS refs (
      kind     TEXT NOT NULL,     -- import | uses
      src_name TEXT,              -- enclosing symbol on the source side (NULL for file-level imports)
      src_path TEXT NOT NULL,     -- file the edge originates from
      src_line INTEGER,           -- line of the import / call site
      dst_name TEXT NOT NULL,     -- imported module specifier, or called symbol
      dst_path TEXT               -- resolved target file (NULL when unresolved/external)
    );
    CREATE INDEX IF NOT EXISTS idx_refs_dst  ON refs(dst_name);
    CREATE INDEX IF NOT EXISTS idx_refs_src  ON refs(src_path);
    CREATE INDEX IF NOT EXISTS idx_refs_kind ON refs(kind);
    -- Mixins: class source's members laid onto class target (JS/TS), found where
    -- the project wires them (Object.assign(T.prototype, S.prototype), a *mix*(T, S)
    -- helper, TypeScript's applyMixins(T, [S…])). A member of the source is then a
    -- member of the target too: where/file/members show it so.
    CREATE TABLE IF NOT EXISTS mixins (
      target TEXT NOT NULL,       -- the class that receives the members
      source TEXT NOT NULL,       -- the class whose members are copied
      path   TEXT NOT NULL,       -- file where the wiring is
      line   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mixins_source ON mixins(source);
    CREATE INDEX IF NOT EXISTS idx_mixins_target ON mixins(target);
    -- Loose search (grep): each symbol's name split into words (_loadUser → "load user"),
    -- its doc and signature, one row per symbols row (same rowid). unicode61 with
    -- remove_diacritics so "funcion" finds "función". Same method as The Secretary.
    CREATE VIRTUAL TABLE IF NOT EXISTS symbols_fts USING fts5(
      words, doc, sig,
      tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  `);
  return db;
}

// Extensions worth feeding to ctags: real source + docs/markup that carry
// symbols. Deliberately EXCLUDES data formats (.json/.xml/.yaml/.toml): ctags
// extracts no useful code symbols from them, but a project can hold thousands
// of data/cache files (one per record), and indexing them all is what OOMs the
// process on a big tree. The non-git fallback enumerates ONLY these so a sweep
// never drags in media/data/binaries (.jpg/.mp3/.db/.json …). Value-agnostic:
// keyed on file type, never on a project's folder names.
const INDEXABLE_EXTS = [
  'php', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'go', 'rs', 'rb',
  'java', 'kt', 'c', 'h', 'cpp', 'cc', 'hpp', 'cs', 'swift', 'scala', 'sh',
  'bash', 'zsh', 'pl', 'pm', 'lua', 'sql', 'css', 'scss', 'sass', 'less',
  'html', 'htm', 'vue', 'svelte', 'md',
];

// Parse one .gitignore into rules scoped to the directory that holds it (`base`,
// '' for the root). Supports the subset that matters for pruning a sweep:
// blank/comment lines, `!` negation, `*`/`**` globs, a trailing `/` (matches
// directories only) and anchoring — a slash at the start or in the middle ties
// the pattern to `base`; otherwise it matches a name at any depth below it.
// Best-effort, not a full gitignore impl — only used in the non-git sweep.
function gitignoreRules(dir, base) {
  let body;
  try { body = readFileSync(join(dir, '.gitignore'), 'utf-8'); } catch { return []; }
  const rules = [];
  for (let line of body.split('\n')) {
    line = line.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    let negate = false;
    if (line.startsWith('!')) { negate = true; line = line.slice(1); }
    const dirOnly = line.endsWith('/');
    const pat = line.replace(/\/+$/, '');
    const anchored = pat.includes('/');
    const glob = pat.replace(/^\/+/, '');
    if (!glob) continue;
    const rx = glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '\0')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '[^/]')
      .replace(/\0/g, '.*');
    const re = new RegExp(anchored ? `^${rx}$` : `(^|/)${rx}$`);
    rules.push({ base, re, negate, dirOnly });
  }
  return rules;
}

// Last matching rule wins, as in git. `rel` is relative to ROOT.
function isIgnored(rules, rel, isDir) {
  let ignored = false;
  for (const { base, re, negate, dirOnly } of rules) {
    if (dirOnly && !isDir) continue;
    if (base && !rel.startsWith(base + '/')) continue;
    if (re.test(base ? rel.slice(base.length + 1) : rel)) ignored = !negate;
  }
  return ignored;
}

// ─── File enumeration (git-aware, respects .gitignore) ───────────
// Directory names that are never source to index, at any depth: VCS internals,
// dependency trees, build/cache output, and tool-generated backup dirs
// (SafeEdit's per-edit snapshots would otherwise duplicate every symbol N
// times). Pruned in BOTH the git and non-git paths. Tool conventions, not any
// one project's layout.
const PRUNE_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.turbo',
  '.safe-edit-backups', '.backups',
]);
const inPrunedDir = (p) => p.split('/').slice(0, -1).some((d) => PRUNE_DIRS.has(d));
const INDEXABLE_RE = new RegExp(`\\.(${INDEXABLE_EXTS.join('|')})$`);

// No git → walk the tree ourselves, honoring every .gitignore on the way (each
// scoped to its own directory, as git does) and pruning ignored dirs before
// descending. Restricted to indexable extensions so a media/data tree that no
// .gitignore lists can't swallow the sweep.
function walkFiles(dir, rel, rules, out) {
  const scoped = rules.concat(gitignoreRules(dir, rel));
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const childRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (PRUNE_DIRS.has(e.name) || isIgnored(scoped, childRel, true)) continue;
      walkFiles(join(dir, e.name), childRel, scoped, out);
    } else if (e.isFile() && INDEXABLE_RE.test(e.name) && !isIgnored(scoped, childRel, false)) {
      out.push(childRel);
    }
  }
  return out;
}

function listFiles() {
  // git ls-files gives tracked + cached files and honors every .gitignore for
  // free. Fall back to our own sweep when not in a repo.
  try {
    const out = execSync('git ls-files --cached --others --exclude-standard', {
      cwd: ROOT, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024,
    });
    // Build/vendor output can still be tracked or un-ignored; prune it here too.
    return out.split('\n').filter(Boolean).filter((p) => !inPrunedDir(p));
  } catch {
    return walkFiles(ROOT, '', [], []);
  }
}

// ─── Docstring / leading-comment extraction ──────────────────────
// Given the file's lines and a symbol's 1-based line, return the one-line
// intent that the author already wrote: the comment block immediately above
// the symbol, or a same-line trailing comment. Language-agnostic — handles
// //, #, /* */, """ """, and JSDoc/banner styles. Returns null when none.
function leadingDoc(lines, defLine) {
  const trailing = lines[defLine - 1] || '';
  // Same-line trailing comment:  const X = 1  // does the thing
  const tm = trailing.match(/(?:\/\/|#)\s?(.+)$/);

  // Strip comment markers from a line, leaving only its prose.
  const strip = (l) => l
    .replace(/^\s*(\/\*\*?|\*\/|\*|\/\/|#|"""|''')?/, '')
    .replace(/(\*\/|"""|''')\s*$/, '')
    .trim();
  // A section banner is decorative, not a docstring: either a pure rule
  // (── ── , ====, ####) with no prose once stripped, or a centered label
  // wrapped in run-of-divider chars on at least one side (── DB schema ──).
  const isDivider = (l) => {
    const s = strip(l);
    if (!/[\p{L}\p{N}]/u.test(s)) return true;  // pure rule: no letters/digits at all
    // Wrapped label: a run of 2+ non-alphanumeric, non-space chars (any box-drawing
    // glyph: ─ ═ ━ = # * ~ …) hugging the start or end → it's a section banner.
    return /^[^\p{L}\p{N}\s]{2,}/u.test(s) || /[^\p{L}\p{N}\s]{2,}$/u.test(s);
  };

  // Walk upward over a contiguous comment block directly above the symbol.
  const collected = [];
  let i = defLine - 2; // 0-based index of the line just above the definition
  // Skip a single blank line between comment and symbol (common in Python).
  if (i >= 0 && lines[i].trim() === '') i--;

  // Block comment closing on the line above:  …  */  or  …  """
  if (i >= 0 && /(\*\/|"""|''')\s*$/.test(lines[i])) {
    while (i >= 0) {
      collected.unshift(lines[i]);
      if (/(^|\s)(\/\*\*?|"""|''')/.test(lines[i])) break;
      i--;
    }
  } else {
    // Line-comment block:  consecutive //, #, or * (JSDoc continuation) lines.
    // Stop at a divider so a section banner above the doc isn't absorbed.
    while (i >= 0 && /^\s*(\/\/|#|\*)/.test(lines[i]) && !isDivider(lines[i])) {
      collected.unshift(lines[i]);
      i--;
    }
  }

  const fromBlock = collected
    .map(strip)
    .filter((l) => l && !isDivider(l))  // drop blank and divider lines inside the block
    .join(' ')
    .trim();

  const doc = fromBlock || (tm ? tm[1].trim() : '');
  if (!doc) return null;
  // Keep it a single concise line.
  return doc.replace(/\s+/g, ' ').slice(0, 200);
}

// Extra ctags regex rules: capture JS functions declared inside <script> blocks
// in PHP/HTML templates, which the native PHP/HTML parsers skip entirely (they
// only see the host language). Covers `function name(` and `const|let|var name =
// function|(|async`. Tagged kind 'embeddedjs' (one-letter ctags code J) so a
// result is visibly JS-in-a-template, not a native symbol. The kind name must be
// alphanumeric — a hyphen makes ctags reject the whole option and emit zero
// symbols. Value-agnostic; only fires inside these host languages.
const EMBEDDED_JS_RULES = ['PHP', 'HTML'].flatMap((host) => [
  `--regex-${host}=/^[[:space:]]*(async[[:space:]]+)?function[[:space:]]+([a-zA-Z_$][a-zA-Z0-9_$]*)[[:space:]]*\\(/\\2/J,embeddedjs,JS function in a template/`,
  `--regex-${host}=/^[[:space:]]*(const|let|var)[[:space:]]+([a-zA-Z_$][a-zA-Z0-9_$]*)[[:space:]]*=[[:space:]]*(async[[:space:]]+)?(function|\\()/\\2/J,embeddedjs,JS function in a template/`,
]);

// ─── ctags extraction for a single file ──────────────────────────
// Returns an array of {name, kind, line, scope, lang, sig, doc}.
// `lines` is the file split into lines (passed in to avoid a second read).
function extractSymbols(relPath, lines) {
  const abs = join(ROOT, relPath);
  let raw;
  try {
    raw = execFileSync(
      CTAGS,
      ['--output-format=json', '--fields=+nKlS', ...EMBEDDED_JS_RULES, '-f', '-', abs],
      { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }
    );
  } catch {
    return []; // unsupported language / parse error — skip silently
  }
  const out = [];
  for (const lineStr of raw.split('\n')) {
    if (!lineStr) continue;
    let t;
    try { t = JSON.parse(lineStr); } catch { continue; }
    if (t._type !== 'tag' || !t.name || !t.line) continue;
    out.push({
      name: t.name,
      kind: t.kind || null,
      line: t.line,
      scope: t.scope || null,
      lang: t.language || null,
      sig: t.signature || null,
      doc: leadingDoc(lines, t.line),
    });
  }
  return out;
}

// ─── Import extraction (file-level edges) ────────────────────────
// Scan a file for import/require/include statements and return the raw module
// specifiers it pulls in: { dstName, line }. Language-agnostic via a small set
// of patterns covering the common ecosystems (JS/TS, Python, Go, Rust, Ruby,
// shell `source`, C/C++ include). The specifier is kept verbatim — resolution
// to an on-disk file (when local) happens later, once all paths are known.
function extractImports(lines) {
  const out = [];
  const patterns = [
    /\bimport\b[^'"]*['"]([^'"]+)['"]/,            // ES import ... from '...' / import '...'
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/,      // CommonJS require('...')
    /\bfrom\s+([.\w]+)\s+import\b/,                // Python: from x.y import z
    /^\s*import\s+([.\w]+)/,                        // Python/Go/Java: import x.y
    /^\s*(?:source|\.)\s+["']?([^\s"';]+)/,        // shell: source file / . file
    /^\s*#\s*include\s+[<"]([^>"]+)[>"]/,          // C/C++: #include <x>
    /\buse\s+([\w:]+)/,                             // Rust: use a::b::c
  ];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const re of patterns) {
      const m = line.match(re);
      if (m && m[1]) { out.push({ dstName: m[1], line: i + 1 }); break; }
    }
  }
  return out;
}

// Resolve a local import specifier to an indexed file path, or null if external
// (a bare package name like 'react' / 'os' that isn't a relative/abs project path).
// Tries the specifier as-is and with the common source extensions + /index.
function resolveImport(spec, fromPath, knownPaths) {
  // Only relative/absolute specifiers can be local files; bare names are external.
  if (!/^[./]/.test(spec)) return null;
  const baseDir = dirname(fromPath);
  const cand = spec.startsWith('/') ? spec.slice(1) : join(baseDir, spec);
  const norm = cand.replace(/\\/g, '/');
  const exts = ['', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.rb'];
  for (const e of exts) if (knownPaths.has(norm + e)) return norm + e;
  for (const e of exts.slice(1)) if (knownPaths.has(join(norm, 'index' + e))) return join(norm, 'index' + e);
  return null;
}

// Source-code file? Used to gate 'uses' edge extraction to real code (docs and
// markdown only mention symbol names; they aren't callers). Extension-based.
const CODE_EXTS = new Set([
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'rb', 'java',
  'c', 'h', 'cpp', 'cc', 'hpp', 'cs', 'php', 'swift', 'kt', 'scala', 'sh', 'bash',
]);
function isCodeFile(p) {
  const ext = (p.split('.').pop() || '').toLowerCase();
  return CODE_EXTS.has(ext);
}

// (line → the last of `defs` defined at or above it: the symbol a line sits inside)
function enclosingOf(defs) {
  const sorted = [...defs].sort((a, b) => a.line - b.line);
  return (lineNo) => {
    let cur = null;
    for (const d of sorted) { if (d.line <= lineNo) cur = d; else break; }
    return cur;
  };
}

// (a code line without its strings and trailing comment: only identifiers that are code)
const codeOnly = (line) => line.replace(/(["'`]).*?\1/g, '').replace(/(?:\/\/|#).*$/, '');

// ─── Call/usage extraction (symbol → symbol edges) ───────────────
// For one file, find which KNOWN symbols (defined anywhere in the index) are
// referenced, and attribute each reference to the enclosing defined symbol of
// this file. Deterministic and conservative: we only emit an edge when the
// referenced token is a real indexed definition (in defByName) AND it isn't the
// definition site itself — so the graph stays exact instead of guessing.
// `localDefs` is this file's own definitions, used to attribute each call site
// to the function/method it sits inside.
function extractCalls(relPath, lines, localDefs, defByName) {
  const edges = [];
  const enclosingDef = enclosingOf(localDefs);
  const enclosing = (lineNo) => enclosingDef(lineNo)?.name ?? null;
  // Match identifier-shaped tokens; for each, if it names a known definition
  // elsewhere, record an edge. Cap per-file work to keep indexing fast.
  const seen = new Set(); // dedupe (srcName, dstName) within the file
  for (let i = 0; i < lines.length; i++) {
    const ids = codeOnly(lines[i]).match(/[A-Za-z_$][\w$]*/g);
    if (!ids) continue;
    for (const id of ids) {
      const dst = defByName.get(id);
      if (!dst) continue;                       // not a known definition
      if (dst.path === relPath && dst.line === i + 1) continue; // its own def site
      const src = enclosing(i + 1);
      const key = `${src}|${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ srcName: src, srcLine: i + 1, dstName: id, dstPath: dst.path });
    }
  }
  return edges;
}

// ─── Mixin extraction (class → class) ─────────────────────────────
// Where a file lays one class's members onto another's prototype. Recognised:
//   Object.assign(T.prototype, S.prototype, …) / Object.assign(T.prototype, S)
//   <name containing "mix">(T, S)            — a project's own mixin helper
//   <name containing "mix">(T, [S1, S2, …])  — TypeScript handbook's applyMixins
//   for (const m of [S1, S2, …]) <mix…>(T, m) — the helper called over a list
// The helper's own definition (function mixInto(target, source) { …) is skipped.
// Returns [{ target, source, line }]. Text patterns, JS/TS shaped.
const IDENT_RE = /^[A-Za-z_$][\w$]*$/;
const MIX_ASSIGN = /Object\.assign\(\s*([A-Za-z_$][\w$]*)\.prototype\s*,([^)]*)\)/;
const MIX_LIST = /\b\w*[mM]ix\w*\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*\[([^\]]*)\]/;
const MIX_ONE = /\b\w*[mM]ix\w*\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\)/;
const MIX_LOOP = /for\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\s+\[([^\]]*)\]/;
const MIX_DEFINITION = /\bfunction\s+\w*mix\w*\s*\(|\b\w*mix\w*\s*\([^)]*\)\s*\{/i;
function extractMixins(lines) {
  const out = [];
  const names = (list) => list.split(',').map((x) => x.trim().replace(/\.prototype$/, '')).filter((x) => IDENT_RE.test(x));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\/\/.*$/, '');
    if (MIX_DEFINITION.test(line) && !/\bfor\s*\(/.test(line)) continue;
    let m = line.match(MIX_ASSIGN);
    if (m) { for (const src of names(m[2])) out.push({ target: m[1], source: src, line: i + 1 }); continue; }
    m = line.match(MIX_LIST);
    if (m) { for (const src of names(m[2])) out.push({ target: m[1], source: src, line: i + 1 }); continue; }
    m = line.match(MIX_ONE);
    if (m) {
      // (the helper called over a list: the loop variable stands for each class in it)
      const loop = line.match(MIX_LOOP);
      const sources = loop && loop[1] === m[2] ? names(loop[2]) : [m[2]];
      for (const src of sources) out.push({ target: m[1], source: src, line: i + 1 });
    }
  }
  return out;
}

// (source class → the classes it is mixed into; target → its mixin sources)
function mixinMaps(db) {
  const into = new Map(), from = new Map();
  for (const r of db.prepare('SELECT DISTINCT target, source FROM mixins').all()) {
    if (!into.has(r.source)) into.set(r.source, []);
    into.get(r.source).push(r.target);
    if (!from.has(r.target)) from.set(r.target, []);
    from.get(r.target).push(r.source);
  }
  return { into, from };
}
// (the files a class's members are read from when it has mixins: the target's, where
// it is wired; a source's, where that class is defined — copies of a class elsewhere in
// the tree, an old version kept for comparison, are left out. null: no restriction)
function mixinPaths(db, cls) {
  const wired = db.prepare('SELECT DISTINCT path FROM mixins WHERE target = ?').all(cls).map((r) => r.path);
  if (!wired.length) return null;
  const paths = new Map([[cls, new Set(wired)]]);
  for (const r of db.prepare('SELECT DISTINCT source FROM mixins WHERE target = ?').all(cls)) {
    paths.set(r.source, new Set(db.prepare("SELECT DISTINCT path FROM symbols WHERE name = ? AND kind = 'class'").all(r.source).map((x) => x.path)));
  }
  return paths;
}
// (a symbol's scope as shown: "Source → Target (mixin)" when Source is mixed into Target)
function scopeLabel(scope, into) {
  if (!scope) return '';
  const t = into.get(scope);
  return t ? `  in ${scope} → ${t.join(', ')} (mixin)` : `  in ${scope}`;
}

// (a name as the words it is made of, plus itself: _loadUser → "_loadUser load User",
// HTTPServer2 → "HTTPServer2 HTTP Server 2", so a search finds it by any of them)
function nameWords(name) {
  const split = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return split === name ? name : `${name} ${split}`;
}

// (the names a 'uses' edge can point at: callable definitions whose name is defined once
// in the whole index, name → { path, line, kind }. An ambiguous name — a start() in two
// subprojects — can't be attributed without guessing, so it is left out)
const CALLABLE = new Set(['function', 'method', 'class', 'interface', 'struct', 'trait', 'enum', 'func', 'def', 'member']);
function callableTargets(db) {
  const defCount = new Map();
  const defByName = new Map();
  for (const r of db.prepare('SELECT name, path, line, kind FROM symbols').all()) {
    if (!CALLABLE.has((r.kind || '').toLowerCase())) continue;
    defCount.set(r.name, (defCount.get(r.name) || 0) + 1);
    if (!defByName.has(r.name)) defByName.set(r.name, { path: r.path, line: r.line, kind: r.kind });
  }
  for (const [n, c] of defCount) if (c > 1) defByName.delete(n);
  return defByName;
}

// Bump when the schema gains a table a full rebuild must fill.
const SCHEMA_VERSION = '3';

// Progress of a running index, for a status line to draw: <project>/.claude/codeindex.progress
// = { pid, phase: 'files' | 'links' | 'saving', done, total }. Written only once a run has
// lasted a second (a quick incremental run never shows), at most twice a second, and
// removed when the run ends — finished or failed. A reader drops it if pid is gone.
const PROGRESS_PATH = join(DB_DIR, 'codeindex.progress');
function progressWriter() {
  const start = Date.now();
  let last = 0;
  return {
    step(phase, done, total, force = false) {
      const now = Date.now();
      if (now - start < 1000 || (!force && now - last < 500)) return;
      last = now;
      try { writeFileSync(PROGRESS_PATH, JSON.stringify({ pid: process.pid, phase, done, total })); } catch { /* read-only tree */ }
    },
    end() { try { unlinkSync(PROGRESS_PATH); } catch { /* never written */ } },
  };
}

// ─── One run per project, never on a folder of projects ──────────
// The home folder, the disk's root or a folder above home holds projects rather than being one: walking it means
// the whole account (Library, iCloud placeholders whose reads block), so such a run hung forever and every session
// started there added one more. Never indexed.
function isProjectFolder(root) {
  const home = homedir();
  return root !== '/' && root !== home && !home.startsWith(root + '/');
}

// codeindex-<project hash>.lock in the system's temp folder (never in the project, so never committed) =
// { pid, started } while a run indexes. A second run of the same project leaves
// it alone; one older than STALE_MS is taken as hung (a blocked read never returns, so it can't time itself out)
// and is killed — only if that pid is still a codeindex process.
const LOCK_PATH = join(tmpdir(), `codeindex-${createHash('sha1').update(ROOT).digest('hex').slice(0, 12)}.lock`);
const STALE_MS = 5 * 60 * 1000;   // read.mjs drops a progress file this old
function takeLock() {
  try {
    const { pid, started } = JSON.parse(readFileSync(LOCK_PATH, 'utf-8'));
    let command = '';
    try { command = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf-8' }); } catch { /* gone */ }
    if (command.includes('codeindex')) {
      if (Date.now() - started < STALE_MS) return false;
      try { process.kill(pid, 'SIGKILL'); } catch { /* ended meanwhile */ }
      try { unlinkSync(PROGRESS_PATH); } catch { /* never written */ }
    }
  } catch { /* no lock, or unreadable: free */ }
  try { writeFileSync(LOCK_PATH, JSON.stringify({ pid: process.pid, started: Date.now() })); } catch { /* run unlocked */ }
  process.on('exit', () => {
    try { if (JSON.parse(readFileSync(LOCK_PATH, 'utf-8')).pid === process.pid) unlinkSync(LOCK_PATH); } catch { /* gone */ }
  });
  return true;
}

// ─── Incremental index ───────────────────────────────────────────
function doIndex({ full = false, verbose = false } = {}) {
  if (!isProjectFolder(ROOT)) {
    console.log(`[CodeIndex] skipped: ${ROOT} is a folder of projects, not a project`);
    process.exit(0);
  }
  if (!takeLock()) {
    console.log('[CodeIndex] skipped: this project is already being indexed');
    process.exit(0);
  }
  requireCtags();
  ensureGitignored();
  const db = openDb();

  // (an index made before a table existed has nothing in it: rebuilt whole once)
  const schema = db.prepare("SELECT value FROM meta WHERE key='schema'").get();
  if (!schema || schema.value !== SCHEMA_VERSION) full = true;
  if (full) {
    db.exec('DELETE FROM files; DELETE FROM symbols; DELETE FROM mixins; DELETE FROM symbols_fts;');
  }

  const known = new Map(); // path -> {hash, mtime}
  for (const row of db.prepare('SELECT path, hash, mtime FROM files').all()) {
    known.set(row.path, { hash: row.hash, mtime: row.mtime });
  }

  const current = listFiles();
  const currentSet = new Set(current);

  const insSym = db.prepare('INSERT INTO symbols (name, kind, path, line, scope, lang, sig, doc) VALUES (?,?,?,?,?,?,?,?)');
  const delSymOnly = db.prepare('DELETE FROM symbols WHERE path = ?');
  const delFts = db.prepare('DELETE FROM symbols_fts WHERE rowid IN (SELECT rowid FROM symbols WHERE path = ?)');
  const delSym = { run: (path) => { delFts.run(path); delSymOnly.run(path); } };
  const insFts = db.prepare('INSERT INTO symbols_fts (rowid, words, doc, sig) VALUES (?,?,?,?)');
  const insRef = db.prepare('INSERT INTO refs (kind, src_name, src_path, src_line, dst_name, dst_path) VALUES (?,?,?,?,?,?)');
  const delRef = db.prepare('DELETE FROM refs WHERE src_path = ?');
  const upFile = db.prepare('INSERT OR REPLACE INTO files (path, hash, mtime) VALUES (?,?,?)');
  const delFile = db.prepare('DELETE FROM files WHERE path = ?');
  const insMix = db.prepare('INSERT INTO mixins (target, source, path, line) VALUES (?,?,?,?)');
  const delMix = db.prepare('DELETE FROM mixins WHERE path = ?');

  let changed = 0, added = 0, removed = 0, skipped = 0;
  // Files whose symbols changed this run — their refs must be re-extracted in a
  // second pass, once the full symbol table is up to date (call resolution needs it).
  const touched = new Map(); // relPath -> lines[]

  const progress = progressWriter();
  db.exec('BEGIN');
  try {
    // Removed files: in DB but no longer on disk.
    for (const path of known.keys()) {
      if (!currentSet.has(path)) {
        delSym.run(path);
        delRef.run(path);
        delMix.run(path);
        delFile.run(path);
        removed++;
        if (verbose) console.log(`  - ${path}`);
      }
    }

    let fileIndex = 0;
    for (const path of current) {
      progress.step('files', fileIndex++, current.length);
      const abs = join(ROOT, path);
      let st;
      try { st = statSync(abs); } catch { continue; }
      if (!st.isFile() || st.size > 2 * 1024 * 1024) { skipped++; continue; } // skip huge/binary-ish

      const prev = known.get(path);
      // Cheap pre-filter on mtime, then confirm with hash to avoid false reindex.
      if (prev && prev.mtime === Math.floor(st.mtimeMs)) { skipped++; continue; }

      // Read once: reuse the same buffer for the content hash and for
      // deriving each symbol's leading-comment doc (avoids a second read).
      let buf;
      try { buf = readFileSync(abs); } catch { continue; }
      const hash = createHash('sha1').update(buf).digest('hex');
      if (prev && prev.hash === hash) {
        // Content unchanged but mtime moved — refresh mtime only.
        upFile.run(path, hash, Math.floor(st.mtimeMs));
        skipped++;
        continue;
      }

      const lines = buf.toString('utf-8').split('\n');
      // Skip minified / single-line blobs (bundled .min.js, one-line caches):
      // a single multi-hundred-KB line makes ctags and the docstring regexes
      // thrash and can blow the heap. No real source has a 50KB+ line; this is
      // a content guard, value-agnostic, distinct from the per-file size cap.
      if (lines.some((l) => l.length > 50000)) { skipped++; continue; }
      const syms = extractSymbols(path, lines);
      delSym.run(path);
      for (const s of syms) {
        const { lastInsertRowid } = insSym.run(s.name, s.kind, path, s.line, s.scope, s.lang, s.sig, s.doc);
        insFts.run(lastInsertRowid, nameWords(s.name), s.doc, s.sig);
      }
      delMix.run(path);
      if (isCodeFile(path)) for (const x of extractMixins(lines)) insMix.run(x.target, x.source, path, x.line);
      upFile.run(path, hash, Math.floor(st.mtimeMs));
      touched.set(path, lines);
      if (prev) changed++; else added++;
      if (verbose) console.log(`  ${prev ? '~' : '+'} ${path}  (${syms.length} symbols)`);
    }

    // ── Second pass: the relational thread ──────────────────────────
    // Now that the symbol table reflects every change, (re)build refs for the
    // touched files. defByName maps each known definition name to its primary
    // site, so call edges resolve to real targets only. On a --full rebuild we
    // also clear the whole refs table up front so nothing stale survives.
    if (full) db.exec('DELETE FROM refs;');
    if (touched.size) {
      const knownPaths = currentSet;
      // Only callable definitions are valid 'uses' targets. Variables/constants/
      // properties have generic names (db, path, root, lines) that collide across
      // unrelated projects and would forge bogus cross-module edges — restricting
      // to callables keeps the graph (and the derived architecture map) exact.
      // Also drop names that resolve to MORE THAN ONE callable definition: an
      // ambiguous name (e.g. a `start()` defined in two projects) can't be
      // attributed to one target without guessing, so we skip it entirely.
      const defByName = callableTargets(db);
      let linkIndex = 0;
      for (const [path, lines] of touched) {
        progress.step('links', linkIndex++, touched.size);
        delRef.run(path);
        // Imports — file-level edges.
        for (const imp of extractImports(lines)) {
          insRef.run('import', null, path, imp.line, imp.dstName, resolveImport(imp.dstName, path, knownPaths));
        }
        // Uses — symbol→symbol edges, attributed to the enclosing local definition.
        // Only from actual CODE files: docs/markdown mention symbol names in prose
        // and snippets, which would forge phantom dependency edges (a README is not
        // a caller). Restricting 'uses' to code keeps the architecture map honest.
        if (!isCodeFile(path)) continue;
        const localDefs = db.prepare('SELECT name, line FROM symbols WHERE path = ?').all(path);
        for (const e of extractCalls(path, lines, localDefs, defByName)) {
          insRef.run('uses', e.srcName, path, e.srcLine, e.dstName, e.dstPath);
        }
      }
    }

    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)')
      .run('last_indexed', String(Math.floor(Date.now() / 1000)));
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)').run('schema', SCHEMA_VERSION);
    progress.step('saving', 1, 1, true);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    progress.end();
  }

  db.close();
  return { added, changed, removed, skipped, total: current.length };
}

// ─── Queries ─────────────────────────────────────────────────────
function openDbReadonly() {
  if (!existsSync(DB_PATH)) {
    console.error('[CodeIndex] no index yet — run:  node codeindex.mjs index');
    process.exit(3);
  }
  return new DatabaseSync(DB_PATH, { readOnly: true });
}

// where <name> or where <Class.member>: the member as the class has it — its own, or
// from a class mixed into it (mixins)
function where(name) {
  const db = openDbReadonly();
  const { into, from } = mixinMaps(db);
  let rows;
  const dot = name.lastIndexOf('.');
  if (dot > 0) {
    const cls = name.slice(0, dot), member = name.slice(dot + 1), scopes = [cls, ...(from.get(cls) || [])];
    rows = db.prepare(
      `SELECT path, line, kind, scope, lang, sig, doc FROM symbols WHERE name = ? AND scope IN (${scopes.map(() => '?').join(',')}) ORDER BY path, line`
    ).all(member, ...scopes);
    const paths = mixinPaths(db, cls);
    if (paths) rows = rows.filter((r) => paths.get(r.scope)?.has(r.path));
    name = member;
  } else {
    rows = db.prepare(
      'SELECT path, line, kind, scope, lang, sig, doc FROM symbols WHERE name = ? ORDER BY path, line'
    ).all(name);
  }
  if (!rows.length) {
    const near = nearNames(db, name);
    console.log(`No symbol named "${name}".` + (near.length ? `  Closest names: ${near.join(', ')}` : '') + `  Loose search:  grep ${name}`);
  } else {
    for (const r of rows) {
      const scope = scopeLabel(r.scope, into);
      console.log(`${r.path}:${r.line}\t${name}${r.sig || ''}\t(${r.kind || '?'})${scope}`);
      if (r.doc) console.log(`    ${r.doc}`);
    }
  }
  db.close();
}

// The indexed names closest to a misspelt one (case, accents and leading _/$ ignored)
function nearNames(db, word, count = 8) {
  const fold = (s) => foldAccents(s).replace(/^[_$]+/, '');
  const w = fold(word), limit = Math.max(1, Math.floor(w.length / 4));
  const near = [];
  for (const { name } of db.prepare('SELECT DISTINCT name FROM symbols').all()) {
    const d = editDistance(w, fold(name), limit);
    if (d <= limit) near.push({ name, d });
  }
  return near.sort((a, b) => a.d - b.d || a.name.length - b.name.length).slice(0, count).map((x) => x.name);
}

// grep <words…>: loose search, ranked. Each word matches as a prefix of any word of a
// name (_loadUser is "load" + "user"), of its doc or of its signature; the words are
// OR-ed and bm25 puts the symbols matching most of them, in the name first, on top.
// Then plain substring matches on the name (mid-word: "ser" in _loadUser). Nothing
// found → the nearest names, for a misspelling. A name copied in several files is
// shown once, with how many more places hold it.
function grep(...words) {
  const db = openDbReadonly();
  const terms = words.join(' ').split(/\s+/).map((t) => t.replace(/["*()^:+\-]/g, '')).filter(Boolean);
  const shown = new Map(); // name|kind|scope → { row, copies }
  const seen = new Set();  // path:line — one definition found by both searches counts once
  const add = (r) => {
    const at = `${r.path}:${r.line}:${r.name}`;
    if (seen.has(at)) return;
    seen.add(at);
    const k = `${r.name}|${r.kind}|${r.scope}`;
    if (shown.has(k)) shown.get(k).copies++;
    else shown.set(k, { row: r, copies: 0 });
  };
  const match = ftsPrefixQuery(terms);
  if (match) {
    for (const r of db.prepare(
      `SELECT s.name, s.kind, s.path, s.line, s.scope, s.sig, s.doc FROM symbols_fts f JOIN symbols s ON s.rowid = f.rowid
       WHERE symbols_fts MATCH ? ORDER BY bm25(symbols_fts, 10.0, 1.0, 2.0), length(s.path) LIMIT 2000`
    ).all(match)) add(r);
  }
  for (const t of terms) {
    for (const r of db.prepare(
      'SELECT name, kind, path, line, scope, sig, doc FROM symbols WHERE name LIKE ? ORDER BY length(name), length(path) LIMIT 500'
    ).all(`%${t}%`)) add(r);
  }
  if (!shown.size) {
    const near = terms.flatMap((t) => nearNames(db, t));
    console.log(`No symbol matching "${terms.join(' ')}".` + (near.length ? `  Closest names: ${[...new Set(near)].join(', ')}` : ''));
  } else {
    const list = [...shown.values()];
    const { into } = mixinMaps(db);
    for (const { row: r, copies } of list.slice(0, 40)) {
      const more = copies ? `  (+${copies} more)` : '';
      console.log(`${r.name}${r.sig || ''}\t${r.path}:${r.line}\t(${r.kind || '?'})${scopeLabel(r.scope, into)}${more}`);
      if (r.doc) console.log(`    ${r.doc}`);
    }
    if (list.length > 40) console.log(`… ${list.length - 40} more — add a word to narrow it`);
  }
  db.close();
}

function fileSymbols(path) {
  const db = openDbReadonly();
  const rel = relative(ROOT, resolve(path));
  const key = existsSync(join(ROOT, path)) ? path : rel;
  const rows = db.prepare(
    'SELECT name, kind, line, scope, sig, doc FROM symbols WHERE path = ? ORDER BY line'
  ).all(key);
  const { into } = mixinMaps(db);
  if (!rows.length) console.log(`No symbols indexed for "${key}".`);
  else for (const r of rows) {
    const scope = scopeLabel(r.scope, into);
    console.log(`${r.line}\t${r.name}${r.sig || ''}\t(${r.kind || '?'})${scope}`);
    if (r.doc) console.log(`    \t${r.doc}`);
  }
  db.close();
}

// members <Class>: every member of a class — its own, then each class mixed into it
// (mixins), with where the mixin is wired. Without mixins, a class defined in several
// files lists each file's
function members(cls) {
  const db = openDbReadonly();
  const { from } = mixinMaps(db);
  const paths = mixinPaths(db, cls);
  const show = (scope, title) => {
    let rows = db.prepare(
      "SELECT name, kind, path, line, sig FROM symbols WHERE scope = ? AND kind != 'class' ORDER BY path, line"
    ).all(scope);
    if (paths) rows = rows.filter((r) => paths.get(scope)?.has(r.path));
    console.log(`— ${title} (${rows.length}) —`);
    for (const r of rows) console.log(`  ${r.path}:${r.line}\t${r.name}${r.sig || ''}\t(${r.kind || '?'})`);
    return rows.length;
  };
  let n = show(cls, `${cls}, its own`);
  for (const src of from.get(cls) || []) {
    const at = db.prepare('SELECT path, line FROM mixins WHERE target = ? AND source = ? LIMIT 1').get(cls, src);
    n += show(src, `from ${src} (mixed in at ${at.path}:${at.line})`);
  }
  if (!n) console.log(`No members indexed for "${cls}". Try:  where ${cls}`);
  db.close();
}

// refs: definitions from the index + plain textual references via ripgrep/grep.
function refs(name) {
  const db = openDbReadonly();
  const defs = db.prepare('SELECT path, line, kind FROM symbols WHERE name = ?').all(name);
  console.log('— definitions —');
  if (!defs.length) console.log('  (none indexed)');
  else for (const r of defs) console.log(`  ${r.path}:${r.line}\t(${r.kind || '?'})`);
  db.close();

  console.log('— references —');
  const rg = (() => { try { execSync('command -v rg', { stdio: 'ignore' }); return true; } catch { return false; } })();
  try {
    const cmd = rg
      ? ['rg', '--no-heading', '-n', '-w', name, ROOT]
      : ['grep', '-rnw', '--exclude-dir=.git', '--exclude-dir=node_modules', name, ROOT];
    const out = execFileSync(cmd[0], cmd.slice(1), { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 });
    const lines = out.split('\n').filter(Boolean).slice(0, 200);
    for (const l of lines) console.log('  ' + l.replace(ROOT + '/', ''));
    if (out.split('\n').filter(Boolean).length > 200) console.log('  … (truncated at 200)');
  } catch {
    console.log('  (no textual references found)');
  }
}

// ─── Relational-thread queries ───────────────────────────────────

// callers <name> — who uses symbol <name>: every 'uses' edge whose dst is <name>,
// grouped by the enclosing source symbol, plus who imports the file defining it.
function callers(name) {
  const db = openDbReadonly();
  const uses = db.prepare(
    `SELECT src_name, src_path, src_line FROM refs
     WHERE kind='uses' AND dst_name = ? ORDER BY src_path, src_line`
  ).all(name);
  console.log(`— callers / users of ${name} —`);
  if (!uses.length) console.log('  (none indexed)');
  else for (const r of uses) {
    console.log(`  ${r.src_path}:${r.src_line}\t${r.src_name ? r.src_name + '()' : '(file scope)'}`);
  }
  db.close();
}

// deps <file> — what a file pulls in: its import edges (resolved target when local,
// otherwise the bare external specifier) + the local files it calls into.
function deps(path) {
  const db = openDbReadonly();
  const rel = relative(ROOT, resolve(path));
  const key = existsSync(join(ROOT, path)) ? path : rel;
  const imports = db.prepare(
    `SELECT dst_name, dst_path, src_line FROM refs WHERE kind='import' AND src_path = ? ORDER BY src_line`
  ).all(key);
  const calls = db.prepare(
    `SELECT DISTINCT dst_path FROM refs WHERE kind='uses' AND src_path = ? AND dst_path != ? ORDER BY dst_path`
  ).all(key, key);
  console.log(`— ${key} imports —`);
  if (!imports.length) console.log('  (none)');
  else for (const r of imports) {
    console.log(`  ${r.dst_name}${r.dst_path ? '  → ' + r.dst_path : '  (external)'}`);
  }
  if (calls.length) {
    console.log(`— calls into —`);
    for (const r of calls) console.log(`  ${r.dst_path}`);
  }
  db.close();
}

// Map a file path to its module bucket — the top-2 path segments, so
// `others/microbrain/plugins/x.ts` → `others/microbrain`. Single-segment paths
// stay as-is. This is the directory-level grain the architecture map aggregates on.
function moduleOf(p) {
  const parts = p.split('/');
  if (parts.length <= 1) return parts[0] || p;
  return parts.slice(0, 2).join('/');
}

// arch — the project architecture map, DERIVED from refs by aggregating every
// cross-module edge (import + uses) into module→module counts. No stored table.
function arch() {
  const db = openDbReadonly();
  const rows = db.prepare(
    `SELECT src_path, dst_path FROM refs WHERE dst_path IS NOT NULL AND dst_path != src_path`
  ).all();
  const edges = new Map(); // "from→to" -> weight
  for (const r of rows) {
    const from = moduleOf(r.src_path), to = moduleOf(r.dst_path);
    if (from === to) continue; // intra-module wiring isn't an architecture edge
    const k = `${from}\0${to}`;
    edges.set(k, (edges.get(k) || 0) + 1);
  }
  db.close();
  const sorted = [...edges.entries()].sort((a, b) => b[1] - a[1]);
  console.log('— module dependency map (from → to, weight = cross-module edges) —');
  if (!sorted.length) console.log('  (no cross-module edges indexed)');
  else for (const [k, w] of sorted) {
    const [from, to] = k.split('\0');
    console.log(`  ${from}  →  ${to}\t(${w})`);
  }
}

// flow <module> — up/downstream of one module: who depends on it (upstream) and
// what it depends on (downstream), aggregated from the same cross-module edges.
function flow(mod) {
  const db = openDbReadonly();
  const rows = db.prepare(
    `SELECT src_path, dst_path FROM refs WHERE dst_path IS NOT NULL AND dst_path != src_path`
  ).all();
  // Match the requested module exactly, or by prefix so `flow TheSecretary`
  // also covers `TheSecretary/src` (the 2-segment bucket arch reports on).
  const matches = (m) => m === mod || m.startsWith(mod + '/') || mod.startsWith(m + '/');
  const up = new Map(), down = new Map();
  for (const r of rows) {
    const from = moduleOf(r.src_path), to = moduleOf(r.dst_path);
    if (from === to) continue;
    if (matches(to) && !matches(from)) up.set(from, (up.get(from) || 0) + 1);   // from depends on mod
    if (matches(from) && !matches(to)) down.set(to, (down.get(to) || 0) + 1);   // mod depends on to
  }
  db.close();
  const dump = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])
    .forEach(([k, w]) => console.log(`  ${k}\t(${w})`));
  console.log(`— upstream (depends on ${mod}) —`);
  if (!up.size) console.log('  (none)'); else dump(up);
  console.log(`— downstream (${mod} depends on) —`);
  if (!down.size) console.log('  (none)'); else dump(down);
}

// ─── lint: deep modules, narrow interfaces ───────────────────────
// Five structural smells, after deslop-please and "A Philosophy of Software Design",
// read from the same index (reindexed first, so it judges the code on disk):
//   module-cycle    files that import each other in a ring
//   tangle          two classes of one file that each use the other
//   field-leak      a class's fields written or reached into from other files
//   shallow-module  one client file calls most of another file's functions
//   hidden-modules  a big file whose functions form groups that never call each other
// Text and name based like the rest of the graph: a field counts only when its name
// belongs to one class in the whole index — so what it reports is real, and some leaks
// go unseen. Fields a class hands out on purpose (a record its engines read in hot loops)
// are its contract, named in a comment in or just above the class:
//   // @contract-fields x y width      (or `*` for every field)
const LINT_RULES = ['module-cycle', 'tangle', 'field-leak', 'shallow-module', 'hidden-modules'];
const TYPE_KINDS = new Set(['class', 'struct', 'interface', 'trait']);
const FIELD_KINDS = new Set(['field', 'property', 'variable']);
// What makes an outside access to a field a leak: writing it (x.f = …, x.f += …, x.f++,
// ++x.f) or reaching into it (x.f.push(…), x.f.length, x.f[i]). A plain read is not one.
const FIELD_WRITE = /^\s*(?:(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=(?!=)|\+\+|--)/;
const FIELD_REACH = /^\s*(?:\??\.(?!\.)|\[|->)/;
const FIELD_PREFIX_STEP = /(?:\+\+|--)\s*$/;
const CONTRACT_TAG = /@contract-fields\b([^\n]*)/;
const HIDDEN_MIN_FUNCTIONS = 40; // a file with fewer functions is not searched for hidden modules
const HIDDEN_MIN_GROUP = 4;      // functions a group needs to count as a module
const HIDDEN_MAX_SHARED = 0.1;   // share of a file's functions that may be set aside as shared helpers
const SHALLOW_MIN_USED = 6;// a client calling fewer functions of a file is not judged
const SHALLOW_SHARE = 0.5;   // …and is flagged when it calls at least this share of them
const LINT_DETAIL_MAX = 8;   // detail lines shown per finding (lint --all: every one)
const LINT_LIST_MAX = 4;     // sites or names shown inside one detail line (lint --all: every one)
// Tests exercise a module's whole interface on purpose, so they are not clients:
// lint leaves test files out (foo.test.ts, foo_spec.rb, test_foo.py, __tests__/, tests/…).
const TEST_FILE = /(^|\/)(__tests__|__mocks__|tests?|spec|e2e)\/|[._-](test|spec)\.[^/]+$|(^|\/)test_[^/]+$|_test\.[^/]+$/i;
const isTestFile = (p) => TEST_FILE.test(p);

// (the strongly connected components with more than one node: every ring in a graph
// given as node → Set(node). Tarjan, iterative so a deep chain can't blow the stack)
function rings(adj) {
  let next = 0;
  const order = new Map(), low = new Map(), onStack = new Set(), stack = [], out = [];
  const visit = (v) => { order.set(v, next); low.set(v, next++); stack.push(v); onStack.add(v); };
  for (const start of adj.keys()) {
    if (order.has(start)) continue;
    visit(start);
    const work = [[start, (adj.get(start) || new Set()).values()]];
    while (work.length) {
      const [v, it] = work[work.length - 1];
      const step = it.next();
      if (!step.done) {
        const w = step.value;
        if (!order.has(w)) { visit(w); work.push([w, (adj.get(w) || new Set()).values()]); }
        else if (onStack.has(w)) low.set(v, Math.min(low.get(v), order.get(w)));
        continue;
      }
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
      if (low.get(v) !== order.get(v)) continue;
      const ring = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); ring.push(w); } while (w !== v);
      if (ring.length > 1) out.push(ring);
    }
  }
  return out;
}

// lint(args): rules, paths and flags — --new: only findings that are new or worse than
// the last run of those rules (silent when there are none); --all: no list cut short;
// --json: the findings as JSON, whole. reindex: false when the caller has just indexed.
// What a run found is kept in meta.lint_seen as { key: size }; a size is how bad the
// finding is (fields leaked, functions called…), the largest one seen so far.
const LINT_SEEN_KEY = 'lint_seen';
const LINT_FLAGS = ['--new', '--all', '--json'];
function lint(args, { reindex = true } = {}) {
  const onlyNew = args.includes('--new'), asJson = args.includes('--json'), all = asJson || args.includes('--all');
  const named = args.filter((a) => !LINT_FLAGS.includes(a));
  const rules = named.filter((a) => LINT_RULES.includes(a));
  const prefixes = named.filter((a) => !LINT_RULES.includes(a)).map((p) => relative(ROOT, resolve(p)));
  const unknown = named.filter((a) => !LINT_RULES.includes(a) && !existsSync(resolve(a)));
  if (unknown.length) { console.error(`Not a rule or a path: ${unknown.join(', ')}  (rules: ${LINT_RULES.join(', ')})`); process.exit(1); }
  // (items joined, cut to LINT_LIST_MAX unless --all)
  const listed = (items) => all || items.length <= LINT_LIST_MAX ? items.join(', ')
    : `${items.slice(0, LINT_LIST_MAX).join(', ')}, +${items.length - LINT_LIST_MAX} more`;
  const ruleOn = (r) => !rules.length || rules.includes(r);
  const inScope = (p) => !prefixes.length || prefixes.some((x) => x === '' || p === x || p.startsWith(x + '/'));

  if (reindex) doIndex();
  const db = openDbReadonly();
  const seenRow = db.prepare('SELECT value FROM meta WHERE key = ?').get(LINT_SEEN_KEY);
  // (an older index kept a plain list of keys and no sizes: that run is a baseline, not news)
  const seenValue = seenRow ? JSON.parse(seenRow.value) : null;
  const seen = Array.isArray(seenValue) ? null : seenValue;
  const baseline = Array.isArray(seenValue);
  const symbols = db.prepare('SELECT name, kind, path, line, scope FROM symbols').all().filter((s) => !isTestFile(s.path));
  const edges = db.prepare('SELECT kind, src_name, src_path, src_line, dst_name, dst_path FROM refs WHERE dst_path IS NOT NULL').all()
    .filter((e) => !isTestFile(e.src_path) && !isTestFile(e.dst_path));
  const codePaths = db.prepare('SELECT path FROM files').all().map((r) => r.path).filter((p) => isCodeFile(p) && !isTestFile(p));
  const targets = callableTargets(db);
  db.close();

  const symbolsIn = new Map();
  for (const s of symbols) {
    if (!symbolsIn.has(s.path)) symbolsIn.set(s.path, []);
    symbolsIn.get(s.path).push(s);
  }
  // (the function, method or class a line sits inside — a local or property tag is not one)
  const enclosingIn = new Map();
  const enclosing = (path, line) => {
    if (!enclosingIn.has(path)) enclosingIn.set(path, enclosingOf((symbolsIn.get(path) || []).filter((s) => CALLABLE.has(s.kind))));
    return enclosingIn.get(path)(line);
  };
  // (the class a definition belongs to, as "path#Class", or null outside any class)
  const typesIn = (path) => new Set((symbolsIn.get(path) || []).filter((s) => TYPE_KINDS.has(s.kind)).map((s) => s.name));
  const typeNames = new Map(codePaths.map((p) => [p, typesIn(p)]));
  const classOf = (sym) => {
    if (!sym) return null;
    const types = typeNames.get(sym.path) || new Set();
    if (TYPE_KINDS.has(sym.kind)) return `${sym.path}#${sym.name}`;
    // (innermost type in the scope: this.x in a constructor is scoped Class.constructor)
    const owner = (sym.scope || '').split('.').reverse().find((n) => types.has(n));
    return owner ? `${sym.path}#${owner}` : null;
  };
  const symbolAt = new Map(symbols.map((s) => [`${s.path}:${s.line}:${s.name}`, s]));
  const lines = new Map();
  const linesOf = (path) => {
    if (!lines.has(path)) {
      try { lines.set(path, readFileSync(join(ROOT, path), 'utf-8').split('\n')); } catch { lines.set(path, []); }
    }
    return lines.get(path);
  };
  const callerLabel = (path, line) => {
    const at = enclosing(path, line);
    return `${path}:${line}${at ? ` ${at.name}()` : ''}`;
  };

  // A finding's key is its rule and what it is about (a ring's files, a class…), not its
  // counts; its size is how bad it is — so the same problem, shrunk or the same, is not
  // news, and grown, it is.
  const findings = [];
  const report = (f) => {
    if (!ruleOn(f.rule) || !(f.paths || [f.path]).some(inScope)) return;
    findings.push({ ...f, key: `${f.rule} ${f.subject}` });
  };

  // module-cycle: rings in the file graph of imports resolved to local files (exact;
  // name-matched calls would join unrelated subprojects that share a word like `local`)
  const fileAdj = new Map(), via = new Map();
  for (const e of edges) {
    if (e.kind !== 'import' || e.src_path === e.dst_path) continue;
    if (!fileAdj.has(e.src_path)) fileAdj.set(e.src_path, new Set());
    fileAdj.get(e.src_path).add(e.dst_path);
    const k = `${e.src_path} ${e.dst_path}`;
    if (!via.has(k)) via.set(k, e);
  }
  for (const ring of rings(fileAdj)) {
    const members = new Set(ring);
    const inside = [...via.values()].filter((e) => members.has(e.src_path) && members.has(e.dst_path));
    const files = [...ring].sort();
    report({
      rule: 'module-cycle', subject: files.join(' '), size: 1, paths: files, path: files[0], line: 1,
      title: `${ring.length} files depend on each other in a ring`,
      details: inside.map((e) => `${e.src_path}:${e.src_line} → ${e.dst_path}`),
    });
  }

  // tangle: two classes of one file, each using the other
  const classEdges = new Map();
  for (const e of edges) {
    if (e.kind !== 'uses') continue;
    const from = classOf(enclosing(e.src_path, e.src_line));
    const target = targets.get(e.dst_name);
    const to = target && classOf(symbolAt.get(`${target.path}:${target.line}:${e.dst_name}`));
    if (!from || !to || from === to || from.split('#')[0] !== to.split('#')[0]) continue;
    const k = `${from} ${to}`;
    if (!classEdges.has(k)) classEdges.set(k, e);
  }
  for (const [k, e] of classEdges) {
    const [a, b] = k.split(' ');
    if (a > b || !classEdges.has(`${b} ${a}`)) continue;
    const back = classEdges.get(`${b} ${a}`);
    const [path, nameA] = a.split('#'), nameB = b.split('#')[1];
    report({
      rule: 'tangle', subject: k, size: 1, path, line: e.src_line,
      title: `${nameA} and ${nameB} each use the other`,
      details: [
        `${callerLabel(e.src_path, e.src_line)} → ${e.dst_name}  (${nameA} → ${nameB})`,
        `${callerLabel(back.src_path, back.src_line)} → ${back.dst_name}  (${nameB} → ${nameA})`,
      ],
    });
  }

  // field-leak: fields declared in a class, or assigned as this.x / $this->x in its methods,
  // whose name no other class or object has — then every .x on something else, in any
  // other file, knows the class's insides. Writing the field or reaching into it is the
  // leak; the plain reads of a leaked field are listed with it, so the finding names every
  // file that knows it. Contract fields (@contract-fields) are none of this.
  if (ruleOn('field-leak')) {
    const fieldsOf = new Map();       // classKey → Map(field → line)
    const holders = new Map();        // field name → Set(classKey, or another scope)
    const hold = (name, holder) => { if (!holders.has(name)) holders.set(name, new Set()); holders.get(name).add(holder); };
    const addField = (cls, name, line) => {
      if (!fieldsOf.has(cls)) fieldsOf.set(cls, new Map());
      if (!fieldsOf.get(cls).has(name)) fieldsOf.get(cls).set(name, line);
      hold(name, cls);
    };
    for (const s of symbols) {
      if (!FIELD_KINDS.has(s.kind) || !s.scope) continue;
      const cls = classOf(s);
      // (a field is declared in the class body itself; a method's local variable is no
      // field, and an object literal's key only shares the name)
      if (cls && cls.endsWith(`#${s.scope.split('.').pop()}`)) addField(cls, s.name, s.line);
      else if (s.kind !== 'variable') hold(s.name, cls || `${s.path}#${s.scope}`);
    }
    const contract = new Map();       // classKey → Set(field, or '*' for all)
    for (const path of codePaths) {
      if (!typeNames.get(path)?.size) continue;
      const text = linesOf(path);
      text.forEach((line, i) => {
        const tag = line.match(CONTRACT_TAG);
        if (!tag) return;
        // (in the comment just above a class, or anywhere inside one)
        let j = i + 1;
        while (j < text.length && /^\s*(?:\/\/|#|\/?\*|$)/.test(text[j])) j++;
        const below = (symbolsIn.get(path) || []).find((s) => TYPE_KINDS.has(s.kind) && s.line === j + 1);
        const cls = below ? `${path}#${below.name}` : classOf(enclosing(path, i + 1));
        if (!cls) return;
        if (!contract.has(cls)) contract.set(cls, new Set());
        for (const f of tag[1].replace(/\*\/.*$/, '').match(/\*|[A-Za-z_$][\w$]*/g) || []) contract.get(cls).add(f);
      });
    }
    const isContract = (cls, field) => !!(contract.get(cls)?.has('*') || contract.get(cls)?.has(field));
    for (const path of codePaths) {
      if (!typeNames.get(path)?.size) continue;
      linesOf(path).forEach((text, i) => {
        for (const m of codeOnly(text).matchAll(/(?:\bthis\.|\$this->)([A-Za-z_$][\w$]*)\s*=(?!=)/g)) {
          const cls = classOf(enclosing(path, i + 1));
          if (cls) addField(cls, m[1], i + 1);
        }
      });
    }
    const ownerOf = new Map();        // field name → its one class
    for (const [name, h] of holders) {
      const cls = [...h][0];
      if (h.size === 1 && fieldsOf.get(cls)?.has(name) && !isContract(cls, name)) ownerOf.set(name, cls);
    }
    const leaks = new Map();          // classKey → Map(field → [site])
    const reads = new Map();          // "classKey field" → Map(file → plain reads)
    for (const path of codePaths) {
      linesOf(path).forEach((text, i) => {
        const code = codeOnly(text);
        for (const m of code.matchAll(/(\$?[A-Za-z_][\w$]*|\)|\])\s*(?:\?\.|\.|->)\s*([A-Za-z_$][\w$]*)(?![\w$]|\s*\()/g)) {
          const cls = ownerOf.get(m[2]);
          if (!cls) continue;
          const [classPath, className] = cls.split('#');
          if (classPath === path || ['this', 'self', '$this', className].includes(m[1])) continue;
          const after = code.slice(m.index + m[0].length), before = code.slice(0, m.index);
          if (FIELD_WRITE.test(after) || FIELD_REACH.test(after) || FIELD_PREFIX_STEP.test(before)) {
            if (!leaks.has(cls)) leaks.set(cls, new Map());
            const at = leaks.get(cls);
            if (!at.has(m[2])) at.set(m[2], []);
            const last = at.get(m[2]).at(-1);
            if (last?.path !== path || last.line !== i + 1) at.get(m[2]).push({ path, line: i + 1 });
          } else {
            const k = `${cls} ${m[2]}`;
            if (!reads.has(k)) reads.set(k, new Map());
            reads.get(k).set(path, (reads.get(k).get(path) || 0) + 1);
          }
        }
      });
    }
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    for (const [cls, byField] of leaks) {
      const [path, name] = cls.split('#');
      const sites = [...byField.values()].flat();
      const files = new Set(sites.map((s) => s.path)), readers = new Set();
      const details = [...byField].map(([field, at]) => {
        const readBy = [...(reads.get(`${cls} ${field}`) || [])].sort((a, b) => b[1] - a[1]);
        for (const [file] of readBy) readers.add(file);
        const readIn = readBy.length ? `  · read in ${listed(readBy.map(([file, n]) => `${file} ×${n}`))}` : '';
        return `${field} ◀ ${listed(at.map((s) => callerLabel(s.path, s.line)))}${readIn}`;
      });
      // (the class's other fields, listed first so a long list of leaks can't hide them:
      // read outside it, or kept inside)
      const rest = [...fieldsOf.get(cls).keys()].filter((f) => !byField.has(f) && !isContract(cls, f));
      const readTotal = (f) => [...reads.get(`${cls} ${f}`).values()].reduce((a, b) => a + b, 0);
      const readOutside = rest.filter((f) => reads.has(`${cls} ${f}`)).sort((a, b) => readTotal(b) - readTotal(a));
      const kept = rest.filter((f) => !reads.has(`${cls} ${f}`));
      if (kept.length) details.unshift(`kept inside (${kept.length}): ${listed(kept)}`);
      if (readOutside.length) details.unshift(`read outside (${readOutside.length}): ${listed(readOutside.map((f) => `${f} ×${readTotal(f)} in ${plural(reads.get(`${cls} ${f}`).size, 'file')}`))}`);
      const readOnly = [...readers].filter((f) => !files.has(f)).length;
      const line = Math.min(...[...byField.keys()].map((f) => fieldsOf.get(cls).get(f)));
      report({
        rule: 'field-leak', subject: cls, size: byField.size, path, line, details,
        title: `${name}: ${plural(byField.size, 'field')} written or reached into from outside — ` +
          `${plural(sites.length, 'place')} in ${plural(files.size, 'file')}${readOnly ? `, read in ${plural(readOnly, 'more file')}` : ''}`,
      });
    }
  }

  // shallow-module: one client file calls most of another file's functions and methods
  // (all of them count; only those whose name is unique in the index can be seen called)
  const offered = new Map();          // file → its functions an outside call can resolve to
  for (const [name, t] of targets) {
    if (TYPE_KINDS.has(t.kind)) continue;
    if (!offered.has(t.path)) offered.set(t.path, new Set());
    offered.get(t.path).add(name);
  }
  const called = new Map();           // "client target" → Set(function)
  for (const e of edges) {
    if (e.kind !== 'uses' || e.src_path === e.dst_path || !offered.get(e.dst_path)?.has(e.dst_name)) continue;
    const k = `${e.src_path} ${e.dst_path}`;
    if (!called.has(k)) called.set(k, new Set());
    called.get(k).add(e.dst_name);
  }
  for (const [k, used] of called) {
    const [client, target] = k.split(' ');
    const total = new Set((symbolsIn.get(target) || []).filter((s) => CALLABLE.has(s.kind) && !TYPE_KINDS.has(s.kind)).map((s) => s.name)).size;
    if (used.size < SHALLOW_MIN_USED || used.size / total < SHALLOW_SHARE) continue;
    report({
      rule: 'shallow-module', subject: k, size: used.size, path: target, line: 1,
      title: `${client} calls ${used.size} of its ${total} functions`, details: [[...used].sort().join(', ')],
    });
  }

  // hidden-modules: a big file whose functions fall into groups that never call each
  // other — modules living in one file. Shared helpers everyone calls (log, paths…) tie
  // every group together, so the most connected functions are set aside first, one at a
  // time, until the largest group holds at most a third of the file's linked functions.
  const inFile = new Map();            // file → Map(function → Set(function it calls or is called by))
  for (const e of edges) {
    if (e.kind !== 'uses' || e.src_path !== e.dst_path || !e.src_name || e.src_name === e.dst_name) continue;
    if (!inFile.has(e.src_path)) inFile.set(e.src_path, new Map());
    const adj = inFile.get(e.src_path);
    for (const [a, b] of [[e.src_name, e.dst_name], [e.dst_name, e.src_name]]) {
      if (!adj.has(a)) adj.set(a, new Set());
      adj.get(a).add(b);
    }
  }
  for (const [path, adj] of inFile) {
    const lineOf = new Map((symbolsIn.get(path) || []).filter((s) => CALLABLE.has(s.kind)).map((s) => [s.name, s.line]));
    if (lineOf.size < HIDDEN_MIN_FUNCTIONS) continue;
    for (const n of [...adj.keys()]) if (!lineOf.has(n)) adj.delete(n);
    const linked = [...adj.keys()];
    const groupsWithout = (shared) => {
      const seen = new Set(), out = [];
      for (const n of linked) {
        if (seen.has(n) || shared.has(n)) continue;
        const group = [], stack = [n];
        seen.add(n);
        while (stack.length) {
          const v = stack.pop();
          group.push(v);
          for (const w of adj.get(v)) if (adj.has(w) && !seen.has(w) && !shared.has(w)) { seen.add(w); stack.push(w); }
        }
        out.push(group);
      }
      return out.sort((a, b) => b.length - a.length);
    };
    const byDegree = [...linked].sort((a, b) => adj.get(b).size - adj.get(a).size);
    const shared = new Set();
    let groups = groupsWithout(shared);
    while (groups[0]?.length > linked.length / 3 && shared.size < linked.length * HIDDEN_MAX_SHARED) {
      shared.add(byDegree[shared.size]);
      groups = groupsWithout(shared);
    }
    groups = groups.filter((g) => g.length >= HIDDEN_MIN_GROUP);
    if (groups.length < 2) continue;
    const details = groups.map((g) => {
      const names = g.sort((a, b) => lineOf.get(a) - lineOf.get(b));
      const lines = names.map((n) => lineOf.get(n));
      return `${g.length} functions, lines ${Math.min(...lines)}–${Math.max(...lines)}: ${listed(names)}`;
    });
    if (shared.size) details.push(`shared helpers, left out: ${[...shared].join(', ')}`);
    report({
      rule: 'hidden-modules', subject: path, size: groups.length, path, line: 1, details,
      title: `${lineOf.size} functions fall into ${groups.length} groups that don't call each other — modules hidden in one file`,
    });
  }

  // ── print ── (a run over the whole project remembers what its rules found, at the
  // largest size seen; --new shows only what is new or grew past that)
  const isNews = (f) => !seen || !(f.key in seen) || f.size > seen[f.key];
  if (!prefixes.length) {
    const kept = Object.entries(seen || {}).filter(([k]) => !ruleOn(k.split(' ')[0]));
    const now = findings.map((f) => [f.key, Math.max(f.size, seen?.[f.key] ?? 0)]);
    const rw = new DatabaseSync(DB_PATH);
    rw.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)').run(LINT_SEEN_KEY, JSON.stringify(Object.fromEntries([...kept, ...now])));
    rw.close();
  }
  const shown = !onlyNew ? findings : baseline ? [] : findings.filter(isNews);
  shown.sort((a, b) => LINT_RULES.indexOf(a.rule) - LINT_RULES.indexOf(b.rule) || a.path.localeCompare(b.path));
  if (asJson) {
    console.log(JSON.stringify(shown.map(({ rule, path, line, title, details }) => ({ rule, path, line, title, details })), null, 2));
    if (shown.length) process.exitCode = 1;
    return;
  }
  if (onlyNew && !shown.length) return;
  for (const f of shown) {
    console.log(`${f.rule}  ${f.path}:${f.line}  ${f.title}`);
    for (const d of all ? f.details : f.details.slice(0, LINT_DETAIL_MAX)) console.log(`    ${d}`);
    if (!all && f.details.length > LINT_DETAIL_MAX) console.log(`    … ${f.details.length - LINT_DETAIL_MAX} more (lint --all shows every one)`);
  }
  const counts = LINT_RULES.filter(ruleOn).map((r) => `${r} ${shown.filter((f) => f.rule === r).length}`).join(', ');
  const what = onlyNew && seen ? 'new problem' : 'problem';
  console.log(`[CodeIndex] lint: ${shown.length ? `${shown.length} ${what}${shown.length > 1 ? 's' : ''}` : 'no problems'} (${counts})`);
  if (shown.length) process.exitCode = 1;
}

function stats() {
  const db = openDbReadonly();
  const files = db.prepare('SELECT COUNT(*) c FROM files').get().c;
  const syms = db.prepare('SELECT COUNT(*) c FROM symbols').get().c;
  const refsCount = db.prepare('SELECT COUNT(*) c FROM refs').get().c;
  const langs = db.prepare(
    'SELECT lang, COUNT(*) c FROM symbols WHERE lang IS NOT NULL GROUP BY lang ORDER BY c DESC'
  ).all();
  const kinds = db.prepare(
    'SELECT kind, COUNT(*) c FROM symbols WHERE kind IS NOT NULL GROUP BY kind ORDER BY c DESC LIMIT 10'
  ).all();
  const last = db.prepare("SELECT value FROM meta WHERE key='last_indexed'").get();
  db.close();

  console.log(`Project:      ${ROOT}`);
  console.log(`Index DB:     ${DB_PATH}`);
  console.log(`Files:        ${files}`);
  console.log(`Symbols:      ${syms}`);
  console.log(`Refs (edges): ${refsCount}`);
  if (last) {
    const ageMin = Math.floor((Date.now() / 1000 - Number(last.value)) / 60);
    console.log(`Last indexed: ${ageMin} min ago`);
  }
  if (langs.length) console.log('Languages:    ' + langs.map((l) => `${l.lang}(${l.c})`).join(' '));
  if (kinds.length) console.log('Kinds:        ' + kinds.map((k) => `${k.kind}(${k.c})`).join(' '));
}

// ─── CLI ─────────────────────────────────────────────────────────
function help() {
  console.log(`CodeIndex — fast symbol index for this project (SQLite + universal-ctags)

Usage: node codeindex.mjs <command> [arg]

  index              Incremental reindex (only changed files)
  index --full       Full rebuild from scratch
  index -v           Verbose: print each added/changed/removed file
  where <name>       Definitions of a symbol  ->  file:line (kind)
  where <Class.name> A class's member, its own or from a class mixed into it
  refs <name>        Definitions + every textual reference
  file <path>        All symbols defined in one file
  members <Class>    Every member of a class, its own and those mixed into it
  grep <words…>      Loose search, ranked (name words, doc, signature; typos → closest names)
  stats              Index summary and freshness

 Relational thread (how the project wires together):
  callers <name>     Who calls / uses a symbol (symbol→symbol edges)
  deps <file>        What a file imports + the local files it calls into
  arch               Module dependency map (from → to, by edge weight)
  flow <module>      Up/downstream of a module (who needs it / what it needs)

 Structure (deep modules, narrow interfaces):
  lint [rule…] [path…]  module-cycle, tangle, field-leak, shallow-module, hidden-modules; exit 1 on problems
  lint --new         Only problems new or worse since the last lint of those rules (silent if none)
  lint --all         Every detail line, nothing cut short;  lint --json: the findings as JSON
  index --lint       Reindex, then lint the whole project (the session-start hook)
  --help

Index lives at: <project-root>/.claude/codeindex.db`);
}

const [cmd, ...rest] = process.argv.slice(2);

switch (cmd) {
  case 'index': {
    const verbose = rest.includes('-v') || rest.includes('--verbose');
    const r = doIndex({ full: rest.includes('--full'), verbose });
    console.log(`[CodeIndex] indexed: +${r.added} new, ~${r.changed} changed, -${r.removed} removed, ${r.skipped} unchanged (of ${r.total} files)`);
    if (rest.includes('--lint')) lint([], { reindex: false });
    break;
  }
  case 'where':   if (!rest[0]) { help(); process.exit(1); } where(rest[0]); break;
  case 'refs':    if (!rest[0]) { help(); process.exit(1); } refs(rest[0]); break;
  case 'file':    if (!rest[0]) { help(); process.exit(1); } fileSymbols(rest[0]); break;
  case 'members': if (!rest[0]) { help(); process.exit(1); } members(rest[0]); break;
  case 'grep':    if (!rest[0]) { help(); process.exit(1); } grep(...rest); break;
  case 'callers': if (!rest[0]) { help(); process.exit(1); } callers(rest[0]); break;
  case 'deps':    if (!rest[0]) { help(); process.exit(1); } deps(rest[0]); break;
  case 'arch':    arch(); break;
  case 'flow':    if (!rest[0]) { help(); process.exit(1); } flow(rest[0]); break;
  case 'lint':    lint(rest); break;
  case 'stats':   stats(); break;
  case '--help':
  case '-h':
  case undefined: help(); break;
  default:
    console.error(`Unknown command: ${cmd}`);
    help();
    process.exit(1);
}
