#!/usr/bin/env node
// ship-scrub — refuses a commit whose staged changes carry personal or secret data.
//
// Reads the index (`git diff --cached`), so it judges exactly what the commit will hold:
// the names of staged files and every ADDED line, and runs gitleaks over the same
// staged changes for keys and tokens. Prints `path:line  reason  excerpt`
// per finding and exits 1; prints nothing and exits 0 when the index is clean.
//
// Private words of a project (other project names, private domains, client names) go in
// `.claude/ship-private.txt` at the repo root, one per line; `#` starts a comment.

import { execFileSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const root = git('rev-parse', '--show-toplevel').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Files that never belong in a commit, by name.
const FILE_RULES = [
  [/\.(db|sqlite3?|db-wal|db-journal)$/i, 'database file'],
  [/\.bak(-[^/]*)?$|\.bak-/i, 'backup file'],
  [/(^|\/)\.env(\.[^/]*)?$/, 'environment file'],
  [/(^|\/)the-secretary\//, 'memory data'],
  [/\.(pem|p12|key)$/i, 'key file'],
];

// Added lines that never belong in a commit. Secrets (keys, tokens) are gitleaks' job, below.
const LINE_RULES = [
  [new RegExp(escape(homedir()) + '(?=/|\\b)'), 'absolute home path'],
];
let email = '';
try { email = git('config', 'user.email').trim(); } catch { /* no identity configured */ }
if (email.includes('@')) LINE_RULES.push([new RegExp(escape(email), 'i'), 'your email']);

const privateFile = join(root, '.claude', 'ship-private.txt');
if (existsSync(privateFile)) {
  for (const raw of readFileSync(privateFile, 'utf8').split('\n')) {
    const word = raw.replace(/#.*/, '').trim();
    if (word) LINE_RULES.push([new RegExp(escape(word), 'i'), `private word "${word}"`]);
  }
}

const findings = [];

for (const path of git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean)) {
  for (const [re, reason] of FILE_RULES) if (re.test(path)) findings.push(`${path}  ${reason}`);
}

let file = '';
let line = 0;
for (const row of git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR').split('\n')) {
  if (row.startsWith('+++ ')) { file = row.slice(4).replace(/^b\//, ''); continue; }
  const hunk = row.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
  if (hunk) { line = parseInt(hunk[1], 10); continue; }
  if (row.startsWith('+')) {
    const text = row.slice(1);
    for (const [re, reason] of LINE_RULES) {
      const m = text.match(re);
      if (m) findings.push(`${file}:${line}  ${reason}  ${text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).trim()}`);
    }
    line++;
  }
}

// Secrets: gitleaks over the staged changes, with its maintained rule set. A false positive is
// silenced the gitleaks way: `gitleaks:allow` on the line or a `.gitleaksignore` fingerprint.
// Fails closed: no gitleaks, or a gitleaks error, refuses the commit.
try {
  execFileSync('gitleaks', ['git', '--pre-commit', '--staged', '--no-banner', '--redact', '--log-level', 'error',
    '--report-format', 'json', '--report-path', '-', root], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  if (e.code === 'ENOENT') findings.push('gitleaks is not installed (brew install gitleaks)');
  else if (e.status === 1 && e.stdout) {
    for (const leak of JSON.parse(e.stdout)) findings.push(`${leak.File}:${leak.StartLine}  secret (${leak.RuleID})`);
  } else findings.push(`gitleaks failed: ${(e.stderr || e.message).trim()}`);
}

if (findings.length) {
  process.stdout.write(findings.join('\n') + '\n');
  process.exit(1);
}
