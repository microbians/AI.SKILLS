#!/usr/bin/env node
// ship-scrub — refuses a commit whose staged changes carry personal or secret data.
//
// Reads the index (`git diff --cached`), so it judges exactly what the commit will hold:
// the names of staged files and every ADDED line. Prints `path:line  reason  excerpt`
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

// Added lines that never belong in a commit.
const LINE_RULES = [
  [new RegExp(escape(homedir()) + '(?=/|\\b)'), 'absolute home path'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS key'],
  [/\b(?:sk|rk)-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/, 'API key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'Slack token'],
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

if (findings.length) {
  process.stdout.write(findings.join('\n') + '\n');
  process.exit(1);
}
