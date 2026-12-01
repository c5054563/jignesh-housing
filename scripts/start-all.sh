#!/usr/bin/env bash
# Start the server and the public tunnel in the background (survives the shell exiting). Safe to run twice.
cd "$(dirname "$0")/.." || exit 1
mkdir -p logs
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
if alive logs/server-supervisor.pid; then echo "server supervisor already running"; else setsid nohup bash scripts/run-server.sh > /dev/null 2>&1 < /dev/null & echo "server supervisor started"; fi
sleep 2
if alive logs/tunnel-supervisor.pid; then echo "tunnel supervisor already running"; else rm -f PUBLIC_URL.txt; setsid nohup bash scripts/run-tunnel.sh > /dev/null 2>&1 < /dev/null & echo "tunnel supervisor started"; fi
for i in $(seq 1 60); do [ -s PUBLIC_URL.txt ] && break; sleep 1; done
echo "Public URL: $(cat PUBLIC_URL.txt 2>/dev/null)"
