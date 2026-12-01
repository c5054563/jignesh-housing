#!/usr/bin/env bash
# Supervisor loop: keeps the Node server running, restarting it if it exits/crashes.
cd "$(dirname "$0")/.." || exit 1
mkdir -p logs
echo $$ > logs/server-supervisor.pid
while true; do
  echo "$(date -Is) starting server" >> logs/server.log
  node server.js >> logs/server.log 2>&1 &
  echo $! > logs/server.pid
  wait $!
  echo "$(date -Is) server exited with code $?; restarting in 2s" >> logs/server.log
  sleep 2
done
