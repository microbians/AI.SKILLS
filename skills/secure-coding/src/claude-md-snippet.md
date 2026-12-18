<!-- skill: secure-coding vSKILL_VERSION -->
## Security & data integrity

`secure-coding` skill BEFORE: API endpoint or permission check, writing/deleting files, path or query from user input, rendering user data, auditing.

**Fail closed — absence of a decision never means "allow" or "delete".** Unmapped action → strictest permission. Missing payload key → leave it alone (`array_key_exists`, never `?? ''`). GET read-only via allowlist. Empty input never overwrites non-empty data unless explicit; snapshot before destructive writes. Fixed a writer → grep its twins.
