#!/usr/bin/env node
/**
 * secretary: runs `claude` with the same arguments (account flags included)
 * and reopens the session when its context is trimmed. Claude Code cannot
 * reload a running session's context, so past `context_clear_tokens` the
 * UserPromptSubmit hook trims the transcript, holds the prompt and signals
 * this launcher, which stops claude and starts it again with
 * `--resume <session> "<prompt>"`. `/secretary trim` reopens the same way,
 * after a picker in the terminal chooses where the conversation starts.
 */
import { spawn, execFileSync } from 'child_process';
import { readFileSync, unlinkSync, existsSync, mkdirSync, cpSync } from 'fs';
import { join, dirname, basename } from 'path';
import { homedir } from 'os';
import { fileURLToPath } from 'url';

const CLAUDE = process.env.SECRETARY_CLAUDE || 'claude';
const relaunchFile = join(homedir(), '.claude', 'the-secretary', 'relaunch', `${process.pid}.json`);

// Flags that pick or start a session: dropped on relaunch, which picks its own.
const SESSION_FLAGS = new Set(['-c', '--continue', '-r', '--resume', '--session-id', '--fork-session', '--from-pr']);

// Every option `claude --help` lists and what it takes: `--verbose` none,
// `--model <model>` one, `--resume [value]` optional, `--allowedTools <tools...>` many.
function knownFlags() {
  const flags = new Map();
  let help = '';
  try { help = execFileSync(CLAUDE, ['--help'], { encoding: 'utf-8' }); } catch { return flags; }
  // `  -r, --resume [value]`, `  --allowedTools, --allowed-tools <tools...>`, `  --verbose`
  for (const m of help.matchAll(/^\s+((?:-{1,2}[\w-]+, )*-{1,2}[\w-]+)(?: (<[^>]+>|\[[^\]]+\]))?/gm)) {
    const kind = !m[2] ? 'none' : m[2].includes('...') ? 'many' : m[2].startsWith('[') ? 'optional' : 'one';
    for (const name of m[1].split(', ')) flags.set(name, kind);
  }
  return flags;
}

// The launch arguments minus the session choice and the initial prompt.
// `ownFlagsOnly` also drops options claude does not know: a wrapper's own
// account flags (`claude -work`), which would override an account switch.
function persistentArgs(args, ownFlagsOnly = false) {
  const flags = knownFlags();
  const kept = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('-')) continue; // initial prompt
    const name = arg.split('=')[0];
    const values = [];
    const kind = arg.includes('=') ? null : flags.get(name);
    if (kind === 'one') values.push(args[++i]);
    else if (kind === 'optional' && args[i + 1] && !args[i + 1].startsWith('-')) values.push(args[++i]);
    else if (kind === 'many') while (args[i + 1] && !args[i + 1].startsWith('-')) values.push(args[++i]);
    if (SESSION_FLAGS.has(name) || (ownFlagsOnly && flags.size && !flags.has(name))) continue;
    kept.push(arg, ...values);
  }
  return kept;
}

// Claude Code keeps sessions per account, under `<config>/projects/<cwd slug>/`
// (`~/.claude` for the default account). Copy this session's transcript and its
// folder (subagents, tool results) there so `--resume` finds it.
function moveSession({ session_id, transcript_path }, configDir) {
  const target = join(configDir === 'default' ? join(homedir(), '.claude') : configDir, 'projects', basename(dirname(transcript_path)));
  mkdirSync(target, { recursive: true });
  cpSync(transcript_path, join(target, basename(transcript_path)));
  const folder = join(dirname(transcript_path), session_id);
  if (existsSync(folder)) cpSync(folder, join(target, session_id), { recursive: true });
}

// Run claude under another account from now on: its config folder, and its
// name for the status line; a wrapper's account flags no longer apply.
function useAccount({ config_dir, name }) {
  if (config_dir === 'default') delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = config_dir;
  env.CLAUDE_PROFILE = name;
  claudeArgs = persistentArgs(claudeArgs, true);
}

// `-limit 30` or `-limit 30k`: this session's context limit in thousands of
// tokens (config's context_clear_tokens), for testing the trim without filling
// a large context. Not passed to claude.
let claudeArgs = process.argv.slice(2);
const env = { ...process.env, SECRETARY_LAUNCHER_PID: String(process.pid) };
const at = claudeArgs.indexOf('-limit');
if (at >= 0) {
  const [, value] = claudeArgs.splice(at, 2);
  env.SECRETARY_LIMIT = String(Math.round(parseFloat(value) * 1000));
}

let child = null;
let relaunch = null;

// summarize.mjs sits next to this file (the `secretary` command is a symlink to it).
const SUMMARIZE = join(dirname(fileURLToPath(import.meta.url)), 'summarize.mjs');
const summarize = (args, session) => execFileSync(process.execPath, [SUMMARIZE, ...args], { input: JSON.stringify(session), encoding: 'utf-8', env });

/**
 * `/secretary trim`: lists the session's prompts, oldest first, in the
 * terminal claude just left; the one chosen becomes the first the
 * conversation keeps, everything before it is cut. Resolves to its uuid,
 * or null when cancelled (Esc, q, Ctrl+C) or when the first is chosen.
 */
function pickTrimPoint(points) {
  if (!points.length || !process.stdin.isTTY) return Promise.resolve(null);
  const out = process.stdout;
  const k = (n) => `${Math.round(n / 1000)}K`;
  let sel = 0;
  const draw = () => {
    const rows = Math.max(3, out.rows - 4);
    const top = Math.min(Math.max(0, sel - Math.floor(rows / 2)), Math.max(0, points.length - rows));
    const width = out.columns || 80;
    const lines = points.slice(top, top + rows).map((p, j) => {
      const i = top + j;
      const tag = `${String(i + 1).padStart(String(points.length).length)}. `;
      const size = ` ${k(p.tail)}`;
      const room = Math.max(10, width - 2 - tag.length - size.length);
      const text = p.text.replace(/\s+/g, ' ').trim();
      const line = (text.length > room ? text.slice(0, room - 1) + '…' : text).padEnd(room);
      return i === sel ? `\x1b[1m❯ ${tag}${line}\x1b[0m${size}` : `\x1b[2m  ${tag}\x1b[0m${line}\x1b[2m${size}\x1b[0m`;
    });
    const head = sel === 0 ? 'se conserva todo' : `se quitan ${sel} prompt${sel === 1 ? '' : 's'} del inicio`;
    out.write(`\x1b[2J\x1b[H\x1b[1mRecortar la conversación\x1b[0m — elige el primer prompt que se conserva (${head})\n` +
      `\x1b[2m↑↓ mover · Enter recortar · Esc cancelar · la cifra es el contexto que queda\x1b[0m\n\n${lines.join('\n')}`);
  };
  return new Promise((resolve) => {
    const done = (uuid) => {
      process.stdin.off('data', onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      out.write('\x1b[?25h\x1b[?1049l');
      resolve(uuid);
    };
    const onKey = (key) => {
      const page = Math.max(1, out.rows - 5);
      const moves = { '\x1b[A': -1, k: -1, '\x1b[B': 1, j: 1, '\x1b[5~': -page, '\x1b[6~': page, '\x1b[H': -Infinity, '\x1b[F': Infinity };
      if (key in moves) sel = Math.min(points.length - 1, Math.max(0, sel + moves[key]));
      else if (key === '\r') return done(sel ? points[sel].uuid : null);
      else if (['\x1b', '\x03', 'q'].includes(key)) return done(null);
      draw();
    };
    out.write('\x1b[?1049h\x1b[?25l');
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', onKey);
    process.stdin.resume();
    draw();
  });
}

async function trimByHand(session) {
  try {
    const uuid = await pickTrimPoint(JSON.parse(summarize(['trim-points'], session)));
    if (uuid) summarize(['trim-at', uuid], session);
  } catch (err) {
    process.stderr.write(`secretary: trim failed: ${err.message}\n`);
  }
}

function run(args) {
  child = spawn(CLAUDE, args, { stdio: 'inherit', env });
  child.on('exit', async (code, signal) => {
    if (relaunch) {
      const { session_id, prompt, account, pick } = relaunch;
      if (account) {
        try { moveSession(relaunch, account.config_dir); useAccount(account); }
        catch (err) { process.stderr.write(`secretary: account switch failed: ${err.message}\n`); }
      }
      if (pick) await trimByHand(relaunch);
      relaunch = null;
      run([...persistentArgs(claudeArgs), '--resume', session_id, ...(prompt ? ['--', prompt] : [])]);
      return;
    }
    process.exit(signal ? 1 : code ?? 0);
  });
}

// The hook wrote the session and prompt to reopen: stop claude, `exit` relaunches.
process.on('SIGUSR2', () => {
  try {
    relaunch = JSON.parse(readFileSync(relaunchFile, 'utf-8'));
    unlinkSync(relaunchFile);
  } catch { return; }
  child?.kill('SIGTERM');
});
// Ctrl+C belongs to claude (same process group); hangups and kills go through.
process.on('SIGINT', () => {});
for (const sig of ['SIGTERM', 'SIGHUP']) process.on(sig, () => child?.kill(sig));
process.on('exit', () => { if (existsSync(relaunchFile)) try { unlinkSync(relaunchFile); } catch {} });

run(claudeArgs);
