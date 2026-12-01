#!/usr/bin/env bash
# Restart ONLY the Node server (never the tunnel, so the public URL stays the same).
# The server supervisor is restarted from THIS shell, so the new server inherits this shell's environment,
# e.g. GMAIL_APP_PASSWORD for email notifications. The password is passed in memory only, never written to disk.
cd "$(dirname "$0")/.." || exit 1
mkdir -p logs
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
if alive logs/server-supervisor.pid; then kill "$(cat logs/server-supervisor.pid)"; fi
if alive logs/server.pid; then kill "$(cat logs/server.pid)"; fi
for i in $(seq 1 20); do alive logs/server.pid || break; sleep 0.3; done
setsid nohup bash scripts/run-server.sh > /dev/null 2>&1 < /dev/null &
PORT=$(grep -E '^PORT=' .env | cut -d= -f2)
for i in $(seq 1 30); do curl -fs -o /dev/null "http://127.0.0.1:$PORT/healthz" && break; sleep 0.5; done
curl -fsS -o /dev/null -w "local health: %{http_code}\n" "http://127.0.0.1:$PORT/healthz"
node scripts/email-status.js | sed -n '$p' | sed 's/^/email /'
