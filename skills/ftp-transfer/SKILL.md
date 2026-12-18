---
name: ftp-transfer
description: FTP/SFTP without triggering hosting firewall bans — lftp only, batched sessions, login limits, ban signals. Load BEFORE any FTP/SFTP upload, download, listing or remote cleanup.
version: 1.0.0
updated: 2026-12-18
license: MIT
---

# FTP / SFTP — avoid firewall bans

Hosting firewalls (CSF/LFD) ban on login bursts, even successful ones (~10 logins/5 min → 1 h ban). Always `lftp` (`/opt/homebrew/bin/lftp`), never `curl ftp://`. Plan all ops and batch them in ONE heredoc session per task per host (list-then-act inside it: `cls -1 /dir > /tmp/list.txt`); hard max 2 `lftp -u` per task per host; never parallel or `&`. Bulk cleanups → upload one PHP/shell helper and call it over HTTPS. State the plan for >10 ops; wait for confirmation for >50. Ban signals ("Connection refused", "421", "Login failed" after success, sudden timeouts) → STOP and tell the user. Exclude `._*` and `.DS_Store`. Credentials via `-u "user,pass"` or `~/.netrc`, never in the URL.

```bash
lftp -u "USER,PASS" "ftp://HOST" <<'EOF'
set net:max-retries 1
set net:timeout 10
put local/file -o remote/path/file
rm /path/to/old
bye
EOF
lftp -u "USER,PASS" "ftp://HOST" -e "mirror -R --exclude-glob '._*' --exclude-glob '.DS_Store' local /remote; bye"
COPYFILE_DISABLE=1 tar -czf bundle.tar.gz folder/
```
