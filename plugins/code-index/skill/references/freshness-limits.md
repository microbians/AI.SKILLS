# CodeIndex — freshness and limitations

## Freshness / self-healing

- The SessionStart hook reindexes incrementally each session, so the DB is usually fresh.
- If you just created or heavily edited files in *this* session and a `where` lookup
  misses a symbol you know exists, force a refresh: `node ~/.claude/codeindex/codeindex.mjs index`.
- If results look stale or wrong after a big refactor: `index --full`.
- If `where`/`refs` say "no index yet", run `index` once.
- After an upgrade that adds a table (schema version), the first `index` rebuilds the whole index once — on a large tree (30k files) that takes minutes.
- What gets indexed: in a git repo, `git ls-files` (every `.gitignore` honored); outside one, a sweep that honors every `.gitignore` in the tree, each scoped to its own folder. Either way, build/vendor folders are skipped at any depth: `node_modules`, `.next`, `.turbo`, `dist`, `build`, `out`, `coverage`.

## Limitations (be honest about these)

- ctags indexes **definitions**; `refs` augments with a `ripgrep` textual scan, so a
  "reference" is any line mentioning the word — not semantic usage.
- The relational graph (`callers`/`deps`/`arch`/`flow`) is deterministic but heuristic:
  `import` edges resolved to local files and `callers` of uniquely-named symbols are
  exact; `uses`/`arch` edges are matched by name, so in a monorepo where unrelated
  subprojects share common function names (`init`, `start`, `openDb`) a few cross-module
  edges may be noise. Treat `arch`/`flow` as a strong hint, `where`/`callers` as ground truth.
- A symbol name shared across files returns all definitions; disambiguate by `scope`/`path`.
- Requires `universal-ctags`. If missing, the hook prints an install hint and the index
  stays empty — fall back to Grep/Explore until `brew install universal-ctags` is run.
