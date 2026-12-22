/**
 * The Secretary — to-do lists.
 *
 * Named lists of tasks in the project's DB, apart from saved items: a note lives
 * until it is forgotten, a task moves pending → doing → done and stays in its list,
 * so a list always shows what is done next to what is left.
 *
 * summarize.mjs opens the DB and calls in here; nothing else reads the `todos` table.
 */

import { foldAccents } from './search.mjs';

const DEFAULT_LIST = 'Tareas';
const STATUSES = ['pending', 'doing', 'done'];
const BOX = { pending: '[ ]', doing: '[~]', done: '[x]' };

export const todosTableSql = (schema) => `
  CREATE TABLE IF NOT EXISTS ${schema}.todos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    session_id TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    done_at TEXT
  );`;

const sameName = (s) => foldAccents(s).toLowerCase().replace(/\s+/g, ' ').trim();

// Every list in creation order: { name, left: [tasks, doing first], done: [tasks, oldest first] }.
function readLists(db) {
  const lists = new Map();
  for (const task of db.prepare('SELECT id, list, text, status, done_at FROM main.todos ORDER BY id').all()) {
    if (!lists.has(task.list)) lists.set(task.list, { name: task.list, left: [], done: [] });
    lists.get(task.list)[task.status === 'done' ? 'done' : 'left'].push(task);
  }
  for (const list of lists.values()) {
    list.left.sort((a, b) => (b.status === 'doing') - (a.status === 'doing') || a.id - b.id);
    list.done.sort((a, b) => a.done_at.localeCompare(b.done_at) || a.id - b.id);
  }
  return [...lists.values()];
}

const listNamed = (lists, name) => lists.find((l) => sameName(l.name) === sameName(name));
const progress = (l) => `${l.done.length}/${l.done.length + l.left.length}`;

function taskLine(task) {
  const day = task.done_at ? ` _(${new Date(`${task.done_at.replace(' ', 'T')}Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })})_` : '';
  const [first, ...body] = task.text.split('\n');
  return [`- ${BOX[task.status]} [${task.id}] ${first}${day}`, ...body.map((l) => `  ${l}`)].join('\n');
}

// One list as Markdown, what is left and what is done. `maxDone` keeps only the last ones done.
function listBlock(list, maxDone = Infinity) {
  const out = [`### ${list.name} — ${progress(list)} hechas`];
  if (list.left.length) out.push('**Falta**', ...list.left.map(taskLine));
  if (list.done.length) {
    const hidden = Math.max(0, list.done.length - maxDone);
    out.push(`**Hecho**${hidden ? ` _(y ${hidden} más antes)_` : ''}`, ...list.done.slice(hidden).map(taskLine));
  }
  return out.join('\n');
}

// What session start shows: one line for the top and the lists with something left. Null when there are none.
export function openTodoLists(db, { maxDone }) {
  const open = readLists(db).filter((l) => l.left.length);
  if (!open.length) return null;
  return {
    line: open.map((l) => `${l.name} ${progress(l)}`).join(' · '),
    body: open.map((l) => listBlock(l, maxDone)).join('\n\n'),
  };
}

const USAGE = `Usage: summarize.mjs todo <action>
  todo [show] [--all | --list <name>]        lists with something left (--all: finished ones too)
  todo add [--list <name>] "<task>"…         one quoted argument per task; the list is created if missing
  todo add [--list <name>] --note <id>…      turn saved notes into tasks (the notes are removed)
  todo pending|doing|done <id…>
  todo edit <id> "<text>"
  todo move --list <name> <id…>
  todo remove <id…> | --list <name>          delete tasks, or a whole list
`;

/**
 * `todo …`. `takeNotes(ids)` hands over the text of those saved notes and deletes them,
 * or throws when one does not exist. Throws with the message to show when nothing was changed.
 */
export function runTodo(db, args, { sessionId, takeNotes }) {
  const [action = 'show', ...rest] = args;
  let listName = null, all = false, fromNotes = false;
  while (rest[0]?.startsWith('--')) {
    const flag = rest.shift();
    if (flag === '--') break;
    if (flag === '--list' && rest[0]?.trim()) listName = rest.shift().replace(/\s+/g, ' ').trim();
    else if (flag === '--all') all = true;
    else if (flag === '--note') fromNotes = true;
    else throw new Error(USAGE);
  }

  const lists = readLists(db);
  const tasks = new Map(lists.flatMap((l) => [...l.left, ...l.done]).map((t) => [String(t.id), t]));
  const existingList = () => {
    const list = listNamed(lists, listName);
    if (!list) throw new Error(`No list "${listName}". Lists: ${lists.map((l) => l.name).join(', ') || 'none'}\n`);
    return list;
  };
  // All ids or none: a wrong id must not leave the change half done.
  const picked = (ids) => {
    if (!ids.length) throw new Error(USAGE);
    const unknown = ids.filter((id) => !tasks.has(id));
    if (unknown.length) throw new Error(`Nothing changed, no such task: ${unknown.join(', ')}\n`);
    return ids.map((id) => tasks.get(id));
  };
  const show = (names) => `${readLists(db).filter((l) => names.includes(l.name)).map((l) => listBlock(l)).join('\n\n')}\n`;

  if (action === 'show') {
    if (rest.length) throw new Error(USAGE);
    const shown = listName ? [existingList()] : lists.filter((l) => all || l.left.length);
    const finished = lists.length - lists.filter((l) => l.left.length).length;
    if (shown.length) return show(shown.map((l) => l.name));
    return finished ? `Nothing left to do; ${finished} finished list(s), see them with --all.\n` : 'No to-do lists.\n';
  }

  if (action === 'add') {
    if (!rest.length) throw new Error(USAGE);
    const name = listNamed(lists, listName || DEFAULT_LIST)?.name || listName || DEFAULT_LIST;
    db.transaction(() => {
      const texts = (fromNotes ? takeNotes(rest) : rest).map((t) => t.trim()).filter(Boolean);
      if (!texts.length) throw new Error(USAGE);
      const open = new Set((listNamed(lists, name)?.left || []).map((t) => sameName(t.text)));
      const insert = db.prepare('INSERT INTO main.todos (list, text, session_id) VALUES (?, ?, ?)');
      for (const text of texts) {
        if (open.has(sameName(text))) continue; // already waiting in this list
        open.add(sameName(text));
        insert.run(name, text, sessionId);
      }
    })();
    return show([name]);
  }

  if (STATUSES.includes(action)) {
    const changed = picked(rest);
    const update = db.prepare(`UPDATE main.todos SET status = ?, done_at = CASE WHEN ? = 'done' THEN COALESCE(done_at, datetime('now')) END WHERE id = ?`);
    db.transaction(() => { for (const t of changed) update.run(action, action, t.id); })();
    return show(changed.map((t) => t.list));
  }

  if (action === 'edit') {
    const [id, ...words] = rest;
    const text = words.join(' ').trim();
    if (!id || !text) throw new Error(USAGE);
    const [task] = picked([id]);
    db.prepare('UPDATE main.todos SET text = ? WHERE id = ?').run(text, task.id);
    return show([task.list]);
  }

  if (action === 'move') {
    if (!listName) throw new Error(USAGE);
    const moved = picked(rest);
    const name = listNamed(lists, listName)?.name || listName;
    const update = db.prepare('UPDATE main.todos SET list = ? WHERE id = ?');
    db.transaction(() => { for (const t of moved) update.run(name, t.id); })();
    return show([name]);
  }

  if (action === 'remove') {
    if (Boolean(listName) === Boolean(rest.length)) throw new Error(USAGE); // ids or a list, never both
    const list = listName && existingList();
    const removed = list ? [...list.left, ...list.done] : picked(rest);
    const del = db.prepare('DELETE FROM main.todos WHERE id = ?');
    db.transaction(() => { for (const t of removed) del.run(t.id); })();
    return `Deleted:\n${removed.map(taskLine).join('\n')}\n`;
  }

  throw new Error(USAGE);
}
