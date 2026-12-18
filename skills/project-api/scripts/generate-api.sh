#!/usr/bin/env bash
# Writes .claude/api.md for the project in the current directory.
mkdir -p .claude
cat > .claude/api.md << API_EOF
# Project API Reference

Generated: $(date +%Y-%m-%d)

---

## Class Hierarchy

$(grep -rn "extends" --include="*.js" --include="*.ts" . 2>/dev/null | grep -v node_modules | grep -v dist | grep "class.*extends" | sed "s/.*class \([A-Za-z]*\) extends \([A-Za-z]*\).*/\2 → \1/" | sort | uniq)

---

## Classes with Methods

$(for file in $(find . -name "*.js" -type f 2>/dev/null | grep -v node_modules | grep -v dist | sort); do
  classes=$(grep -n "^export class\|^class " "$file" 2>/dev/null | head -5)
  if [ -n "$classes" ]; then
    echo ""
    echo "### $(basename $file)"
    echo "\`$file\`"
    echo ""
    
    # Extract each class with its methods
    grep -n "^export class\|^class " "$file" 2>/dev/null | while read classline; do
      classname=$(echo "$classline" | sed "s/.*class \([A-Za-z_]*\).*/\1/")
      linenum=$(echo "$classline" | cut -d: -f1)
      extends=$(echo "$classline" | grep -o "extends [A-Za-z_]*" | sed "s/extends //" || echo "")
      
      if [ -n "$extends" ]; then
        echo "#### $classname (extends $extends)"
      else
        echo "#### $classname"
      fi
      echo ""
      
      # Get constructor signature
      constructor=$(awk "NR>=$linenum && NR<=$((linenum+50))" "$file" 2>/dev/null | grep -m1 "constructor(" | sed "s/^[[:space:]]*//" | head -1)
      if [ -n "$constructor" ]; then
        echo "**Constructor:** \`$constructor\`"
        echo ""
      fi
      
      # Get methods (public ones, first 15)
      echo "**Methods:**"
      awk "NR>=$linenum && NR<=$((linenum+300))" "$file" 2>/dev/null | grep -E "^[[:space:]]+(async\s+)?[a-zA-Z_][a-zA-Z0-9_]*\s*\(" | grep -v "constructor\|^[[:space:]]*//\|^[[:space:]]*\*" | sed "s/^[[:space:]]*/- \`/" | sed "s/$/\`/" | head -15
      echo ""
    done
  fi
done | head -500)

---

## Exported Functions

$(grep -rn "^export function\|^export async function\|^export const.*=.*=>" --include="*.js" --include="*.ts" . 2>/dev/null | grep -v node_modules | grep -v dist | while read line; do
  file=$(echo "$line" | cut -d: -f1)
  content=$(echo "$line" | cut -d: -f3-)
  # Extract function name and params
  if echo "$content" | grep -q "^export function\|^export async function"; then
    sig=$(echo "$content" | sed "s/export \(async \)\{0,1\}function //" | sed "s/{.*//" | tr -d "\n")
    echo "- \`$sig\` → $file"
  elif echo "$content" | grep -q "^export const.*=>"; then
    name=$(echo "$content" | sed "s/export const \([a-zA-Z_]*\).*/\1/")
    echo "- \`$name\` → $file"
  fi
done | head -50)

---

## Getters and Setters

$(grep -rn "^\s*get \|^\s*set " --include="*.js" --include="*.ts" . 2>/dev/null | grep -v node_modules | grep -v dist | grep -v "\.test\.\|\.spec\." | sed "s/^[[:space:]]*//" | awk -F: '{
  file=$1; 
  prop=$3; 
  gsub(/^[[:space:]]*/, "", prop);
  gsub(/[[:space:]]*\{.*/, "", prop);
  print "- `" prop "` → " file
}' | sort | uniq | head -40)

---

## Event Names / Constants

$(grep -rn "addEventListener\|on[A-Z][a-z]*.*=" --include="*.js" . 2>/dev/null | grep -v node_modules | grep -oE "'[a-z]+'" | sort | uniq -c | sort -rn | head -15 | awk '{print "- " $2 " (" $1 " uses)"}')

---

## Common Patterns

### Frequently Used Properties
$(grep -rn "this\.\(width\|height\|x\|y\|id\|name\|value\|type\|status\)" --include="*.js" --include="*.ts" . 2>/dev/null | grep -v node_modules | grep -oE "this\.[a-zA-Z_]+" | sed "s/this\.//" | sort | uniq -c | sort -rn | head -15)

---

## Entry Points

$(find . -maxdepth 3 -name "index.js" -type f 2>/dev/null | grep -v node_modules | while read f; do
  echo "### $f"
  grep "^export" "$f" 2>/dev/null | head -20
  echo ""
done)

---

## Quick API Lookup

| Class | File | Extends | Key Methods |
|-------|------|---------|-------------|
$(grep -rn "^export class" --include="*.js" . 2>/dev/null | grep -v node_modules | grep -v dist | head -25 | while read line; do
  file=$(echo "$line" | cut -d: -f1)
  classinfo=$(echo "$line" | cut -d: -f3-)
  classname=$(echo "$classinfo" | sed "s/.*class \([A-Za-z_]*\).*/\1/")
  extends=$(echo "$classinfo" | grep -o "extends [A-Za-z_]*" | sed "s/extends //" || echo "-")
  methods=$(grep -A 100 "class $classname" "$file" 2>/dev/null | grep -E "^[[:space:]]+(async\s+)?[a-zA-Z_][a-zA-Z0-9_]*\s*\(" | grep -v constructor | head -3 | sed "s/(.*//" | tr -d " \t" | tr "\n" ", " | sed "s/,$//")
  echo "| $classname | $(basename $file) | ${extends:--} | ${methods:--} |"
done)

API_EOF
