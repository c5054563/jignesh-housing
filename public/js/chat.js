/* Tenant conversation page: real-time Messenger-style chat over SSE */
(function () {
  'use strict';
  const { $, store, copy } = window.KP;
  const M = window.Messenger;
  const data = JSON.parse($('#page-data').textContent);
  const T = encodeURIComponent(data.token);
  const err = $('[data-error]'), presenceEl = $('[data-presence]'), dot = $('[data-presence-dot]'), conn = $('[data-conn]');
  const url = location.origin + '/chat/' + data.token;
  $('[data-chat-link]').value = url;
  $('[data-copy]').addEventListener('click', (e) => copy($('[data-chat-link]'), e.currentTarget.querySelector('span')));
  const infoBtn = $('[data-info-toggle]'), info = $('[data-info]');
  infoBtn.addEventListener('click', () => { info.hidden = !info.hidden; infoBtn.setAttribute('aria-expanded', String(!info.hidden)); });
  store.add({ token: data.token, slug: data.slug, title: data.title, created: new Date().toISOString() });

  // first visit / just sent a viewing request: show toast + link box
  const q = new URLSearchParams(location.search);
  const toast = $('[data-toast]');
  if (q.get('sent')) {
    toast.innerHTML = q.get('sent') === 'viewing'
      ? '<strong>Viewing request sent ✓</strong> The landlord has been notified. We\'ve emailed you a confirmation with this private link.'
      : '<strong>Message sent ✓</strong> The landlord has been notified. Replies appear here instantly.';
    toast.hidden = false; info.hidden = false; infoBtn.setAttribute('aria-expanded', 'true');
    history.replaceState(null, '', location.pathname);
    setTimeout(() => { toast.hidden = true; }, 12000);
  }

  const thread = new M.Thread({
    list: $('[data-thread]'), scroller: $('[data-scroll]'), typingEl: $('[data-typing]'), jumpBtn: $('[data-jump]'),
    me: 'tenant', otherName: 'Landlord', otherAvatar: '<span class="ms-av-logo">KP</span>', onRetry: retry,
  });
  let receipts = {}, presence = {}, seenSent = 0, loaded = false;

  function updateUnread() {
    const n = thread.unreadFrom(Math.max(receipts.tenant_seen_id || 0, seenSent));
    M.alerts.setCount(n);
  }
  function renderPresence() {
    const on = !!presence.admin_online;
    dot.hidden = !on;
    presenceEl.textContent = on ? 'Active now' : presence.admin_last_active ? `Active ${M.ago(presence.admin_last_active)}` : 'Usually replies within a day';
  }
  setInterval(renderPresence, 60000);
  function setViewing(v) {
    const pill = $('[data-viewing-pill]'); if (!pill || !v) return;
    pill.hidden = false; $('[data-viewing-text]').textContent = 'Viewing requested: ' + v;
  }

  async function load() {
    try {
      const r = await fetch(`/api/conversations/${T}`, { cache: 'no-store' });
      if (r.status === 404) return gone();
      const d = await r.json();
      receipts = d.receipts || {}; presence = d.presence || {};
      thread.receipts = receipts;
      if (!loaded) { thread.setMessages(d.messages, receipts.tenant_seen_id); loaded = true; }
      else thread.add(d.messages);
      thread.setReceipts(receipts);
      thread.setTyping(!!d.admin_typing);
      setViewing(d.viewing_availability);
      renderPresence(); updateUnread(); maybeSeen();
    } catch {}
  }
  function gone() {
    $('[data-thread]').innerHTML = '<li class="ms-empty">This conversation is no longer available.</li>';
    store.remove(data.token); $('[data-composer]').hidden = true; if (es) es.close();
  }

  function onMessage(d) {
    const added = thread.add([d.message]);
    const fromLandlord = added.filter(m => m.sender === 'landlord');
    if (fromLandlord.length) {
      thread.setTyping(false);
      const visible = document.visibilityState === 'visible' && document.hasFocus();
      M.alerts.ping();
      if (!visible) M.alerts.notify('New reply from the landlord', fromLandlord[fromLandlord.length - 1].body, 'kp-' + data.token);
      updateUnread(); maybeSeen();
    }
  }
  let es = M.stream(`/api/conversations/${T}/stream`, {
    hello: (d) => { receipts = d.receipts; presence = d.presence; thread.setReceipts(receipts); thread.setTyping(!!d.admin_typing); renderPresence(); load(); },
    message: onMessage,
    receipt: (r) => { receipts = r; thread.setReceipts(r); updateUnread(); },
    typing: (d) => { if (d.from === 'landlord') thread.setTyping(d.typing); },
    presence: (p) => { presence = p; renderPresence(); },
    deleted: gone,
  }, (state) => { conn.hidden = state === 'open'; });
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000); // safety net

  // seen receipts: only when the tab is visible, focused and scrolled to the latest message
  let seenT = null;
  function maybeSeen() {
    clearTimeout(seenT);
    seenT = setTimeout(async () => {
      const last = thread.lastOtherId();
      if (!last || last <= Math.max(seenSent, receipts.tenant_seen_id || 0)) return;
      if (document.visibilityState !== 'visible' || !document.hasFocus() || !thread.nearBottom()) return;
      seenSent = last; updateUnread();
      try { const r = await fetch(`/api/conversations/${T}/seen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ upTo: last }) }); receipts = await r.json(); thread.setReceipts(receipts); } catch {}
    }, 400);
  }
  ['focus', 'visibilitychange'].forEach(ev => (ev === 'focus' ? window : document).addEventListener(ev, maybeSeen));
  $('[data-scroll]').addEventListener('scroll', () => { if (thread.nearBottom()) maybeSeen(); }, { passive: true });

  async function send(body) {
    err.hidden = true;
    const tmp = thread.addPending(body);
    try {
      const r = await fetch(`/api/conversations/${T}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not send. Please try again.');
      if (d.receipts) { receipts = d.receipts; thread.receipts = receipts; }
      thread.resolvePending(tmp, { id: d.id, sender: 'tenant', body: d.body, created_at: d.created_at, kind: 'message' });
    } catch (ex) { thread.failPending(tmp); err.textContent = ex.message; err.hidden = false; }
  }
  function retry(tmp) { const p = thread.takePending(tmp); thread.render(); if (p) send(p.body); }
  let typingBusy = false;
  M.composer({
    form: $('[data-composer]'), textarea: $('#c-msg'), onSend: send,
    onTyping: (on) => { if (typingBusy && on) return; typingBusy = true; fetch(`/api/conversations/${T}/typing`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ typing: on }) }).catch(() => {}).finally(() => { typingBusy = false; }); },
  });

  const nb = $('[data-notify]');
  if ('Notification' in window && Notification.permission === 'default') {
    nb.hidden = false;
    nb.addEventListener('click', async () => { const p = await Notification.requestPermission(); if (p !== 'default') nb.hidden = true; });
  }
  load();
})();
