#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
for f in tunnel-supervisor server-supervisor tunnel server; do
  [ -f logs/$f.pid ] && kill "$(cat logs/$f.pid)" 2>/dev/null && echo "stopped $f"
done
pkill -f "cloudflared tunnel --no-autoupdate --url http://localhost" 2>/dev/null
true
