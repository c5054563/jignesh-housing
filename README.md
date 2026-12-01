# Khan Properties Sheffield: lettings website

Node.js (Express) + SQLite (better-sqlite3). Server-rendered pages, vanilla JS, self-hosted fonts and Leaflet.

## Layout
- `server.js`: app, API, admin auth, notifications. `views.js`: HTML templates. `seed.js`: the 7 listings (edit text here).
- `public/`: CSS/JS/fonts/Leaflet; `public/img/<listing>/NN.webp` (1600px) + `NN_t.webp` (640px thumbs) + `cover.jpg`.
- `scripts/process_images.py`: regenerates the web images from `/workspace/khan/raw` (cover = first in each list).
- `data/site.db`: conversations, messages, listing status. `data/new_messages.log`: one JSON line per tenant message.
- `.env`: config (port, WhatsApp number, ntfy topic, session secret). `ADMIN_PASSWORD.txt`: admin password.
- `PUBLIC_URL.txt`: current public tunnel URL. `logs/`: server + tunnel logs.

## Run
    bash scripts/start-all.sh       # start server + tunnel in the background (supervised, auto-restart)
    bash scripts/stop-all.sh        # stop everything
    bash scripts/restart-server.sh  # restart only the Node server (public URL stays the same)
    bash scripts/e2e-test.sh        # end-to-end test through the public URL (cleans up after itself)
    bash scripts/test-ntfy.sh       # send a test push to the ntfy topic

## Set the WhatsApp number
Edit `.env` and set `WHATSAPP_NUMBER` in international format, digits only (UK 07700 900123 -> `447700900123`).
Optionally set `PHONE_DISPLAY=07700 900123` for how it's shown. The server reloads `.env` automatically
within a few seconds. To force it, run `bash scripts/restart-server.sh`. While the number is empty, the WhatsApp buttons and phone line are hidden.

## Admin (Messenger-style inbox)
`<PUBLIC_URL>/admin`. The password is in `ADMIN_PASSWORD.txt` (read on every login).
- Desktop: two panes, with conversations on the left (property photo, tenant initials, online dot, preview, unread badge,
  "Viewing" tag) and the chat on the right. Phone: one pane with a back button.
- Live updates over a server-sent event stream: messages, typing in both directions, sent/delivered/seen ticks and presence.
  Sound, a browser notification and an unread count in the tab title. Enter sends; Shift+Enter adds a new line.
- The info button shows the tenant's email and phone (call or WhatsApp), copies their private link, or deletes the chat.
- `/admin?c=<id>` opens one conversation directly (works through sign-in). Notification emails use this link.
- Properties tab: mark each listing Available / Let agreed / Hidden.

## Live stream note (Cloudflare quick tunnel)
Quick tunnels hold streamed GET responses until they finish, so EventSource never receives events. The stream endpoints
(`/api/conversations/<token>/stream`, `/api/admin/stream`) also accept POST. The browser reads them with `fetch()`,
which streams through the tunnel; the client reconnects automatically and resyncs every 30s as a safety net.

## Request viewing
Every listing has an OpenRent-style form:
- name, email and phone, remembered in localStorage and shown as "From (edit)" and "My number (edit)"
- availability (max 200 characters)
- a message, prefilled from the tenant's last enquiry, with a "Remove previous enquiry message" button

`POST /api/viewing-requests` starts a conversation, or continues one for the same tenant and property. It adds a
"Viewing request" card showing the availability in the chat and the inbox, and alerts the landlord. The tenant goes to
their private chat and gets a confirmation email with the link.

## Email (Gmail SMTP)
- Sent from jiggytalluri@gmail.com via smtp.gmail.com:587 (STARTTLS). The password comes ONLY from the environment
  variable `GMAIL_APP_PASSWORD`; it is never written to disk or logs. Spaces are ignored, since Google shows app
  passwords in groups of four. If the variable isn't set, email is skipped quietly.
- Landlord alerts go to `LANDLORD_NOTIFY_EMAIL` in `.env`: every tenant message and viewing request, with an
  "Open chat" button that opens `/admin?c=<id>`. Reply-To is the tenant, so pressing Reply emails them directly.
- Tenants get every landlord reply and a viewing-request confirmation, with a button to their `/chat/<token>`.
- At most one email per conversation and recipient every 2 minutes. Messages in between are batched. Test addresses
  (example.com, .test, .invalid) are never emailed.
- If Gmail rejects the password (535), email pauses. A short non-reversible tag goes in `data/email_rejected.json`, so
  the same bad value is never retried, even after restarts.
- It needs a Google **App Password**: Google Account → Security → 2-Step Verification → App passwords. That's 16
  letters, not the normal account password. When a new value is available, run this from a fresh shell that has it:
  `bash -lc 'cd /workspace/khan/site && bash scripts/email-reload.sh'`. The script restarts only the server, never the
  tunnel, and sends one test email. `node scripts/email-status.js` shows the status without printing the password.

## Other notifications
- ntfy: every tenant message goes to `NTFY_SERVER/NTFY_TOPIC`. Failed pushes are queued in `data/ntfy_pending.jsonl` and
  retried every 2 minutes for 24h. Note: this box's network currently blocks ntfy.sh.
- `data/new_messages.log`: JSON lines (ts, event, conversation_id, property, tenant details, message, viewing
  availability, admin_url).

## Tests
`node scripts/e2e-test.js` uses real browsers through the public URL. It covers the form, chat, admin, live typing,
receipts and screenshots in `shots/`, then deletes only its own `e2e-*@example.com` data.

## Notes
- Restart only the server (keeps the tunnel and URL): `bash scripts/restart-server.sh`.
- Maps show an approximate circle, not the exact address. Flat numbers / house numbers are not published.
- No cron/systemd on this box: after a box reboot run `bash scripts/start-all.sh` again (the quick-tunnel URL will change).

## Deploy on Render (free plan)
`render.yaml` defines the web service `jignesh-housing` (free plan, Node 22, `npm ci`, `node server.js`, health check `/healthz`).
On Render there is no `.env` or `ADMIN_PASSWORD.txt`: set these in the Render dashboard (Environment):
`ADMIN_PASSWORD` (required for /admin), and optionally `WHATSAPP_NUMBER`, `PHONE_DISPLAY`, `LANDLORD_NOTIFY_EMAIL`,
`NTFY_TOPIC`, `GMAIL_APP_PASSWORD`. Environment variables override `.env`. The server binds `0.0.0.0` when `RENDER` is set
(Render sets it automatically) and uses Render's `PORT`. Email links use `RENDER_EXTERNAL_URL` (or `PUBLIC_URL`).
Free plan limits: the service sleeps after 15 minutes without visitors (about a minute to wake), and the SQLite database
(`data/site.db`: chats, messages, listing status) is wiped on every sleep, restart or deploy. The 7 listings and photos
are re-created from `seed.js` on every start.
