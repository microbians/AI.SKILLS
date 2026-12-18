# Read endpoints and loud errors

Part of the secure-coding skill: examples in PHP and TypeScript/Next.js.

## 8. Read endpoints leak too

**Filter by publication state at the API boundary.** Data providers legitimately
return drafts (templates filter later); an HTTP endpoint that forwards them leaks
unpublished content to anonymous callers. The provider is not an access-control
layer — the boundary is.

```php
$rows = publishedOnly(Sources::from($collection));
```

```ts
const rows = await db.select().from(items)
  .where(and(eq(items.collection, slug), eq(items.state, 'published')));
```

Don't let the client choose visibility (`?state=draft`) unless authenticated.
Watch for asymmetries: in the audited code, lookup-by-slug filtered state and
lookup-by-id didn't.

In Next.js also watch **caching**: a personalised or draft-visible response that
gets statically cached, or a `fetch` with default caching inside a
per-user path, serves one user's data to another. Mark such routes
`export const dynamic = 'force-dynamic'` (or `cache: 'no-store'`) deliberately.

**Debug endpoints must not ship.** Arbitrary file read + `phpinfo` behind a good
token is still an unnecessary blast radius in the web root. Exclude it in the
server config *and* in `.gitignore`.

---

## 9. Errors must be loud

Empty `catch {}` blocks and unchecked write returns turn "your save failed" into
"saved!". Check the return of every write. Never swallow an exception on a path
that persists data. If a migration can fail, make it fail visibly — the audited
one silently retried on every boot, forever.

```php
if (file_put_contents($path, $json) === false) error('Failed to write ' . $path);
```

```ts
try { await fs.writeFile(path, json); }
catch (e) { logger.error({ e, path }, 'write failed'); throw e; }   // never swallow
```

