# safe-edit — examples and what the hook blocks

## Examples

```bash
# Preview a literal rename across TS files
node ~/.claude/safe-edit/safe-edit.mjs replace \
  --find "OldName" --with "NewName" --files "src/**/*.ts"

# Apply it
node ~/.claude/safe-edit/safe-edit.mjs replace \
  --find "OldName" --with "NewName" --files "src/**/*.ts" --apply

# Regex with backref ($1, $2, $&)
node ~/.claude/safe-edit/safe-edit.mjs replace --regex \
  --find "v(\d+)\.(\d+)" --with "v\$1.\$2.0" \
  --files "**/*.md" --apply

# Multiple globs, skip backup (you trust git)
node ~/.claude/safe-edit/safe-edit.mjs replace \
  --find "x" --with "y" \
  --files "a/*.js" --files "b/*.js" \
  --apply --no-backup
```

## What does NOT trigger the hook

These are reads/filters and pass through unchanged:

```bash
cat file | sed 's/x/y/'             # write to stdout
sed -n '10,20p' file                # print range
awk '{print $1}' file               # extract column
grep -E 'foo' file                  # search
```

## What DOES trigger the hook (and gets blocked)

```bash
sed -i 's/x/y/' file                # in-place
sed -i.bak 's/x/y/' file
sed -i '' 's/x/y/' file             # macOS form
perl -i -pe 's/x/y/' file
perl -pi -e 's/x/y/' file
awk -i inplace '{...}' file
gawk -i inplace '{...}' file
```
