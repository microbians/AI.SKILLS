# Auditing an existing codebase

Part of the secure-coding skill: examples in PHP and TypeScript/Next.js.

## Auditing an existing codebase

Fan out over independent vectors rather than one pass: **auth/CSRF**,
**injection/traversal**, **XSS/public surface**, **data loss**. They need
different mental models and overlap little.

Then:

- **Verify before reporting.** Read the code path; don't infer from names.
- **Reproduce before believing.** In this audit an anonymous draft leak looked
  *false* on first test — the database simply had no drafts. Inserting one proved
  it real. **A negative test on empty data proves nothing.**
- **Separate exploitable from theoretical**, and name the actor (anonymous vs
  authenticated). "Requires admin" changes the priority, not the validity.
- **Note the existing defence** when something looks bad but is contained — and
  say *where* it is, because that tells you what breaks if it moves.
- **Look for siblings of every bug found.** The three worst findings were each
  the second or third instance of a pattern already fixed elsewhere.
- **Write the report to a file**, ordered by damage, with file:line, a concrete
  exploit, and a clear mark on what is a *decision* rather than a bug.

