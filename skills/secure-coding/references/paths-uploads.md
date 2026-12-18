# Paths, file operations and uploads

Part of the secure-coding skill: examples in PHP and TypeScript/Next.js.

## 4. Paths and file operations

### 4.1 Validate, then resolve, then verify containment

Regex validation alone is not enough:

```php
$real = realpath($path);
$root = realpath($allowedRoot);
if (!$real || !$root || !str_starts_with($real, $root)) deny();
```

```ts
const real = await fs.realpath(path).catch(() => null);
const root = await fs.realpath(allowedRoot);
if (!real || !(real === root || real.startsWith(root + sep))) deny();
```

Note the TS version compares with a trailing separator — `startsWith(root)` alone
matches `/data/uploads-evil` against root `/data/uploads`. The same subtlety
exists in PHP.

In Next.js this matters most in dynamic routes that map a param to a file:
`app/static/[...path]/route.ts` receives an **array of segments straight from
the URL**, already percent-decoded. Join and resolve before trusting it.

### 4.2 Watch characters admitted for a legitimate reason

The audited regex allowed `.` so sub-components could be called `embed.youtube` —
which also made `..` a valid value. It reached a recursive delete:
`<base>/_trash/..` resolves to `<base>/`, wiping every component.

Reject `..`, `/`, `\` and null bytes explicitly, even when the charset "looks"
safe. In TS, also reject after decoding: `%2e%2e` arrives as `..`.

### 4.3 Apply the guard to every sibling handler

`delete_x` had containment; `purge_x` and `restore_x` did not. Destructive
handlers are exactly the ones people forget.

### 4.4 Recursive delete deserves paranoia

Before `rm -rf` semantics, assert the resolved target is inside the expected
root, is **not** the root itself, and matches an expected shape. Prefer moving to
trash over deleting.

```ts
// fs.rmSync(p, { recursive: true, force: true }) — force:true hides your mistakes
if (target === root || !target.startsWith(root + sep)) throw new Error('refusing');
```


## 7. Uploads

Allowlist extensions, never denylist. Check **every** dot-segment
(`evil.php.jpg`). Verify real content type (`finfo` / `getimagesize` in PHP,
`file-type` sniffing in Node), not the declared one — `Content-Type` and the
filename both come from the client.

**Treat SVG as active content**: it carries `<script>` and `on*=` handlers, so a
same-origin SVG is stored XSS. If one endpoint excludes it, propagate that
decision to every sibling endpoint.

Make upload directories non-executable at the web-server level (`php_flag engine
off`, or simply never serve them through a handler). It turns a future
validation bug from RCE into a harmless file. In Next.js, prefer serving user
files through a Route Handler that sets `Content-Type` and
`Content-Disposition: attachment` explicitly, rather than dropping them in
`public/`.


