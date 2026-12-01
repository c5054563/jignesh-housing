#!/usr/bin/env bash
# Sends a test push to the configured ntfy topic and prints the HTTP status (200 = delivered to ntfy).
cd "$(dirname "$0")/.." || exit 1
TOPIC=$(grep -E '^NTFY_TOPIC=' .env | cut -d= -f2); SERVER=$(grep -E '^NTFY_SERVER=' .env | cut -d= -f2); SERVER=${SERVER:-https://ntfy.sh}
curl -s -m 15 -o /dev/null -w "ntfy publish to $SERVER/$TOPIC -> HTTP %{http_code}\n" -H "Title: Khan Properties test" -d "Test notification from the lettings site" "$SERVER/$TOPIC"
