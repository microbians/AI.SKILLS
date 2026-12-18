# CodeIndex — loose search and mixins

## Loose search (grep)

`grep` does not need the exact name. Same method as The Secretary (SQLite FTS5):

- Each name is indexed as the words it is made of: `_loadUser` → `load`, `user`;
  `HTTPServer2` → `HTTP`, `Server`, `2`; `parse_config_file` → `parse`, `config`, `file`.
- Each word you give matches as a **prefix** of any of those words, of the symbol's doc
  comment or of its signature; several words are OR-ed and **bm25** ranks the symbols
  matching most of them (a hit in the name weighs more) first. Case and accents ignored.
- Then plain substring matches on the name (`ser` finds `_loadUser`).
- Nothing found → the closest names by edit distance (`lodUser` → `_loadUser`);
  `where` does the same when an exact name misses.
- A name defined in several files shows once, the shortest path first, with `(+N more)`.

---

## Mixins (a class's methods kept in other files)

A large JS/TS class split into groups of methods — each group a class of its own whose
members are laid onto the main class's prototype — is indexed as such. The index records
the wiring wherever the project writes it:

- `Object.assign(Target.prototype, Source.prototype, …)`
- a helper whose name contains "mix": `mixInto(Target, Source)`, `applyMixins(Target, [A, B])`,
  or one called over a list: `for (const m of [A, B]) mixInto(Target, m)`

Then a mixed-in member shows its real home and the class it lands in:
`where _loadUser` → `store/user-methods.js:172  _loadUser(id)  (method)  in UserMethods → Store (mixin)`;
`where Store._loadUser` finds it by the class it belongs to; `members Store` lists the
class's own members and each mixin's, with where it is wired. With mixins, members are read
only from the wiring file and each source class's file, so stale copies of the class
elsewhere in the tree (old versions kept for A/B) stay out.

