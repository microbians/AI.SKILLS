---
name: secure-coding
description: Security and data-loss rules for server-side code. Use before adding or changing an endpoint, permission check, file write or delete, path or query built from input, output rendering or upload, and when auditing.
version: 1.1.0
updated: 2026-12-18
license: MIT
compatibility: opencode
metadata:
  type: methodology
  scope: server-side
  stacks: [php, typescript, nextjs]
---

# secure-coding

Every rule comes from a real audit (PHP/SQLite CMS) where the bug existed and was exploitable or had already destroyed data. Read the reference file for the area you touch: each one shows the rule in PHP and in TypeScript/Next.js.

## Fail closed — the rule under all the others

The absence of a decision never means "allow" or "delete". Ask of every guard: **what happens if this field never arrives?** If the answer is destructive, invert the default.

| Missing thing | Was read as | Must be |
|---|---|---|
| action not in the permission map | no permission needed | strictest permission |
| key absent from payload | delete / write empty | leave stored data untouched |
| method not on the POST-only list | GET is fine | GET only if declared read-only |
| column not in the table | *(SQLite)* string literal | drop it and log |

## Rules by area

**Destructive writes** → `references/destructive-writes.md`
- An empty payload never overwrites non-empty data; deleting needs an explicit flag (`allowWipe`).
- "Key absent" ≠ "key empty": `array_key_exists` / `'k' in body`, never `?? ''`.
- An empty result from a failed read is not an empty document: never send it back as the new state.
- Snapshot before overwrite (`.history/`, N revisions). Read-modify-write gets a lock, atomic rename or transaction.
- Fixed one writer → grep every other path that writes the same thing.

**Authorisation, CSRF, method** → `references/auth-csrf.md`
- Unmapped action → strictest permission. In Next.js every `app/api/*` file is public: each handler checks, or goes through one `withAuth` wrapper.
- A grantable permission must not grant itself more (users/roles/grants need a non-grantable gate). Check tenancy in every query.
- GET is read-only through an allowlist. `SameSite=Lax` is not CSRF protection. Bearer auth is per request, never stored in the session. No credentials in query strings.

**Paths, files, uploads** → `references/paths-uploads.md`
- Validate, `realpath`, then check containment against `root + sep`. Reject `..`, `/`, `\`, NUL, also after decoding.
- Same guard on every sibling handler (delete/purge/restore). Recursive delete: inside root, not root itself, expected shape; prefer trash.
- Uploads: extension allowlist over every dot-segment, sniff the real type, SVG is active content, upload dirs not executable.

**SQL and output** → `references/sql-output.md`
- Values bound; identifiers only from a hardcoded allowlist. Declared columns intersected with the live schema.
- Escape by default, small auditable raw path (`dangerouslySetInnerHTML` audited one by one). Escaping is per context: JSON in `<script>` escapes `<`, U+2028/2029. URLs get a scheme allowlist. Escape on output even if input was sanitised.

**Read endpoints and errors** → `references/read-endpoints-errors.md`
- Filter by publication state at the API boundary; no client-chosen visibility; no per-user data in cached responses; no debug endpoints shipped.
- Errors are loud: check every write's return, never swallow an exception on a path that persists data.

**Auditing a codebase** → `references/auditing.md`: separate vectors, verify and reproduce (a negative test on empty data proves nothing), find the siblings of every bug, report to a file ordered by damage.
