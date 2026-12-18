# Authorisation, CSRF and HTTP method

Part of the secure-coding skill: examples in PHP and TypeScript/Next.js.

## 2. Authorisation

### 2.1 Map every action to a permission, and fail closed when unmapped

```php
$needed = $PERMS[$action] ?? 'all';      // NOT `?? null` + "skip the check"
if (!currentUserCan($needed)) deny();
```

```ts
const needed = PERMS[action] ?? 'all';   // same default
if (!userCan(session, needed)) {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}
```

A hand-maintained permission map *will* drift from the dispatch table. Make the
drift safe instead of trying to prevent it.

**In Next.js the equivalent trap is structural**: every file under `app/api/`
is a public endpoint the moment it exists. There is no central router to forget
to update — which means there is no central place enforcing auth either. Each
handler must check for itself, or go through a shared wrapper:

```ts
export const POST = withAuth('write', async (req, session) => { … });
```

A `middleware.ts` matcher is a good second layer, but never the only one — a
matcher pattern that misses a route fails open, silently.

### 2.2 A grantable permission must not be able to grant itself more

If a permission (`users`) lets someone edit accounts, and account editing accepts
an `isAdmin` flag, then that permission **is** admin. Actions touching global
identity — users, grants, roles — need a separate, non-grantable gate.

```php
if (in_array($action, ['user_create','user_update','grant_save', …], true)
    && empty($_SESSION['root_admin'])) {
    error('Root access required', 403);
}
```

```ts
// Never let the client choose which fields it updates on an identity row
const patch = updateUserSchema.parse(body);           // zod: isAdmin NOT in the schema
if ('isAdmin' in body && !session.isRootAdmin) {
  return NextResponse.json({ error: 'Root access required' }, { status: 403 });
}
```

### 2.3 Check tenancy, not just capability

"May manage users" and "may manage *these* users" are different questions. If the
table is global, the permission must be global too. In a multi-tenant Drizzle
query, that means the tenant predicate is part of **every** query, not an
afterthought:

```ts
db.select().from(assets).where(and(eq(assets.id, id), eq(assets.tenantId, session.tenantId)));
```

A missing `tenantId` in a `where` is an IDOR, not a bug in the listing.

---

## 3. CSRF and HTTP method

### 3.1 GET must be read-only, enforced by an allowlist

A denylist of "actions that need POST" silently exposes every action added
later. Derive the allowlist from something already maintained:

```php
// GET allowed ONLY for actions declared read-only in the permission map
if ($method === 'GET' && ($PERMS[$action] ?? null) !== 'read') {
    http_response_code(405);
    exit;
}
```

In Next.js this is mostly given to you: a Route Handler exporting only `POST`
won't answer GET. The equivalent mistakes are **mutating inside `GET`** (or
inside a Server Component, which is a GET) and Server Actions, which are
POST-only and carry a framework CSRF token — but only protect what actually goes
through them:

```ts
export async function GET()  { /* read only — never write here */ }
export async function POST() { /* mutations live here */ }
```

### 3.2 `SameSite=Lax` is not CSRF protection

It blocks sub-resource requests (`<img>`, `fetch`) but **allows top-level
navigations** — a plain `<a href>`, a `<meta refresh>`, a redirect from the
attacker's site. If a mutating action answers GET, it is one click from running.
Use `SameSite=Strict` for session cookies where UX allows, and never rely on Lax
alone as the CSRF story.

### 3.3 Token auth is per-request, never sticky

Storing "this caller authenticated with a bearer token" **in the session** leaves
that browser cookie permanently exempt from CSRF, long after the token-bearing
request finished.

```php
$GLOBALS['bearer_auth'] = true;          // request scope
// NOT: $_SESSION['bearer_auth'] = true;
```

```ts
// Derive it per request from the header; don't persist it into the session cookie
const viaBearer = timingSafeEqualStr(req.headers.get('authorization'), `Bearer ${env.TOKEN}`);
```

### 3.4 Never accept credentials in the query string

They land in access logs, `Referer` headers, proxy logs and browser history.
Header only — in both stacks.


