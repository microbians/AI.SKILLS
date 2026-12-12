#!/usr/bin/env node
// edit-check — PostToolUse hook: checks the file Claude just wrote.
//
// Silent when the file passes: the model is not woken to read "OK". When it fails, the
// error goes to stderr with exit code 2, which Claude Code hands back to the model as
// feedback on that edit.
//
// 1. Syntax of the file, by extension, with the stack's own parser (no dependencies).
// 2. The project's own check, when present: `.claude/edit-check.sh <file>` in the
//    nearest folder above the file that has one (typecheck, lint, tests). Non-zero = fail.

import { execFileSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { basename, dirname, extname, join } from 'path';
import { homedir } from 'os';

const TIMEOUT_MS = 50_000;

let input;
try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { process.exit(0); }
const file = input?.tool_input?.file_path;
if (!file || !existsSync(file)) process.exit(0);

const has = (cmd) => { try { execFileSync('/usr/bin/which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };

// Extension → [command, args]. JSON is checked in-process. tsconfig/jsconfig are JSONC.
const SYNTAX = {
  '.js': ['node', ['--check', file]],
  '.mjs': ['node', ['--check', file]],
  '.cjs': ['node', ['--check', file]],
  '.sh': ['bash', ['-n', file]],
  '.bash': ['bash', ['-n', file]],
  '.zsh': ['zsh', ['-n', file]],
  '.py': ['python3', ['-I', '-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1])', file]],
  '.php': ['php', ['-l', file]],
  '.swift': ['swiftc', ['-parse', file]],
};

function run(cmd, args, cwd) {
  try {
    execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
    return null;
  } catch (err) {
    if (err.code === 'ETIMEDOUT' || err.signal) return `${cmd} did not finish in ${TIMEOUT_MS / 1000} s`;
    return `${err.stdout || ''}${err.stderr || ''}`.trim() || `${cmd} exited ${err.status}`;
  }
}

function syntaxError() {
  const ext = extname(file).toLowerCase();
  if (ext === '.json') {
    if (/^(ts|js)config.*\.json$/i.test(basename(file))) return null;
    try { JSON.parse(readFileSync(file, 'utf8')); return null; } catch (err) { return err.message; }
  }
  const entry = SYNTAX[ext];
  if (!entry || !has(entry[0])) return null;
  return run(entry[0], entry[1], dirname(file));
}

function projectCheck() {
  for (let dir = dirname(file); dir && dir !== '/' && dir !== homedir(); dir = dirname(dir)) {
    const script = join(dir, '.claude', 'edit-check.sh');
    if (existsSync(script)) return run('bash', [script, file], dir);
  }
  return null;
}

const error = syntaxError() ?? projectCheck();
if (error) {
  const lines = error.split('\n');
  process.stderr.write(`edit-check: ${file} fails its check:\n${lines.slice(0, 30).join('\n')}${lines.length > 30 ? `\n… ${lines.length - 30} more lines` : ''}\n`);
  process.exit(2);
}
