#!/usr/bin/env bash
# Supervisor loop: keeps a Cloudflare quick tunnel open to the local server and writes the public URL to PUBLIC_URL.txt.
# A watchdog checks the public URL every 60s and restarts the tunnel after 3 failed checks in a row.
cd "$(dirname "$0")/.." || exit 1
mkdir -p logs
PORT=$(grep -E '^PORT=' .env | cut -d= -f2); PORT=${PORT:-8787}
echo $$ > logs/tunnel-supervisor.pid
while true; do
  echo "$(date -Is) starting cloudflared quick tunnel -> http://localhost:$PORT" >> logs/tunnel.log
  : > logs/tunnel-current.log
  cloudflared tunnel --no-autoupdate --protocol http2 --edge 198.41.200.113:7844 --edge 198.41.192.7:7844 --url "http://localhost:$PORT" >> logs/tunnel-current.log 2>&1 &
  CF=$!; echo $CF > logs/tunnel.pid
  URL=""
  for i in $(seq 1 60); do
    URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' logs/tunnel-current.log | head -1)
    [ -n "$URL" ] && break; sleep 1
  done
  if [ -n "$URL" ]; then echo "$URL" > PUBLIC_URL.txt; echo "$(date -Is) public URL: $URL" >> logs/tunnel.log; fi
  sleep 20; FAILS=0
  while kill -0 $CF 2>/dev/null; do
    if [ -z "$URL" ]; then
      URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' logs/tunnel-current.log | head -1)
      if [ -n "$URL" ]; then echo "$URL" > PUBLIC_URL.txt; echo "$(date -Is) public URL (late): $URL" >> logs/tunnel.log; fi
    fi
    if [ -n "$URL" ] && ! curl -fs -m 15 -o /dev/null "$URL/healthz"; then
      FAILS=$((FAILS+1)); echo "$(date -Is) watchdog: public health check failed ($FAILS)" >> logs/tunnel.log
      if [ $FAILS -ge 3 ]; then echo "$(date -Is) watchdog: restarting tunnel" >> logs/tunnel.log; kill $CF; break; fi
    else FAILS=0; fi
    sleep 60
  done
  wait $CF 2>/dev/null
  tail -n 50 logs/tunnel-current.log >> logs/tunnel.log
  echo "$(date -Is) cloudflared exited; restarting in 5s (the URL will change)" >> logs/tunnel.log
  sleep 5
done
