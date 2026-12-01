// End-to-end test through the PUBLIC URL (real browsers, real tunnel). Creates its own test tenant
// (e2e-*@example.com, never emailed), exercises viewing request -> chat -> admin, live updates, then deletes ONLY its own data.
// Usage: node scripts/e2e-test.js [publicUrl]      Screenshots -> shots/chat.png, shots/admin.png (+ extras)
const fs = require('fs'), path = require('path');
const { chromium } = require(require.resolve('playwright-core', { paths: [path.join(__dirname, '../../tools'), __dirname] }));
const ROOT = path.join(__dirname, '..');
const U = (process.argv[2] || fs.readFileSync(path.join(ROOT, 'PUBLIC_URL.txt'), 'utf8')).trim().replace(/\/$/, '');
const PW = fs.readFileSync(path.join(ROOT, 'ADMIN_PASSWORD.txt'), 'utf8').trim();
const SHOTS = path.join(ROOT, 'shots');
const RUN = Math.random().toString(36).slice(2, 7);
const T = { name: 'Emma Test', email: `e2e-${RUN}@example.com`, phone: '07700 900123' };
const SLUG = 'pitsmoor-road-one-bed', SLUG2 = 's3-9pe-studio-flat';
let pass = 0, fail = 0;
const ok = (c, label, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${label}${extra ? '  (' + extra + ')' : ''}`); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch {} await wait(150); } return false; }

(async () => {
  console.log('Public URL:', U, '| test tenant:', T.email);
  // ---------- 1. public pages over HTTP ----------
  const home = await fetch(U + '/'); const homeHtml = await home.text();
  ok(home.status === 200, 'home page 200');
  const slugs = [...new Set([...homeHtml.matchAll(/href="\/property\/([a-z0-9-]+)"/g)].map(m => m[1]))];
  ok(slugs.length === 7, 'home lists 7 properties', slugs.length + ' found');
  let allHtml = homeHtml, imgs = new Set();
  for (const s of slugs) { const r = await fetch(U + '/property/' + s); const h = await r.text(); allHtml += h; if (r.status !== 200) ok(false, 'listing ' + s); [...h.matchAll(/src="(\/[^"]+\.(?:jpe?g|webp|png|avif))"/g)].slice(0, 3).forEach(m => imgs.add(m[1])); }
  ok(true, 'all 7 listing pages 200');
  let badImg = 0; for (const i of [...imgs].slice(0, 15)) { const r = await fetch(U + i); if (r.status !== 200 || !/image/.test(r.headers.get('content-type'))) badImg++; }
  ok(imgs.size > 0 && badImg === 0, 'listing photos load', imgs.size + ' sampled');
  ok(!/Ap 9|194B|190B/.test(allHtml), 'no private address details published');
  ok(!/jigneshtalluri8/i.test(allHtml), 'landlord notify address not shown on the public site');
  ok(/wa\.me\/447923471703/.test(allHtml) && allHtml.includes('+44 7923 471703'), 'WhatsApp button + phone line shown');
  ok((allHtml.match(/data-mode="viewing"/g) || []).length >= 7, 'Request viewing form on every listing');

  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const tCtx = await b.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'Europe/London' });
  const tenant = await tCtx.newPage(); const errs = [];
  tenant.on('pageerror', e => errs.push('tenant: ' + e.message));
  // ---------- 2. viewing request form ----------
  await tenant.goto(U + '/property/' + SLUG, { waitUntil: 'domcontentloaded' });
  await tenant.fill('#e-name', T.name); await tenant.fill('#e-email', T.email); await tenant.fill('#e-phone', T.phone);
  await tenant.fill('#e-avail', 'Weekday evenings after 6pm, or Saturday morning');
  ok((await tenant.textContent('[data-counter]')).startsWith('47'), 'availability character counter', await tenant.textContent('[data-counter]'));
  await tenant.fill('#e-msg', "Hi, I'm a nurse at the Northern General, moving in November. Could I view the flat this week? (automated test)");
  await tenant.click('.cx-submit button[type=submit]');
  ok(await until(() => /\/chat\/[A-Za-z0-9_-]+/.test(tenant.url()), 15000), 'viewing request lands on the private chat page');
  const TOK = tenant.url().match(/\/chat\/([A-Za-z0-9_-]+)/)[1];
  await tenant.waitForSelector('.ms-viewing', { timeout: 10000 }).catch(() => {});
  ok(await tenant.isVisible('.ms-viewing'), 'viewing card with availability shown in chat');
  ok(await tenant.isVisible('[data-viewing-pill]'), 'viewing pill in chat header');
  ok(await until(async () => !(await tenant.isVisible('[data-conn]:not([hidden])'))), 'tenant live stream connected');

  // ---------- 3. admin (deep link from the email: /admin?c=<id>) ----------
  const aCtx = await b.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/London' });
  const admin = await aCtx.newPage(); admin.on('pageerror', e => errs.push('admin: ' + e.message));
  await admin.goto(U + '/admin?c=0'); // log in through the deep-link sign-in form
  await admin.fill('#pw', PW); await Promise.all([admin.waitForNavigation(), admin.click('.login-card button[type=submit]')]);
  ok(/\/admin/.test(admin.url()) && await admin.isVisible('[data-convs]'), 'admin login + two-pane inbox');
  const item = admin.locator('.ms-item', { hasText: T.name });
  await item.first().waitFor({ timeout: 10000 });
  const CID = +(await item.first().getAttribute('data-id'));
  ok(CID > 0 && (await item.first().textContent()).includes('Viewing'), 'conversation in list with property thumbnail + Viewing tag', 'id ' + CID);
  ok(await item.first().evaluate(e => e.classList.contains('is-unread')), 'unread badge on new conversation');
  await admin.goto(U + '/admin?c=' + CID);
  await admin.waitForSelector('[data-reply] textarea', { timeout: 10000 });
  ok(/#c\d+$/.test(admin.url()), 'email deep link /admin?c=<id> opens that conversation');
  ok(await admin.isVisible('[data-viewing]:not([hidden])'), 'admin sees viewing banner with availability');
  ok(await until(() => tenant.isVisible('.ms-seen')), 'tenant sees "Seen" once landlord opens chat (live)');
  // typing both ways
  await admin.focus('#r-msg'); await admin.keyboard.type('Hello', { delay: 40 });
  ok(await until(() => tenant.isVisible('[data-typing]:not([hidden])')), 'tenant sees landlord typing indicator (live)');
  await admin.keyboard.press('Shift+Enter'); await admin.keyboard.type('Saturday 11am works. See you then!');
  await admin.keyboard.press('Enter');
  ok(await until(() => tenant.locator('.ms-row.them .ms-text', { hasText: 'Saturday 11am' }).count().then(n => n === 1)), 'landlord reply appears instantly for tenant (no reload)');
  const multi = await tenant.locator('.ms-row.them .ms-text', { hasText: 'Saturday 11am' }).first().innerText();
  ok(multi.includes('\n'), 'Shift+Enter kept a new line, Enter sent');
  ok(await until(() => tenant.isHidden('[data-typing]:not([hidden])')), 'typing indicator clears after send');
  await tenant.focus('#c-msg'); await tenant.keyboard.type('Great', { delay: 40 });
  ok(await until(() => admin.isVisible('[data-typing]:not([hidden])')), 'landlord sees tenant typing (live)');
  await tenant.keyboard.type(', thank you! Saturday 11am is perfect.'); await tenant.keyboard.press('Enter');
  ok(await until(() => admin.locator('.ms-row.them .ms-text', { hasText: 'Saturday 11am is perfect' }).count().then(n => n === 1)), 'tenant message appears instantly for landlord');
  const tickOk = await until(() => tenant.locator('.ms-row.me .ms-tick').last().getAttribute('title').then(t => /seen|delivered/i.test(t)));
  ok(tickOk, 'sent → delivered/seen ticks on tenant side', await tenant.locator('.ms-row.me .ms-tick').evaluateAll(els => els.map(e => e.title).join(',')));
  ok(await until(() => admin.isVisible('.ms-seen')), 'landlord sees "Seen" for their reply');
  ok((await tenant.locator('.ms-sep').count()) >= 1 && (await tenant.locator('.ms-meta time').count()) >= 3, 'timestamps + separators rendered');

  // ---------- 4. screenshots ----------
  await tenant.waitForTimeout(600);
  await tenant.screenshot({ path: path.join(SHOTS, 'chat.png') });
  await admin.waitForTimeout(600);
  await admin.screenshot({ path: path.join(SHOTS, 'admin.png') });
  const mCtx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Europe/London', storageState: await aCtx.storageState() });
  const am = await mCtx.newPage(); await am.goto(U + '/admin#c' + CID); await am.waitForSelector('[data-reply] textarea').catch(() => {});
  await am.waitForTimeout(800); await am.screenshot({ path: path.join(SHOTS, 'admin-mobile.png') });
  ok(await am.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && innerWidth < 400), 'admin mobile: single pane, no sideways overflow');
  await am.click('[data-back]'); await am.waitForTimeout(400); await am.screenshot({ path: path.join(SHOTS, 'admin-mobile-list.png') });
  const tm = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: 'Europe/London' })).newPage();
  await tm.goto(U + '/chat/' + TOK); await tm.waitForSelector('.ms-row').catch(() => {}); await tm.waitForTimeout(800);
  await tm.screenshot({ path: path.join(SHOTS, 'chat-mobile.png') });
  ok(await tm.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && innerWidth < 400), 'tenant chat mobile: no sideways overflow');

  // ---------- 5. remembered details + previous message on another listing ----------
  await tenant.goto(U + '/property/' + SLUG2, { waitUntil: 'domcontentloaded' });
  ok(await tenant.isVisible('[data-who-summary]') && (await tenant.textContent('[data-who-summary]')).includes(T.email), '"From (edit)" / "My number (edit)" remembered from localStorage');
  ok(await tenant.isVisible('[data-prev-note]') && (await tenant.inputValue('#e-msg')).includes('Northern General'), 'previous enquiry message auto-filled with notice');
  const card = tenant.locator('.contact-card-x'); await card.scrollIntoViewIfNeeded(); await tenant.waitForTimeout(1200);
  await card.screenshot({ path: path.join(SHOTS, 'listing-viewing-form.png') });
  await tenant.click('[data-remove-prev]');
  ok((await tenant.inputValue('#e-msg')) === '' && await tenant.isHidden('[data-prev-note]:not([hidden])'), '"Remove previous enquiry message" clears it');
  await tenant.click('[data-edit="from"]');
  ok(await tenant.isVisible('#e-name'), '"edit" reveals the name/email fields');

  // ---------- 6. API: second viewing request continues the same conversation ----------
  const r2 = await fetch(U + '/api/viewing-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ property: SLUG, name: T.name, email: T.email, phone: T.phone, availability: 'Sunday afternoon', message: 'Or Sunday? (automated test)', token: TOK }) });
  const j2 = await r2.json();
  ok(r2.status < 300 && j2.token === TOK && j2.continued, 'repeat viewing request continues the same conversation');
  ok(j2.email === false, 'test address is never emailed', 'email=' + j2.email);
  const tooLong = await fetch(U + '/api/viewing-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ property: SLUG, name: T.name, email: T.email, phone: T.phone, availability: 'x'.repeat(201) }) });
  ok(tooLong.status === 400, 'availability > 200 characters rejected');
  ok(await until(() => admin.locator('[data-viewing-text]', { hasText: 'Sunday afternoon' }).count().then(n => n > 0)), 'admin banner updates live with new availability');
  ok(errs.length === 0, 'no JavaScript errors in tenant/admin pages', errs.join(' | '));

  // ---------- 7. cleanup: ONLY this run's test data ----------
  const cookies = (await aCtx.cookies()).map(c => `${c.name}=${c.value}`).join('; ');
  const inbox = await (await fetch(U + '/api/admin/inbox', { headers: { cookie: cookies } })).json();
  const mine = inbox.conversations.filter(c => /^e2e-.*@example\.com$/.test(c.email || '') || (c.name || '').startsWith('E2E'));
  for (const c of mine) await fetch(U + '/api/admin/conversations/' + c.id, { method: 'DELETE', headers: { cookie: cookies, 'X-Requested-With': 'kp' } });
  ok((await fetch(U + '/chat/' + TOK)).status === 404, 'test conversation deleted', mine.length + ' test conversation(s) removed');
  await wait(9000); // let in-flight push attempts (8s timeout) finish before tidying files
  for (const f of ['data/new_messages.log', 'data/ntfy_pending.jsonl']) {
    const p = path.join(ROOT, f); if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split('\n'); const keep = lines.filter(l => !/e2e-[a-z0-9]+@example\.com|E2E SSE Test|E2E Test/.test(l));
    fs.writeFileSync(p, keep.join('\n')); console.log(`      cleaned ${lines.length - keep.length} test line(s) from ${f}`);
  }
  const after = await (await fetch(U + '/api/admin/inbox', { headers: { cookie: cookies } })).json();
  const real = after.conversations.filter(c => c.name && c.name.toLowerCase() === 'jignesh');
  ok(real.length >= 2, "real conversations from 'jignesh' untouched", real.map(c => c.property_slug).join(', '));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('E2E crashed:', e.message); process.exit(2); });
