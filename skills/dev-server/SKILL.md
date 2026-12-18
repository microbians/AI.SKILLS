---
name: dev-server
description: The one way to run a project's dev server — scripts/dev-server.sh start|stop|restart|status|log, detached, reused per project, stopped when idle. Load BEFORE starting a dev server or writing that script.
version: 1.0.0
updated: 2026-12-18
license: MIT
---

# Dev server

Dev servers outlive the session — never a session background task (it dies when the session restarts or closes). Any stack (node, php, python, ruby…): each project gets ONE script, `scripts/dev-server.sh start|stop|restart|status|log`, that:

- starts the server detached in a session of its own (`nohup python3 -c 'import os,sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' <cmd> </dev/null &`; `setsid` on Linux), log in `$TMPDIR/<project>-dev-server.log`;
- on `start`, reuses this project's server if it already listens (cwd check), refuses if another project holds the port;
- starts a watcher (also detached, pid file) that every minute checks for a Claude Code session in the project (`pgrep -x claude` + `lsof -a -p <pid> -d cwd -Fn` inside the project root) and stops the server after `DEV_SERVER_IDLE_MIN` (default 30) minutes in a row with none — sleep first, then count;
- is named in the project's CLAUDE.md as the only way to run its server.
