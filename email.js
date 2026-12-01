'use strict';
// Email notifications via Gmail SMTP (smtp.gmail.com:587, STARTTLS) as jiggytalluri@gmail.com.
// The password is read ONLY from process.env.GMAIL_APP_PASSWORD at send time. It is never written to disk or logs.
// If it is missing, email is skipped quietly. Throttle: max 1 email per conversation per recipient per 2 minutes;
// messages arriving in between are batched into the next email.
const nodemailer = require('nodemailer');
const crypto = require('crypto');

const GMAIL_USER = 'jiggytalluri@gmail.com';
// Where landlord notifications go: LANDLORD_NOTIFY_EMAIL in .env (re-read when the file changes), default = the sending account.
const ENV_FILE = require('path').join(__dirname, '.env');
let envCache = { mtime: 0, value: '' };
function landlordEmail() {
  try {
    const st = require('fs').statSync(ENV_FILE);
    if (st.mtimeMs !== envCache.mtime) {
      const m = require('fs').readFileSync(ENV_FILE, 'utf8').match(/^\s*LANDLORD_NOTIFY_EMAIL\s*=\s*["']?([^"'\s#]+)/m);
      envCache = { mtime: st.mtimeMs, value: m ? m[1] : '' };
    }
  } catch (e) { envCache = { mtime: 0, value: '' }; }
  const v = envCache.value || process.env.LANDLORD_NOTIFY_EMAIL || '';
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : GMAIL_USER;
}
const THROTTLE_MS = 2 * 60 * 1000;
const GRACE_MS = 10 * 1000; // small wait so a quick burst ("Hi" + "are you there?") lands in one email

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// RFC 2606 / 6761 reserved domains are used by automated tests: never email them.
const isTestAddress = (addr) => /@(?:[^@]+\.)?(example\.(com|net|org)|[^@]+\.(test|invalid|example|localhost))$/i.test(String(addr || '').trim());
// If Gmail rejects the credential (535), stop using it until GMAIL_APP_PASSWORD changes, so we don't hammer Gmail with bad logins.
// The rejection is remembered across restarts as a 24-bit keyed tag (data/email_rejected.json): far too short to reveal or verify
// the password, but enough to tell "same rejected value" from "a new value". The password itself is never written anywhere.
const pwNow = () => (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''); // Gmail shows app passwords in groups of 4: spaces are stripped
const REJECT_FILE = require('path').join(__dirname, 'data', 'email_rejected.json');
const tag = () => crypto.createHmac('sha256', 'khanprops-email-reject-v1').update(pwNow()).digest('hex').slice(0, 6);
let rejectedTag = (() => { try { return JSON.parse(require('fs').readFileSync(REJECT_FILE, 'utf8')).tag || null; } catch { return null; } })();
function markRejected() {
  rejectedTag = tag();
  try { require('fs').writeFileSync(REJECT_FILE, JSON.stringify({ tag: rejectedTag, at: new Date().toISOString(), note: 'Gmail 535: this GMAIL_APP_PASSWORD value was rejected; email stays paused until the value changes' }) + '\n'); } catch {}
}
function clearRejected() { if (!rejectedTag) return; rejectedTag = null; try { require('fs').unlinkSync(REJECT_FILE); } catch {} }
const hasCredential = () => pwNow().length > 0;
const isRejected = () => hasCredential() && rejectedTag === tag();
const enabled = () => hasCredential() && !isRejected();
const status = () => !hasCredential() ? 'off' : isRejected() ? 'rejected' : 'on';
const looksLikeAppPassword = () => /^[a-z]{16}$/i.test(pwNow());
const scrub = (s) => { let t = String(s || ''); for (const pw of [process.env.GMAIL_APP_PASSWORD, pwNow()]) if (pw && pw.trim()) t = t.split(pw).join('***'); return t.slice(0, 300); };

let transport = null, transportPw = null;
function getTransport() {
  const pw = pwNow();
  if (!pw) return null;
  if (!transport || transportPw !== pw) {
    transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true,
      auth: { user: GMAIL_USER, pass: pw }, logger: false, debug: false,
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    });
    transportPw = pw;
  }
  return transport;
}

function layout({ preheader, heading, intro, rowsHtml, messagesHtml, buttonUrl, buttonText, footer }) {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f4ede1;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#15211d;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4ede1;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#fbf8f2;border-radius:18px;overflow:hidden;border:1px solid #e3dac9;">
<tr><td style="background:#1e3d34;padding:22px 28px;">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="width:40px;height:40px;background:#28503f;border-radius:10px;text-align:center;vertical-align:middle;font-family:Georgia,serif;font-size:20px;color:#e2b97a;font-weight:bold;">K</td>
    <td style="padding-left:12px;"><div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#f4ede1;font-weight:bold;">Khan Properties</div><div style="font-size:10px;letter-spacing:3px;color:#e2b97a;font-weight:bold;">SHEFFIELD</div></td>
  </tr></table>
</td></tr>
<tr><td style="padding:28px 28px 8px;">
  <h1 style="margin:0 0 10px;font-family:Georgia,'Times New Roman',serif;font-weight:normal;font-size:26px;line-height:1.2;color:#15211d;">${esc(heading)}</h1>
  <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#5f6b66;">${intro}</p>
  ${rowsHtml || ''}
  ${messagesHtml}
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;"><tr><td style="background:#c2603e;border-radius:999px;">
    <a href="${esc(buttonUrl)}" style="display:inline-block;padding:14px 26px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">${esc(buttonText)} &rarr;</a>
  </td></tr></table>
  <p style="margin:6px 0 0;font-size:12px;color:#8a948f;word-break:break-all;">Or open: <a href="${esc(buttonUrl)}" style="color:#1e3d34;">${esc(buttonUrl)}</a></p>
</td></tr>
<tr><td style="padding:20px 28px 26px;border-top:1px solid #e3dac9;font-size:12px;line-height:1.5;color:#8a948f;">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}
function bubbles(msgs, align) {
  return msgs.map(m => {
    const viewing = m.kind === 'viewing' && m.meta && m.meta.availability;
    const head = viewing ? `<div style="font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#c2603e;margin:0 0 6px;">&#128197; Viewing request</div><div style="background:#f4ede1;border-radius:10px;padding:8px 12px;margin:0 0 8px;font-size:14px;"><strong>Available:</strong> ${esc(m.meta.availability)}</div>` : '';
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;"><tr><td align="${align}">
    <div style="display:inline-block;max-width:88%;text-align:left;background:#ffffff;color:#15211d;border:1px solid ${viewing ? '#c2603e' : '#e3dac9'};border-radius:16px;padding:11px 15px;font-size:15px;line-height:1.5;">${head}<div style="white-space:pre-wrap;">${esc(m.body)}</div></div>
    <div style="font-size:11px;color:#8a948f;margin:3px 6px 0;">${esc(fmtTime(m.created_at))}</div>
  </td></tr></table>`;
  }).join('');
}
const textMsgs = (msgs) => msgs.map(m => `[${fmtTime(m.created_at)}]${m.kind === 'viewing' && m.meta ? ` VIEWING REQUEST (available: ${m.meta.availability})` : ''} ${m.body}`).join('\n\n');
const fmtTime = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' UK';

function buildLandlordEmail({ conv, prop, msgs, adminUrl }) {
  const n = msgs.length;
  const viewing = msgs.filter(m => m.kind === 'viewing').pop();
  const subject = `${viewing ? 'Viewing request' : n > 1 ? n + ' new messages' : (msgs[0].isFirst ? 'New enquiry' : 'New message')} from ${conv.name}: ${prop.title}`;
  const row = (k, v) => `<tr><td style="padding:7px 0;color:#5f6b66;font-size:14px;width:90px;vertical-align:top;">${k}</td><td style="padding:7px 0;font-size:14px;font-weight:bold;">${v}</td></tr>`;
  const rowsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e3dac9;border-radius:12px;padding:8px 16px;margin:0 0 18px;">
    ${row('Property', esc(prop.title) + ` <span style="font-weight:normal;color:#5f6b66;">(${esc(prop.postcodeLabel || prop.postcode)}, ${esc(prop.priceLabel)})</span>`)}
    ${row('Tenant', esc(conv.name))}
    ${row('Email', `<a href="mailto:${esc(conv.email)}" style="color:#1e3d34;">${esc(conv.email)}</a>`)}
    ${viewing ? row('Available', esc(viewing.meta.availability)) : ''}
    ${row('Phone', conv.phone ? `<a href="tel:${esc(conv.phone.replace(/[^0-9+]/g, ''))}" style="color:#1e3d34;">${esc(conv.phone)}</a>` : '<span style="font-weight:normal;color:#8a948f;">not given</span>')}
  </table>`;
  const html = layout({
    preheader: `${conv.name}: ${msgs[msgs.length - 1].body.slice(0, 120)}`,
    heading: viewing ? `Viewing request from ${conv.name}` : n > 1 ? `${n} new messages from ${conv.name}` : `New message from ${conv.name}`,
    intro: `About <strong style="color:#15211d;">${esc(prop.title)}</strong>. Reply in your inbox so the tenant sees it instantly, or simply reply to this email to write to them directly.`,
    rowsHtml, messagesHtml: bubbles(msgs, 'left'), buttonUrl: adminUrl, buttonText: 'Open chat',
    footer: 'Khan Properties Sheffield, landlord notification. Just hit Reply to answer the tenant by email (it goes straight to their inbox, not into the website chat), or use the button to reply in the chat so they see it instantly and the history stays in one place.',
  });
  const text = `${viewing ? 'Viewing request' : n > 1 ? n + ' new messages' : 'New message'} from ${conv.name}\n\nProperty: ${prop.title} (${prop.postcodeLabel || prop.postcode}, ${prop.priceLabel})\nTenant: ${conv.name}\nEmail: ${conv.email}\nPhone: ${conv.phone || 'not given'}\n${viewing ? `Available for viewings: ${viewing.meta.availability}\n` : ''}\n` +
    textMsgs(msgs) + `\n\nReply in the chat: ${adminUrl}\n(Or just reply to this email: it goes straight to ${conv.email}.)\n`;
  return { to: landlordEmail(), replyTo: { name: conv.name, address: conv.email }, subject, html, text };
}
function buildTenantEmail({ conv, prop, msgs, chatUrl }) {
  const confirm = msgs.filter(m => m.confirm).pop();
  const replies = msgs.filter(m => !m.confirm && m.sender === 'landlord');
  const n = replies.length;
  const first = String(conv.name || '').trim().split(/\s+/)[0] || 'there';
  const where = `${prop.postcodeLabel || prop.postcode}, ${prop.priceLabel}`;
  let subject, heading, intro, messagesHtml, text;
  if (confirm) {
    subject = `Viewing request sent: ${prop.title}`;
    heading = `Thanks ${first}, your viewing request has been sent`;
    intro = `We've passed your request for <strong style="color:#15211d;">${esc(prop.title)}</strong> (${esc(where)}) to the landlord. They'll reply in your private conversation, and we'll email you when they do.`;
    messagesHtml = `<p style="margin:0 0 8px;font-size:13px;font-weight:bold;color:#5f6b66;">YOUR REQUEST</p>${bubbles([confirm], 'left')}` +
      (n ? `<p style="margin:16px 0 8px;font-size:13px;font-weight:bold;color:#5f6b66;">LANDLORD'S REPLY</p>${bubbles(replies, 'left')}` : '');
    text = `Hi ${first},\n\nYour viewing request for ${prop.title} (${where}) has been sent to the landlord.\n\nAvailable for viewings: ${confirm.meta ? confirm.meta.availability : ''}\nYour message: ${confirm.body}\n` +
      (n ? `\nLandlord's reply:\n${textMsgs(replies)}\n` : '') + `\nYour private conversation (keep this link): ${chatUrl}\n\nKhan Properties Sheffield`;
  } else {
    if (!n) return null;
    subject = `${n > 1 ? n + ' new replies' : 'New reply'} from the landlord: ${prop.title}`;
    heading = `Hi ${first}, you have ${n > 1 ? n + ' new replies' : 'a new reply'}`;
    intro = `The landlord replied about <strong style="color:#15211d;">${esc(prop.title)}</strong> (${esc(where)}).`;
    messagesHtml = bubbles(replies, 'left');
    text = `Hi ${first},\n\nThe landlord replied about ${prop.title} (${where}):\n\n${textMsgs(replies)}\n\nOpen your private conversation to reply: ${chatUrl}\n\nKhan Properties Sheffield`;
  }
  const html = layout({
    preheader: confirm ? `Your viewing request for ${prop.title} was sent` : replies[replies.length - 1].body.slice(0, 120),
    heading, intro, messagesHtml, buttonUrl: chatUrl, buttonText: 'Open your conversation',
    footer: 'This is your private conversation link. Please don\'t share it. Khan Properties Sheffield &middot; jiggytalluri@gmail.com',
  });
  return { to: conv.email, replyTo: { name: 'Khan Properties Sheffield', address: GMAIL_USER }, subject, html, text };
}

// ---- throttled queue ----
const queues = new Map(); // key -> { msgs: [], timer, lastSent }
function enqueue({ key, msg, build }) {
  if (!enabled()) return 'disabled';
  let q = queues.get(key);
  if (!q) { q = { msgs: [], timer: null, lastSent: 0, build: null }; queues.set(key, q); }
  q.msgs.push(msg); q.build = build;
  if (!q.timer) {
    const wait = Math.max(GRACE_MS, q.lastSent + THROTTLE_MS - Date.now());
    q.timer = setTimeout(() => flush(key), wait);
    q.timer.unref && q.timer.unref();
  }
  return 'queued';
}
async function flush(key) {
  const q = queues.get(key); if (!q) return;
  q.timer = null;
  const msgs = q.msgs.splice(0);
  if (!msgs.length || !enabled()) return;
  q.lastSent = Date.now();
  try {
    const mail = q.build(msgs);
    if (!mail) return;
    await send(mail);
    console.log(new Date().toISOString(), `email sent (${key}, ${msgs.length} message${msgs.length > 1 ? 's' : ''})`);
  } catch (e) {
    console.error(new Date().toISOString(), `email failed (${key}):`, scrub(e && e.message));
  }
}
async function send(mail) {
  const t = getTransport(); if (!t) throw new Error('GMAIL_APP_PASSWORD not set');
  try {
    if (isRejected()) throw Object.assign(new Error('Email paused: Gmail rejected this GMAIL_APP_PASSWORD earlier (535). Set a new app password.'), { code: 'EPAUSED' });
    const info = await t.sendMail({ from: { name: 'Khan Properties Sheffield', address: GMAIL_USER }, ...mail });
    clearRejected();
    return info;
  } catch (e) {
    if (e && (e.code === 'EAUTH' || e.responseCode === 535)) { markRejected(); console.error(new Date().toISOString(), 'email: Gmail rejected the credential (535). Email paused until GMAIL_APP_PASSWORD changes.'); }
    throw e;
  }
}

module.exports = { landlordEmail, markRejected, isRejected, looksLikeAppPassword, isTestAddress, enabled, status, enqueue, send, buildLandlordEmail, buildTenantEmail, scrub, THROTTLE_MS };
