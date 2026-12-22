#!/usr/bin/env node
/**
 * The Secretary — MCP server (stdio): everything Secretary does, as tools Claude can call.
 *
 * Each tool is one `summarize.mjs` command, run in the session's project folder: the CLI,
 * the hooks and the tools share one implementation. JSON-RPC, one message per line.
 */

import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUMMARIZE = join(HERE, 'summarize.mjs');
const { version } = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf-8'));

const str = (description, extra) => ({ type: 'string', description, ...extra });
const bool = (description) => ({ type: 'boolean', description });
const strings = (description) => ({ type: 'array', items: { type: 'string' }, minItems: 1, description });
const opt = (flag, value) => (value === undefined ? [] : value === true ? [flag] : value === false ? [] : [flag, String(value)]);

// name → { description, input: properties, required, readOnly, readsTranscript, args(input) → CLI arguments, stdin(input) }
const TOOLS = {
  todo_list: {
    description: 'Show the to-do lists of this project: for each one, what is left and what is done, with task ids. Lists with nothing left are hidden unless `all`.',
    input: { list: str('Only this list'), all: bool('Finished lists too') }, readOnly: true,
    args: (i) => ['todo', 'show', ...opt('--all', i.all), ...opt('--list', i.list)],
  },
  todo_add: {
    description: 'Add tasks to a named to-do list (created if missing). Lists persist across sessions. Use one list per goal; write each task so it is understood without this conversation.',
    input: { list: str('List name, e.g. "Release 2.0". Default: "Tareas"'), tasks: strings('One entry per task') }, required: ['tasks'],
    args: (i) => ['todo', 'add', ...opt('--list', i.list), '--', ...i.tasks],
  },
  todo_from_notes: {
    description: 'Turn saved notes into tasks of a to-do list. The notes are removed.',
    input: { list: str('List name. Default: "Tareas"'), note_ids: strings('Ids from note_list') }, required: ['note_ids'],
    args: (i) => ['todo', 'add', ...opt('--list', i.list), '--note', '--', ...i.note_ids],
  },
  todo_status: {
    description: 'Mark tasks as pending, doing or done. Mark `doing` when starting one and `done` only when it is finished and checked. Done tasks stay in their list.',
    input: { ids: strings('Task ids'), status: str('New status', { enum: ['pending', 'doing', 'done'] }) }, required: ['ids', 'status'],
    args: (i) => ['todo', i.status, '--', ...i.ids],
  },
  todo_edit: {
    description: 'Rewrite the text of a task.',
    input: { id: str('Task id'), text: str('New text') }, required: ['id', 'text'],
    args: (i) => ['todo', 'edit', '--', i.id, i.text],
  },
  todo_move: {
    description: 'Move tasks to another to-do list (created if missing).',
    input: { ids: strings('Task ids'), list: str('Target list') }, required: ['ids', 'list'],
    args: (i) => ['todo', 'move', '--list', i.list, '--', ...i.ids],
  },
  todo_remove: {
    description: 'Delete tasks by id, or a whole list by name. A finished task is marked done, not deleted.',
    input: { ids: strings('Task ids'), list: str('Delete this whole list instead') },
    args: (i) => ['todo', 'remove', ...opt('--list', i.list), '--', ...(i.ids || [])],
  },
  note_add: {
    description: 'Save a note (Markdown), shown at every session start. The user\'s own "anota…" / "recuerda que…" is already saved by a hook: do not save it again.',
    input: {
      text: str('First line = title, readable alone'), images: strings('Paths of images to keep with it (png, jpg, gif, webp)'),
      global: bool('Visible in every project'), remind: bool('A reminder, due on the date its first line names'),
    }, required: ['text'],
    args: (i) => ['note', ...opt('--global', i.global), ...opt('--remind', i.remind), ...(i.images || []).flatMap((f) => ['--image', f]), '-'],
    stdin: (i) => i.text,
  },
  note_list: {
    description: 'Saved notes and reminders, whole, with their ids.',
    input: { ids: strings('Only these') }, readOnly: true,
    args: (i) => ['notes', ...(i.ids || [])],
  },
  note_forget: {
    description: 'Delete saved notes or reminders by id. Only ones Claude wrote or the user says to drop.',
    input: { ids: strings('Ids from note_list') }, required: ['ids'],
    args: (i) => ['forget', ...i.ids],
  },
  search: {
    description: 'Search everything said and done in past sessions of this project: turns verbatim, tool calls, summaries. Date words narrow it ("microproxy ayer", "el lunes", "last week"). [said]/[turn]/[event] are literal evidence; [said~]/[turn~] only similar wording, never proof.',
    input: { query: str('Words to find, with optional date words') }, required: ['query'], readOnly: true,
    args: (i) => ['search', i.query],
  },
  recall: {
    description: 'The project memory: saved items and the latest session handoffs, or one part of the handoffs with `filter`.',
    input: { filter: str('Only this part', { enum: ['decisions', 'rules', 'pending', 'done'] }) }, readOnly: true,
    args: (i) => ['recall', ...(i.filter ? [i.filter] : [])],
  },
  summary: {
    description: 'What was done each day in this project, from the session handoffs. Default: the last 7 days.',
    input: { date: str('Date words: "ayer", "la semana pasada", "en octubre", "2026-10-28"') }, readOnly: true,
    args: (i) => ['summary', ...(i.date ? [i.date] : [])],
  },
  status: {
    description: 'Secretary at a glance: summarizing AI, databases, this session\'s context limit, reminders, to-do lists.',
    input: {}, readOnly: true,
    args: () => ['status'],
  },
  send_message: {
    description: 'Leave a message for another project: its next session opens with it. Write it self-contained. The answer names the sessions open there. Use only when the user asks to tell another project something.',
    input: { project: str('Folder name or path'), message: str('The message') }, required: ['project', 'message'],
    args: (i) => ['send', i.project, i.message],
  },
  notes_export: {
    description: 'Write the saved notes to a Markdown file.',
    input: { file: str('Path. Default: ./secretary-notes.md') },
    args: (i) => ['export', ...(i.file ? [i.file] : [])],
  },
  notes_import: {
    description: 'Add the notes of a Markdown file written by notes_export; ones already there are skipped.',
    input: { file: str('Path') }, required: ['file'],
    args: (i) => ['import', i.file],
  },
  ai_backend: {
    description: 'Show which AI writes the summaries, or change it when the user asks. No arguments: show.',
    input: { backend: str('New backend', { enum: ['local', 'apple', 'claude'] }), model: str('claude only, e.g. sonnet'), account: str('claude only: account name, email or folder') },
    args: (i) => ['backend', ...(i.backend ? [i.backend, ...(i.model ? [i.model] : []), ...opt('--account', i.account)] : [])],
  },
  session_limit: {
    description: 'Show this session\'s context limit, or change it when the user asks: off, on (the default) or thousands of tokens ("300"). No argument: show.',
    input: { limit: str('off | on | <thousands of tokens>') },
    args: (i) => ['limit', ...(i.limit ? [i.limit] : [])],
  },
  session_handoff: {
    description: 'Write this session\'s handoff now, in the background. It is also written by itself at the end of every turn.',
    input: {}, readsTranscript: true,
    args: () => ['force', '--stop-llm'],
  },
  session_reopen: {
    description: 'Reopen this session when the current turn ends: `clean` keeps the last half of the context limit, `trim` lets the user pick in the terminal where the conversation starts, `account` moves it to another Claude account. It stops the background shells and agents of the session. ONLY when the user asks for it.',
    input: { mode: str('How', { enum: ['clean', 'trim', 'account'] }), account: str('mode account: name, email or folder') }, required: ['mode'],
    args: (i) => ['reopen', i.mode, ...(i.account ? [i.account] : [])],
  },
  index_rebuild: {
    description: 'Re-read every transcript of this project still on disk into the search index. Slow; only when search misses something that was said.',
    input: {},
    args: () => ['index-turns', '--rebuild'],
  },
};

// The session this server belongs to: Claude Code registers each one as sessions/<pid>.json, and it is
// our parent process. Read on every call, /clear changes the session id under the same process.
function currentSession() {
  const bases = [...new Set([process.env.CLAUDE_CONFIG_DIR, join(homedir(), '.claude')].filter(Boolean))];
  let record = {};
  for (const base of bases) {
    try { record = JSON.parse(readFileSync(join(base, 'sessions', `${process.ppid}.json`), 'utf-8')); break; } catch { /* registered in the other folder */ }
  }
  const session_id = record.sessionId || process.env.CLAUDE_CODE_SESSION_ID;
  const cwd = [process.env.CLAUDE_PROJECT_DIR, record.cwd].find((d) => d && existsSync(d)) || process.cwd();
  let transcript_path;
  for (const projects of session_id ? bases.map((b) => join(b, 'projects')) : []) {
    if (transcript_path || !existsSync(projects)) continue;
    transcript_path = readdirSync(projects).map((slug) => join(projects, slug, `${session_id}.jsonl`)).find(existsSync);
  }
  return { session_id, cwd, transcript_path };
}

// The checks a JSON schema of this shape needs: a wrong call must fail here, not reach the CLI as odd arguments.
function inputError(tool, input) {
  const missing = (tool.required || []).filter((k) => input[k] === undefined);
  if (missing.length) return `Missing: ${missing.join(', ')}`;
  for (const [key, value] of Object.entries(input)) {
    const prop = tool.input[key];
    if (!prop) return `Unknown argument: ${key}`;
    const ok = prop.type === 'array' ? Array.isArray(value) && value.every((v) => typeof v === 'string') : typeof value === prop.type;
    if (!ok) return `${key} must be ${prop.type === 'array' ? 'a list of strings' : `a ${prop.type}`}`;
    if (prop.enum && !prop.enum.includes(value)) return `${key} must be one of: ${prop.enum.join(', ')}`;
  }
  return null;
}

function callTool(name, input = {}) {
  const tool = TOOLS[name];
  const problem = tool ? inputError(tool, input) : `Unknown tool: ${name}`;
  if (problem) return Promise.resolve({ content: [{ type: 'text', text: problem }], isError: true });
  const session = currentSession();
  if (tool.readsTranscript && !session.transcript_path) {
    return Promise.resolve({ content: [{ type: 'text', text: 'Not done: the transcript of this session was not found.' }], isError: true });
  }
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [SUMMARIZE, ...tool.args(input)], {
      cwd: session.cwd,
      env: { ...process.env, ...(session.session_id ? { CLAUDE_CODE_SESSION_ID: session.session_id } : {}) },
      maxBuffer: 32 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      const text = (err ? `${stdout}\n${stderr}` : stdout || stderr).trim();
      resolve({ content: [{ type: 'text', text: text || (err ? err.message : 'Done.') }], ...(err ? { isError: true } : {}) });
    });
    child.stdin.on('error', () => {}); // a command that never reads its input may exit first
    child.stdin.end(tool.stdin ? tool.stdin(input) : JSON.stringify(session));
  });
}

const METHODS = {
  initialize: (params) => ({
    protocolVersion: params?.protocolVersion || '2025-06-18',
    capabilities: { tools: {} },
    serverInfo: { name: 'secretary', version },
    instructions: 'The Secretary: this project\'s persistent memory. To-do lists (todo_*) keep what is done and what is left across sessions; notes (note_*), past conversations (search, recall, summary) and Secretary\'s own settings are here too.',
  }),
  ping: () => ({}),
  'tools/list': () => ({
    tools: Object.entries(TOOLS).map(([name, t]) => ({
      name, description: t.description,
      inputSchema: { type: 'object', properties: t.input, required: t.required || [], additionalProperties: false },
      annotations: { readOnlyHint: Boolean(t.readOnly) },
    })),
  }),
  'tools/call': (params) => callTool(params.name, params.arguments),
};

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

createInterface({ input: process.stdin }).on('line', async (line) => {
  let message;
  try { message = JSON.parse(line); } catch { send({ id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  const { id, method, params } = message;
  if (id === undefined) return; // a notification asks for no answer
  if (!METHODS[method]) { send({ id, error: { code: -32601, message: `Unknown method: ${method}` } }); return; }
  try { send({ id, result: await METHODS[method](params) }); }
  catch (err) { send({ id, error: { code: -32603, message: err.message } }); }
});
