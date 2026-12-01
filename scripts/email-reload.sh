#!/usr/bin/env bash
# Run this from a FRESH shell after GMAIL_APP_PASSWORD has been (re)set, e.g.:
#   bash -lc 'cd /workspace/khan/site && bash scripts/email-reload.sh'
# - checks the variable is present (never prints it; spaces are ignored, as Gmail shows app passwords in groups of 4)
# - if it's the same value Gmail already rejected: does nothing (no restart, no login attempt)
# - otherwise restarts ONLY the server from this shell (tunnel and public URL untouched) so it inherits the new value,
#   then sends ONE test email to the landlord notify address and reports whether Gmail accepted it.
cd "$(dirname "$0")/.." || exit 1
if [ -z "${GMAIL_APP_PASSWORD:-}" ]; then echo "GMAIL_APP_PASSWORD is not set in this shell: nothing to do (email stays off)."; exit 3; fi
node scripts/email-status.js; st=$?
if [ "$st" = 4 ]; then echo "Same value Gmail already rejected (535): not restarting and not retrying. Provide a new 16-letter Gmail app password."; exit 4; fi
bash scripts/restart-server.sh
node scripts/send-test-email.js
