# Destructive writes

Part of the secure-coding skill: examples in PHP and TypeScript/Next.js.

## 1. Destructive writes — the bugs that hurt users most

Three separate instances of the same mistake, each of which deleted real content.

### 1.1 An empty payload is not an instruction to delete

Before overwriting stored data with an empty value, check whether what is stored
is non-empty and **refuse by default**. Deletion must be *stated*, never inferred.

```php
// PHP — writing a values file
if ($incoming === [] && !empty($existing) && !$allowWipe) {
    error_log("refused to wipe " . count($existing) . " stored entries with an empty payload");
    $incoming = $existing;               // keep what is on disk
}
```

```ts
// TS — same rule, DB row instead of a file
if (incoming.length === 0 && existing.length > 0 && !allowWipe) {
  console.warn(`refused to wipe ${existing.length} stored entries with an empty payload`);
  return existing;                       // keep what is stored
}
```

Give callers that genuinely mean it an explicit flag (`allowWipe`) and make the
legitimate caller pass it, so the intent is visible at the call site.

### 1.2 Distinguish "key absent" from "key present but empty"

A client that omits a field says *"I have nothing to say about this"*. A client
sending `""` or `[]` says *"make it empty"*. **Only the second may destroy data.**
Nullish defaulting collapses both into one:

```php
$html = $input['html'] ?? '';            // WRONG — absent becomes "erase it"
file_put_contents($path, $html);         // truncates the file to 0 bytes

if (!array_key_exists('html', $input)) { // RIGHT
    error('Refusing to write ' . $file . ': no html in payload');
}
```

```ts
const body = await request.json();
const html = body.html ?? '';            // WRONG — same trap
await fs.writeFile(path, html);

if (!('html' in body)) {                 // RIGHT
  return NextResponse.json({ error: 'no html in payload' }, { status: 400 });
}
```

The TS version is easy to miss because `??` reads as harmless. `'html' in body`,
`Object.hasOwn(body, 'html')` or a Zod schema with `.optional()` vs `.default('')`
keeps the two cases apart.

### 1.3 An empty result from a failed read is not an empty document

This is the one that cost three pages their galleries. The client rebuilt its
instance list from a scan endpoint; when the scan failed to parse it resolved
**200 with an empty array** — no exception, so no `catch` fired — and the client
dutifully asked the server to delete everything.

```ts
// WRONG — a 200 with nothing in it silently becomes "delete all"
const res = await fetch('/api/page-components?…').then(r => r.json());
const instances = Array.isArray(res.components) ? res.components : [];
payload.layout = JSON.stringify(instances);          // [] wipes the page
```

```ts
// RIGHT — "I know nothing" omits the field; the server keeps what it has
if (instances.length) {
  payload.layout = JSON.stringify(instances);
} else if (hadInstancesBefore) {
  console.warn('scan came back empty for a page that had instances — not sending layout');
} else {
  payload.layout = JSON.stringify([]);               // genuinely empty
}
```

Track whether the object *ever* held content. Sudden emptiness after a fetch is a
failure signal, not a user intent.

### 1.4 Snapshot before overwrite

Copy the previous version next to the file (`.history/`, pruned to N revisions)
before any write that changes it. A few lines, negligible cost on small files,
and it turns "data destroyed" into "data one click away". Surface it in the UI
with a **count per revision** so an empty one is visibly wrong before restoring.

```php
if (is_file($path) && $new !== @file_get_contents($path)) {
    copy($path, dirname($path) . '/.history/' . basename($path, '.json')
              . '.' . date('Ymd-His', filemtime($path)) . '.json');
}
```

```ts
const prev = await fs.readFile(path, 'utf8').catch(() => null);
if (prev !== null && prev !== next) {
  const stamp = new Date((await fs.stat(path)).mtimeMs).toISOString().replace(/[:.]/g, '-');
  await fs.mkdir(join(dirname(path), '.history'), { recursive: true });
  await fs.writeFile(join(dirname(path), '.history', `${basename(path)}.${stamp}`), prev);
}
```

### 1.5 When you fix one writer, grep for its twins

The audited project guarded `ComponentValues::save()` and left
`_writeComponentValues` — the same operation reached through a different
endpoint — completely unguarded. Search for every path that writes the same
artefact before calling a fix done.

### 1.6 Read-modify-write on shared state needs a lock

Two tabs saving the same JSON a second apart: the second read predates the first
write, so it silently reverts it — and its snapshot captures the already-stale
state.

```php
$fp = fopen($path, 'c+');
flock($fp, LOCK_EX);
// read, modify, write, then release
```

```ts
// Node: atomic replace — write a temp file, then rename (rename is atomic on
// the same filesystem). Or use a transaction when the state lives in the DB.
await fs.writeFile(`${path}.tmp`, next);
await fs.rename(`${path}.tmp`, path);

// better-sqlite3 / Drizzle: wrap read-modify-write in a transaction
db.transaction(() => { const cur = read(); write(merge(cur, patch)); })();
```


