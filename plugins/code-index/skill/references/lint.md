# CodeIndex — lint rules and how to fix them

## Lint — deep modules, narrow interfaces

`lint` reindexes, then reports five structural smells (after deslop-please and
*A Philosophy of Software Design*):

| Rule | What it means |
|---|---|
| `module-cycle` | files that import each other in a ring (local imports only — exact) |
| `tangle` | two classes of one file that each use the other |
| `field-leak` | a class's fields (declared, or set as `this.x` / `$this->x` in its methods) written (`q.head++`) or reached into (`q.items.push()`, `q.items[i]`) from any other file — a plain read is not a leak, but each finding lists who reads its fields too |
| `shallow-module` | one client file calls at least 6 functions, and at least half of all the functions and methods, of another file |
| `hidden-modules` | a file of 40+ functions whose functions fall into groups that never call each other, once the most-called shared helpers are set aside — modules living in one file |

It also runs on its own:
- **Session start** — the reindex hook lints the whole project and shows the total and the first findings.
- **After a turn that edited files** — a Stop hook starts `lint --new module-cycle tangle` in the
  background (the turn is not held up): only those problems new or worse than last time. The
  next turn's Stop hands them over and that turn continues with them: fix them if a recent change
  introduced them, else tell the user in one line. A problem is raised
  again only if it grows; a turn without edits runs nothing. `field-leak`, `shallow-module` and
  `hidden-modules` are judgment calls: session start and on demand only.

A field counts only when its name belongs to one class in the whole index — what it reports is
real; some leaks go unseen (a field also set on hand-built object literals elsewhere is skipped).

Fields a class hands out on purpose — a record its engines read in hot loops — are its
contract, not leaks. Name them in a comment just above the class or inside it:
`// @contract-fields x y width`, or `// @contract-fields *` for every field.

Fix from first principles, never by moving code to silence a finding:
- `module-cycle` / `tangle`: which layer does each file or class belong to? The lower one must stop knowing the higher one.
- `field-leak` / `shallow-module`: why do outsiders need these fields or functions? Look at the patterns of use and hide them behind a few calls that say what the client wants — all leaks of a class together, not one by one.
- `hidden-modules`: each group is a module waiting for its own file; move a group out with the shared helpers it needs, one group at a time, and keep the file's callers working through the new file's few exports.
- Show the user the before/after structure in a small diagram.
