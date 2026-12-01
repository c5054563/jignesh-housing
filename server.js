'use strict';
// Khan Properties Sheffield - lettings site (Express + SQLite)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const views = require('./views');
const emailer = require('./email');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- config (.env, auto-reloaded) ----------
const ENV_FILE = path.join(ROOT, '.env');
let config = {};
function loadConfig() {
  const c = {};
  try {
    for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) c[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch (e) { if (e.code !== 'ENOENT') console.error('Could not read .env', e.message); }
  // Environment variables (e.g. set in the Render dashboard) take priority over .env
  for (const k of ['PORT', 'WHATSAPP_NUMBER', 'PHONE_DISPLAY', 'LANDLORD_NOTIFY_EMAIL', 'NTFY_TOPIC', 'NTFY_SERVER', 'PUBLIC_URL', 'HOST']) {
    if (process.env[k]) c[k] = process.env[k];
  }
  c.PORT = parseInt(c.PORT || '8787', 10);
  c.HOST = c.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
  c.WHATSAPP_NUMBER = (c.WHATSAPP_NUMBER || '').replace(/[^0-9]/g, '');
  c.PHONE_DISPLAY = c.PHONE_DISPLAY || (c.WHATSAPP_NUMBER ? '+' + c.WHATSAPP_NUMBER : '');
  c.NTFY_SERVER = (c.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
  config = c;
}
loadConfig();
fs.watchFile(ENV_FILE, { interval: 3000 }, () => { loadConfig(); console.log(new Date().toISOString(), 'config reloaded; whatsapp', config.WHATSAPP_NUMBER ? 'ON' : 'OFF'); });

// Admin password: ADMIN_PASSWORD.txt if present, otherwise the ADMIN_PASSWORD environment variable.
function adminPassword() {
  try { const v = fs.readFileSync(path.join(ROOT, 'ADMIN_PASSWORD.txt'), 'utf8').trim(); if (v) return v; } catch {}
  const v = (process.env.ADMIN_PASSWORD || '').trim();
  if (!v) throw new Error('ADMIN_PASSWORD is not set');
  return v;
}
// Public base URL used in email links: PUBLIC_URL env/.env, Render's RENDER_EXTERNAL_URL, or PUBLIC_URL.txt (tunnel).
function publicUrl() {
  const v = config.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (v) return v.replace(/\/$/, '');
  try { return fs.readFileSync(path.join(ROOT, 'PUBLIC_URL.txt'), 'utf8').trim(); } catch { return ''; }
}
const site = () => ({
  brand: 'Khan Properties Sheffield',
  contactName: 'Jignesh Talluri',
  email: 'jiggytalluri@gmail.com',
  whatsapp: config.WHATSAPP_NUMBER,
  phoneDisplay: config.PHONE_DISPLAY,
});

// ---------- database ----------
const db = new Database(path.join(DATA_DIR, 'site.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS properties (
  slug TEXT PRIMARY KEY, sort INTEGER, data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available', updated_at TEXT
);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT UNIQUE NOT NULL,
  property_slug TEXT NOT NULL REFERENCES properties(slug),
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  unread_admin INTEGER NOT NULL DEFAULT 0, unread_tenant INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('tenant','landlord')),
  body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
`);

// migrations: delivery/seen receipts + presence
{
  const cols = db.prepare('PRAGMA table_info(conversations)').all().map(c => c.name);
  for (const [c, def] of [['tenant_delivered_id', 'INTEGER NOT NULL DEFAULT 0'], ['tenant_seen_id', 'INTEGER NOT NULL DEFAULT 0'], ['tenant_seen_at', 'TEXT'],
    ['admin_delivered_id', 'INTEGER NOT NULL DEFAULT 0'], ['admin_seen_id', 'INTEGER NOT NULL DEFAULT 0'], ['admin_seen_at', 'TEXT'], ['tenant_last_active', 'TEXT']]) {
    if (!cols.includes(c)) db.exec(`ALTER TABLE conversations ADD COLUMN ${c} ${def}`);
  }
  for (const [c, def] of [['viewing_availability', 'TEXT'], ['viewing_requested_at', 'TEXT']]) if (!cols.includes(c)) db.exec(`ALTER TABLE conversations ADD COLUMN ${c} ${def}`);
  const mcols = db.prepare('PRAGMA table_info(messages)').all().map(c => c.name);
  if (!mcols.includes('kind')) db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'message'");
  if (!mcols.includes('meta')) db.exec('ALTER TABLE messages ADD COLUMN meta TEXT');
  db.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
}
const seed = require('./seed');
const upsert = db.prepare(`INSERT INTO properties (slug, sort, data, status, updated_at) VALUES (@slug, @sort, @data, 'available', @now)
  ON CONFLICT(slug) DO UPDATE SET sort=excluded.sort, data=excluded.data`);
db.transaction(() => { for (const p of seed) upsert.run({ slug: p.slug, sort: p.sort, data: JSON.stringify(p), now: new Date().toISOString() }); })();

const STATUSES = ['available', 'let', 'hidden'];
function rowToProp(r) { if (!r) return null; return { ...JSON.parse(r.data), status: r.status }; }
const allProps = (includeHidden) => db.prepare('SELECT * FROM properties ORDER BY sort').all().map(rowToProp).filter(p => includeHidden || p.status !== 'hidden');
const getProp = (slug) => rowToProp(db.prepare('SELECT * FROM properties WHERE slug=?').get(slug));

// ---------- helpers ----------
const now = () => new Date().toISOString();
const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
const clientIp = (req) => req.headers['cf-connecting-ip'] || req.ip;
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const t = Date.now(); const b = buckets.get(key) || [];
  const recent = b.filter(x => t - x < windowMs);
  if (recent.length >= max) { buckets.set(key, recent); return false; }
  recent.push(t); buckets.set(key, recent); return true;
}
setInterval(() => { const t = Date.now(); for (const [k, v] of buckets) if (!v.some(x => t - x < 3600e3)) buckets.delete(k); }, 600e3).unref();
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const isEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s);
function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${req.protocol}://${host}`;
}

// ---------- notifications ----------
const LOG_FILE = path.join(DATA_DIR, 'new_messages.log');
async function notifyLandlord({ conv, prop, body, isNew, msg }) {
  const pub = publicUrl();
  const adminUrl = (pub || '') + '/admin?c=' + conv.id;
  const entry = {
    ts: now(), event: msg && msg.kind === 'viewing' ? 'viewing_request' : isNew ? 'new_conversation' : 'tenant_message', conversation_id: conv.id,
    ...(msg && msg.kind === 'viewing' ? { viewing_availability: msg.meta.availability } : {}),
    property_slug: prop.slug, property_title: prop.title, tenant_name: conv.name, tenant_email: conv.email,
    tenant_phone: conv.phone || null, message: body, admin_url: adminUrl,
  };
  try { fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n'); } catch (e) { console.error('log write failed', e.message); }
  if (msg && pub && !emailer.isTestAddress(conv.email)) emailer.enqueue({
    key: `landlord:${conv.id}`, msg: { ...msg, isFirst: isNew },
    build: (msgs) => {
      const c = db.prepare('SELECT * FROM conversations WHERE id=?').get(conv.id); if (!c) return null;
      return emailer.buildLandlordEmail({ conv: c, prop: getProp(c.property_slug), msgs, adminUrl: `${publicUrl()}/admin?c=${c.id}` });
    },
  });
  if (!config.NTFY_TOPIC) return { ok: false, status: 0 };
  const payload = {
    topic: config.NTFY_TOPIC,
    title: (msg && msg.kind === 'viewing' ? 'Viewing request: ' : isNew ? 'New enquiry: ' : 'New message: ') + prop.title,
    message: `${conv.name}: ${msg && msg.kind === 'viewing' ? `[Available: ${msg.meta.availability}] ` : ''}${body.length > 300 ? body.slice(0, 300) + '…' : body}`,
    tags: ['house'], priority: isNew ? 4 : 3,
    ...(pub ? { click: adminUrl } : {}),
  };
  const r = await ntfyPublish(payload);
  if (!r.ok) queueNtfy(payload, conv.id);
  return r;
}
async function ntfyPublish(payload) {
  try {
    const r = await fetch(config.NTFY_SERVER + '/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, topic: config.NTFY_TOPIC }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.error(now(), 'ntfy publish failed', r.status);
    return { ok: r.ok, status: r.status };
  } catch (e) { console.error(now(), 'ntfy error', e.message, e.cause ? e.cause.code || e.cause.message : ''); return { ok: false, status: 0 }; }
}
// Failed pushes are queued in data/ntfy_pending.jsonl and retried every 2 minutes (kept for 24h).
const PENDING = path.join(DATA_DIR, 'ntfy_pending.jsonl');
function queueNtfy(payload, convId) {
  if (convId && !convById(convId)) return; // conversation was deleted meanwhile
  try { fs.appendFileSync(PENDING, JSON.stringify({ queued_at: Date.now(), conv_id: convId || null, payload }) + '\n'); } catch {}
}
const readPending = () => (fs.existsSync(PENDING) ? fs.readFileSync(PENDING, 'utf8').split('\n').filter(Boolean) : []);
const keepPending = (line) => { try { const x = JSON.parse(line); return Date.now() - x.queued_at < 864e5 && (!x.conv_id || !!convById(x.conv_id)); } catch { return false; } };
function writePending(lines) { if (lines.length) fs.writeFileSync(PENDING, lines.join('\n') + '\n'); else if (fs.existsSync(PENDING)) fs.unlinkSync(PENDING); }
let retrying = false;
async function retryNtfy() {
  if (retrying || !fs.existsSync(PENDING)) return;
  retrying = true;
  try {
    const sent = new Set();
    for (const line of readPending().filter(keepPending)) { if (!(await ntfyPublish(JSON.parse(line).payload)).ok) break; sent.add(line); }
    // re-read so lines added or removed while we were publishing are respected
    writePending(readPending().filter(l => !sent.has(l) && keepPending(l)));
  } catch (e) { console.error('ntfy retry error', e.message); }
  retrying = false;
}
setInterval(retryNtfy, 120e3).unref();

// ---------- app ----------
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: https://*.tile.openstreetmap.org https://tile.openstreetmap.org",
    "style-src 'self' 'unsafe-inline'", "script-src 'self'", "connect-src 'self' https://api.postcodes.io",
    "font-src 'self'", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'",
  ].join('; '));
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(cookieParser());
app.use(express.static(path.join(ROOT, 'public'), {
  maxAge: '7d',
  setHeaders: (res, p) => { if (/\.(css|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=300'); },
}));
app.get('/healthz', (req, res) => res.json({ ok: true }));

// ----- admin auth -----
const SESSION_COOKIE = 'kp_admin';
const SESSION_DAYS = 30;
function isAdmin(req) {
  const t = req.cookies[SESSION_COOKIE];
  if (!t) return false;
  const row = db.prepare('SELECT * FROM sessions WHERE token=?').get(crypto.createHash('sha256').update(t).digest('hex'));
  return !!row && row.expires_at > Date.now();
}
function requireAdminApi(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'Not signed in' });
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'kp') return res.status(403).json({ error: 'Bad request' });
  next();
}
app.post('/admin/login', (req, res) => {
  const ip = clientIp(req);
  if (!rateLimit('login:' + ip, 10, 15 * 60e3)) return res.status(429).send(views.adminLogin(site(), 'Too many attempts. Please wait 15 minutes and try again.', req.body.c));
  const given = crypto.createHash('sha256').update(String(req.body.password || '')).digest();
  let pw; try { pw = adminPassword(); } catch { return res.status(503).send(views.adminLogin(site(), 'Admin sign-in is not set up yet (ADMIN_PASSWORD missing).', req.body.c)); }
  const real = crypto.createHash('sha256').update(pw).digest();
  if (!crypto.timingSafeEqual(given, real)) return res.status(401).send(views.adminLogin(site(), 'That password is not correct.', req.body.c));
  const t = token(32);
  db.prepare('INSERT INTO sessions (token, expires_at) VALUES (?, ?)').run(crypto.createHash('sha256').update(t).digest('hex'), Date.now() + SESSION_DAYS * 864e5);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  res.cookie(SESSION_COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: SESSION_DAYS * 864e5, path: '/' });
  const cid = parseInt(req.body.c, 10);
  res.redirect(303, cid > 0 ? '/admin?c=' + cid : '/admin');
});
app.post('/admin/logout', (req, res) => {
  const t = req.cookies[SESSION_COOKIE];
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(crypto.createHash('sha256').update(t).digest('hex'));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.redirect(303, '/admin');
});
app.get('/admin', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!isAdmin(req)) return res.send(views.adminLogin(site(), null, req.query.c));
  res.send(views.adminApp(site(), { ntfyTopic: config.NTFY_TOPIC, ntfyServer: config.NTFY_SERVER }));
});

// ----- public pages -----
app.get('/', (req, res) => res.send(views.home(site(), allProps(false))));
app.get('/property/:slug', (req, res, next) => {
  const p = getProp(req.params.slug);
  if (!p || p.status === 'hidden') return next();
  const others = allProps(false).filter(o => o.slug !== p.slug && o.status === 'available').slice(0, 3);
  res.send(views.listing(site(), p, others, baseUrl(req)));
});
app.get('/chat/:token', (req, res, next) => {
  const c = db.prepare('SELECT * FROM conversations WHERE token=?').get(req.params.token);
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Cache-Control', 'no-store');
  if (!c) return res.status(404).send(views.notFound(site(), 'This conversation link is not valid, or the conversation was removed.'));
  res.send(views.chat(site(), getProp(c.property_slug), c));
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /admin\nDisallow: /chat/\nDisallow: /api/\n'));

// ----- real-time messaging (Server-Sent Events) -----
const bus = { tenants: new Map(), admins: new Set() };
let adminLastActive = (db.prepare("SELECT v FROM kv WHERE k='admin_last_active'").get() || {}).v || null;
const typingState = new Map(); // `${convId}:${from}` -> timeout
function sseWrite(res, event, data) { try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch {} }
function toTenant(convId, event, data) { for (const r of bus.tenants.get(convId) || []) sseWrite(r, event, data); }
function toAdmins(event, data) { for (const r of bus.admins) sseWrite(r, event, data); }
const tenantOnline = (id) => (bus.tenants.get(id) || new Set()).size > 0;
const adminOnline = () => bus.admins.size > 0;
setInterval(() => { for (const set of bus.tenants.values()) for (const r of set) { try { r.write(': ping\n\n'); } catch {} } for (const r of bus.admins) { try { r.write(': ping\n\n'); } catch {} } }, 20000).unref();
function openStream(req, res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write(`retry: 3000\n: ${' '.repeat(2048)}\n\n`); // padding defeats proxy buffering
  req.socket.setKeepAlive(true); req.socket.setNoDelay(true); req.socket.setTimeout(0);
}
const convById = (id) => db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
const maxMsgId = (convId, sender) => (db.prepare('SELECT MAX(id) m FROM messages WHERE conversation_id=? AND sender=?').get(convId, sender).m || 0);
function receipts(cOrId) {
  const c = convById(typeof cOrId === 'object' ? cOrId.id : cOrId);
  if (!c) return null;
  return {
    conversation_id: c.id,
    tenant_delivered_id: c.tenant_delivered_id, tenant_seen_id: c.tenant_seen_id, tenant_seen_at: c.tenant_seen_at,
    admin_delivered_id: c.admin_delivered_id, admin_seen_id: c.admin_seen_id, admin_seen_at: c.admin_seen_at,
  };
}
function presence(id) {
  const c = convById(id) || { id };
  return { conversation_id: c.id, tenant_online: tenantOnline(c.id), tenant_last_active: c.tenant_last_active || null, admin_online: adminOnline(), admin_last_active: adminLastActive };
}
function broadcastReceipts(convId) { const r = receipts(convId); if (!r) return; toTenant(convId, 'receipt', r); toAdmins('receipt', r); }
// side = who is receiving ('tenant' | 'admin'); marks the other party's messages delivered/seen
function markDelivered(convId, side) {
  const upTo = maxMsgId(convId, side === 'tenant' ? 'landlord' : 'tenant');
  const col = side === 'tenant' ? 'tenant_delivered_id' : 'admin_delivered_id';
  return db.prepare(`UPDATE conversations SET ${col}=? WHERE id=? AND ${col}<?`).run(upTo, convId, upTo).changes > 0;
}
function markSeen(convId, side, upToReq) {
  const max = maxMsgId(convId, side === 'tenant' ? 'landlord' : 'tenant');
  const upTo = Math.min(max, parseInt(upToReq, 10) || max);
  const p = side === 'tenant' ? 'tenant' : 'admin';
  return db.prepare(`UPDATE conversations SET ${p}_seen_id=?, ${p}_seen_at=?, ${p}_delivered_id=MAX(${p}_delivered_id, ?) WHERE id=? AND ${p}_seen_id<?`).run(upTo, now(), upTo, convId, upTo).changes > 0;
}
function setTyping(convId, from, typing) {
  const key = `${convId}:${from}`;
  const had = typingState.has(key);
  clearTimeout(typingState.get(key)); typingState.delete(key);
  if (typing) typingState.set(key, setTimeout(() => { typingState.delete(key); emitTyping(convId, from, false); }, 6000));
  if (typing || had) emitTyping(convId, from, typing);
}
function emitTyping(convId, from, typing) {
  const d = { conversation_id: convId, from, typing };
  if (from === 'tenant') toAdmins('typing', d); else toTenant(convId, 'typing', d);
}
const SUMMARY_SQL = `SELECT c.id, c.property_slug, c.name, c.email, c.phone, c.created_at, c.updated_at, c.tenant_last_active, c.viewing_availability, c.viewing_requested_at,
    c.tenant_delivered_id, c.tenant_seen_id, c.admin_delivered_id, c.admin_seen_id,
    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id AND m.sender='tenant' AND m.id>c.admin_seen_id) AS unread_admin,
    (SELECT body FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_body,
    (SELECT sender FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_sender,
    (SELECT kind FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_kind,
    (SELECT id FROM messages m WHERE m.conversation_id=c.id ORDER BY id DESC LIMIT 1) AS last_id
  FROM conversations c`;
function summary(convId) { const s = db.prepare(SUMMARY_SQL + ' WHERE c.id=?').get(convId); if (s) s.tenant_online = tenantOnline(s.id); return s; }
const tenantUnread = (c) => db.prepare("SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND sender='landlord' AND id>?").get(c.id, c.tenant_seen_id).n;

function addMessage(c, sender, body, kind = 'message', meta = null) {
  const ts = now();
  const info = db.prepare('INSERT INTO messages (conversation_id, sender, body, created_at, kind, meta) VALUES (?, ?, ?, ?, ?, ?)').run(c.id, sender, body, ts, kind, meta ? JSON.stringify(meta) : null);
  db.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(ts, c.id);
  const msg = { id: Number(info.lastInsertRowid), sender, body, created_at: ts, kind, meta };
  setTyping(c.id, sender === 'tenant' ? 'tenant' : 'landlord', false);
  if (sender === 'tenant' && adminOnline()) markDelivered(c.id, 'admin');
  if (sender === 'landlord' && tenantOnline(c.id)) markDelivered(c.id, 'tenant');
  toTenant(c.id, 'message', { conversation_id: c.id, message: msg });
  toAdmins('message', { conversation_id: c.id, message: msg, summary: summary(c.id) });
  broadcastReceipts(c.id);
  return msg;
}
function emailTenant(c, msg) {
  if (!publicUrl() || emailer.isTestAddress(c.email)) return;
  emailer.enqueue({
    key: `tenant:${c.id}`, msg,
    build: (msgs) => {
      const conv = convById(c.id); if (!conv) return null;
      return emailer.buildTenantEmail({ conv, prop: getProp(conv.property_slug), msgs, chatUrl: `${publicUrl()}/chat/${conv.token}` });
    },
  });
}

// ----- public API -----
app.get('/api/properties', (req, res) => res.json(allProps(false).map(p => ({ slug: p.slug, title: p.title, price: p.price, status: p.status, postcode: p.postcode }))));

function convPayload(c, after) {
  const msgs = db.prepare('SELECT id, sender, body, created_at, kind, meta FROM messages WHERE conversation_id=? AND id>? ORDER BY id').all(c.id, after || 0)
    .map(m => ({ ...m, meta: m.meta ? JSON.parse(m.meta) : null }));
  return { viewing_availability: c.viewing_availability, viewing_requested_at: c.viewing_requested_at, id: c.id, name: c.name, property_slug: c.property_slug, created_at: c.created_at, messages: msgs, receipts: receipts(c), presence: presence(c.id) };
}
const getConvByToken = (t) => db.prepare('SELECT * FROM conversations WHERE token=?').get(String(t || ''));
app.post('/api/conversations', async (req, res) => {
  const ip = clientIp(req);
  if (req.body.website) return res.status(400).json({ error: 'Bad request' }); // honeypot
  if (!rateLimit('newconv:' + ip, 6, 60 * 60e3)) return res.status(429).json({ error: 'Too many new conversations from your connection. Please try again later, or email us.' });
  const prop = getProp(clean(req.body.property, 80));
  if (!prop || prop.status === 'hidden') return res.status(404).json({ error: 'Listing not found' });
  const name = clean(req.body.name, 80), email = clean(req.body.email, 160).toLowerCase(), phone = clean(req.body.phone, 30), body = clean(req.body.message, 4000);
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (!isEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (phone && !/^[0-9+()\-\s]{6,30}$/.test(phone)) return res.status(400).json({ error: 'Please enter a valid phone number (or leave it empty).' });
  if (body.length < 2) return res.status(400).json({ error: 'Please write a message.' });
  const t = token(24), ts = now();
  const info = db.prepare('INSERT INTO conversations (token, property_slug, name, email, phone, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(t, prop.slug, name, email, phone || null, ts, ts);
  const conv = convById(info.lastInsertRowid);
  const msg = addMessage(conv, 'tenant', body);
  const n = await Promise.race([notifyLandlord({ conv, prop, body, isNew: true, msg }), new Promise(r => setTimeout(() => r({ status: 'pending' }), 2500))]);
  res.status(201).json({ token: t, url: `${baseUrl(req)}/chat/${t}`, path: `/chat/${t}`, ntfy: n.status });
});
app.post('/api/viewing-requests', async (req, res) => {
  const ip = clientIp(req);
  if (req.body.website) return res.status(400).json({ error: 'Bad request' });
  if (!rateLimit('viewing:' + ip, 10, 60 * 60e3)) return res.status(429).json({ error: 'Too many requests from your connection. Please try again later, or email us.' });
  const prop = getProp(clean(req.body.property, 80));
  if (!prop || prop.status === 'hidden') return res.status(404).json({ error: 'Listing not found' });
  const name = clean(req.body.name, 80), email = clean(req.body.email, 160).toLowerCase(), phone = clean(req.body.phone, 30);
  if (String(req.body.availability || '').trim().length > 200) return res.status(400).json({ error: 'Please keep your availability to 200 characters or fewer.', field: 'availability' });
  const availability = clean(req.body.availability, 200).replace(/\s+/g, ' ');
  let body = clean(req.body.message, 4000);
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.', field: 'name' });
  if (!isEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.', field: 'email' });
  if (!/^[0-9+()\-\s]{6,30}$/.test(phone)) return res.status(400).json({ error: 'Please enter a valid phone number so the landlord can arrange the viewing.', field: 'phone' });
  if (availability.length < 2) return res.status(400).json({ error: 'Please tell the landlord when you are available for viewings.', field: 'availability' });
  if (!body) body = `I'd like to arrange a viewing of ${prop.title}.`;
  let conv = null;
  const existing = req.body.token ? getConvByToken(req.body.token) : null;
  if (existing && existing.property_slug === prop.slug && existing.email === email) conv = existing;
  const isNew = !conv, ts = now();
  if (isNew) {
    const info = db.prepare('INSERT INTO conversations (token, property_slug, name, email, phone, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(token(24), prop.slug, name, email, phone, ts, ts);
    conv = convById(info.lastInsertRowid);
  } else {
    db.prepare('UPDATE conversations SET name=?, phone=? WHERE id=?').run(name, phone, conv.id);
  }
  db.prepare('UPDATE conversations SET viewing_availability=?, viewing_requested_at=? WHERE id=?').run(availability, ts, conv.id);
  conv = convById(conv.id);
  const msg = addMessage(conv, 'tenant', body, 'viewing', { availability });
  const n = await Promise.race([notifyLandlord({ conv, prop, body, isNew, msg }), new Promise(r => setTimeout(() => r({ status: 'pending' }), 2500))]);
  emailTenant(conv, { ...msg, confirm: true });
  res.status(201).json({ token: conv.token, path: `/chat/${conv.token}`, url: `${baseUrl(req)}/chat/${conv.token}`, continued: !isNew, ntfy: n.status, email: emailer.enabled() && !emailer.isTestAddress(email) });
});
app.get('/api/conversations/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const c = getConvByToken(req.params.token);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const p = getProp(c.property_slug);
  res.json({ ...convPayload(c, parseInt(req.query.after, 10) || 0), unread: tenantUnread(c), property_title: p ? p.title : '', admin_typing: typingState.has(`${c.id}:landlord`) });
});
// Streams accept GET (EventSource) and POST (fetch). Cloudflare quick tunnels buffer streamed GET responses until they end,
// so the browser client uses POST, which the edge forwards incrementally.
function tenantStream(req, res) {
  const c = getConvByToken(req.params.token);
  if (!c) return res.status(404).end();
  openStream(req, res);
  const set = bus.tenants.get(c.id) || new Set(); const wasOnline = set.size > 0;
  set.add(res); bus.tenants.set(c.id, set);
  if (markDelivered(c.id, 'tenant')) broadcastReceipts(c.id);
  sseWrite(res, 'hello', { receipts: receipts(c), presence: presence(c.id), admin_typing: typingState.has(`${c.id}:landlord`) });
  if (!wasOnline) toAdmins('presence', presence(c.id));
  res.on('close', () => {
    set.delete(res);
    if (!set.size) {
      bus.tenants.delete(c.id);
      db.prepare('UPDATE conversations SET tenant_last_active=? WHERE id=?').run(now(), c.id);
      setTyping(c.id, 'tenant', false);
      toAdmins('presence', presence(c.id));
    }
  });
}
app.route('/api/conversations/:token/stream').get(tenantStream).post(tenantStream);
app.post('/api/conversations/:token/messages', async (req, res) => {
  const c = getConvByToken(req.params.token);
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (!rateLimit('msg:' + clientIp(req), 30, 10 * 60e3)) return res.status(429).json({ error: 'You are sending messages too quickly. Please wait a few minutes.' });
  const body = clean(req.body.message, 4000);
  if (body.length < 1) return res.status(400).json({ error: 'Message is empty.' });
  const msg = addMessage(c, 'tenant', body);
  // don't make the tenant wait on the push service (the message is already live in the admin inbox)
  const n = await Promise.race([notifyLandlord({ conv: c, prop: getProp(c.property_slug), body, isNew: false, msg }), new Promise(r => setTimeout(() => r({ status: 'pending' }), 1500))]);
  res.status(201).json({ ...msg, receipts: receipts(c), ntfy: n.status });
});
app.post('/api/conversations/:token/typing', (req, res) => {
  const c = getConvByToken(req.params.token);
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (!rateLimit('typing:' + clientIp(req), 120, 60e3)) return res.status(429).json({ error: 'slow down' });
  setTyping(c.id, 'tenant', !!req.body.typing);
  res.status(204).end();
});
app.post('/api/conversations/:token/seen', (req, res) => {
  const c = getConvByToken(req.params.token);
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (markSeen(c.id, 'tenant', req.body.upTo)) broadcastReceipts(c.id);
  res.json(receipts(c));
});

// ----- admin API -----
app.get('/api/admin/inbox', requireAdminApi, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const convs = db.prepare(SUMMARY_SQL + ' ORDER BY c.updated_at DESC').all().map(s => ({ ...s, tenant_online: tenantOnline(s.id) }));
  const props = allProps(true).map(p => ({ slug: p.slug, title: p.title, priceLabel: p.priceLabel, postcode: p.postcodeLabel || p.postcode, status: p.status, cover: p.photos[0] ? p.photos[0].thumb : p.placeholder }));
  const typing = [...typingState.keys()].filter(k => k.endsWith(':tenant')).map(k => parseInt(k, 10));
  res.json({ properties: props, conversations: convs, totalUnread: convs.reduce((a, c) => a + c.unread_admin, 0), email: emailer.enabled(), emailStatus: emailer.status(), typing });
});
function adminStream(req, res) {
  if (!isAdmin(req)) return res.status(401).end();
  if (req.method === 'POST' && req.get('X-Requested-With') !== 'kp') return res.status(403).end();
  openStream(req, res);
  const wasOnline = adminOnline();
  bus.admins.add(res);
  for (const { id } of db.prepare('SELECT id FROM conversations').all()) if (markDelivered(id, 'admin')) broadcastReceipts(id);
  const typing = [...typingState.keys()].filter(k => k.endsWith(':tenant')).map(k => parseInt(k, 10));
  sseWrite(res, 'hello', { typing, email: emailer.enabled() });
  if (!wasOnline) for (const id of bus.tenants.keys()) toTenant(id, 'presence', presence(id));
  res.on('close', () => {
    bus.admins.delete(res);
    if (!adminOnline()) {
      adminLastActive = now();
      db.prepare("INSERT INTO kv (k, v) VALUES ('admin_last_active', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(adminLastActive);
      for (const key of [...typingState.keys()].filter(k => k.endsWith(':landlord'))) setTyping(parseInt(key, 10), 'landlord', false);
      for (const id of bus.tenants.keys()) toTenant(id, 'presence', presence(id));
    }
  });
}
app.route('/api/admin/stream').get(adminStream).post(adminStream);
app.get('/api/admin/conversations/:id', requireAdminApi, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const c = convById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  res.json({ ...convPayload(c, parseInt(req.query.after, 10) || 0), email: c.email, phone: c.phone, token: c.token, tenant_typing: typingState.has(`${c.id}:tenant`) });
});
app.post('/api/admin/conversations/:id/messages', requireAdminApi, (req, res) => {
  const c = convById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const body = clean(req.body.message, 4000);
  if (!body) return res.status(400).json({ error: 'Message is empty.' });
  markSeen(c.id, 'admin'); // replying means the landlord has read the thread
  const msg = addMessage(c, 'landlord', body);
  emailTenant(c, msg);
  toAdmins('summary', summary(c.id));
  res.status(201).json({ ...msg, receipts: receipts(c) });
});
app.post('/api/admin/conversations/:id/typing', requireAdminApi, (req, res) => {
  const c = convById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  setTyping(c.id, 'landlord', !!req.body.typing);
  res.status(204).end();
});
app.post('/api/admin/conversations/:id/seen', requireAdminApi, (req, res) => {
  const c = convById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  if (markSeen(c.id, 'admin', req.body.upTo)) { broadcastReceipts(c.id); toAdmins('summary', summary(c.id)); }
  res.json(receipts(c.id));
});
app.delete('/api/admin/conversations/:id', requireAdminApi, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const r = db.prepare('DELETE FROM conversations WHERE id=?').run(id);
  try { writePending(readPending().filter(keepPending)); } catch {}
  for (const s of bus.tenants.get(id) || []) { sseWrite(s, 'deleted', { conversation_id: id }); try { s.end(); } catch {} }
  toAdmins('deleted', { conversation_id: id });
  res.json({ deleted: r.changes });
});
app.post('/api/admin/properties/:slug/status', requireAdminApi, (req, res) => {
  const status = String(req.body.status || '');
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const r = db.prepare('UPDATE properties SET status=?, updated_at=? WHERE slug=?').run(status, now(), req.params.slug);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ slug: req.params.slug, status });
});

app.use((req, res) => res.status(404).send(views.notFound(site())));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });

const server = app.listen(config.PORT, config.HOST, () => console.log(new Date().toISOString(), `Khan Properties listening on http://${config.HOST}:${config.PORT}; email notifications ${({ on: 'ON', off: 'OFF (GMAIL_APP_PASSWORD not set)', rejected: 'PAUSED (Gmail rejected this GMAIL_APP_PASSWORD; set a new one and run scripts/email-reload.sh from a fresh shell)' })[emailer.status()]}`));
server.keepAliveTimeout = 65000; server.headersTimeout = 66000; server.requestTimeout = 0;
