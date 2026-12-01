/* Landlord inbox: Messenger-style two-pane chat over SSE */
(function () {
  'use strict';
  const root = document.querySelector('[data-admin]');
  if (!root) return;
  const M = window.Messenger, esc = M.esc;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const api = async (url, opts = {}) => {
    const r = await fetch(url, { cache: 'no-store', ...opts, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'kp', ...(opts.headers || {}) } });
    if (r.status === 401) { location.reload(); throw new Error('signed out'); }
    if (r.status === 204) return {};
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Request failed');
    return d;
  };
  const state = { properties: [], convs: new Map(), typing: new Set(), email: false };
  let active = null, thread = null, activeData = null, seenSent = {};
  const propBy = (slug) => state.properties.find(p => p.slug === slug) || { title: slug, cover: '/favicon.svg' };
  const filterSel = $('[data-filter]'), searchIn = $('[data-search]'), listEl = $('[data-convs]'), main = $('[data-main]');

  // ----- tabs -----
  $$('[data-tab]').forEach(t => t.addEventListener('click', () => {
    $$('[data-tab]').forEach(x => { x.classList.toggle('is-on', x === t); x.setAttribute('aria-selected', x === t); });
    $$('[data-pane]').forEach(p => (p.hidden = p.dataset.pane !== t.dataset.tab));
  }));
  filterSel.addEventListener('change', renderList);
  searchIn.addEventListener('input', renderList);

  // ----- alerts -----
  const da = $('[data-desktop-alerts]');
  if ('Notification' in window && Notification.permission === 'default') {
    da.hidden = false; da.addEventListener('click', async () => { await Notification.requestPermission(); da.hidden = true; });
  }
  function totals() {
    let t = 0; for (const c of state.convs.values()) t += c.unread_admin || 0;
    const tot = $('[data-total]'); tot.hidden = !t; tot.textContent = `${t} unread`;
    $('[data-inbox-count]').textContent = t || '';
    M.alerts.setCount(t);
  }

  // ----- data -----
  async function loadInbox() {
    let d; try { d = await api('/api/admin/inbox'); } catch { return; }
    state.properties = d.properties; state.email = d.emailStatus === 'on';
    state.convs = new Map(d.conversations.map(c => [c.id, c]));
    state.typing = new Set(d.typing || []);
    $('[data-email-status]').textContent = d.emailStatus === 'on' ? 'on (Gmail SMTP)' : d.emailStatus === 'rejected' ? 'paused: Gmail rejected the app password' : 'off (waiting for GMAIL_APP_PASSWORD)';
    const cur = filterSel.value;
    filterSel.innerHTML = '<option value="">All properties</option>' + state.properties.map(p => {
      const n = d.conversations.filter(c => c.property_slug === p.slug).length;
      return `<option value="${esc(p.slug)}">${esc(p.title)} (${n})</option>`;
    }).join('');
    filterSel.value = cur;
    renderList(); renderProps(); totals();
  }

  function renderList() {
    const f = filterSel.value, q = searchIn.value.trim().toLowerCase();
    const convs = [...state.convs.values()].sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1))
      .filter(c => (!f || c.property_slug === f) && (!q || `${c.name} ${c.email} ${propBy(c.property_slug).title}`.toLowerCase().includes(q)));
    if (!convs.length) { listEl.innerHTML = `<li class="admin-note">${state.convs.size ? 'No conversations match.' : 'No conversations yet.<br>New enquiries will appear here instantly.'}</li>`; return; }
    listEl.innerHTML = convs.map(c => {
      const p = propBy(c.property_slug);
      const typing = state.typing.has(c.id);
      const prev = typing ? '<em class="ms-typing-text">typing…</em>' : `${c.last_sender === 'landlord' ? 'You: ' : ''}${c.last_kind === 'viewing' ? '📅 ' : ''}${esc(c.last_body || '')}`;
      return `<li><button type="button" class="ms-item ${c.unread_admin ? 'is-unread' : ''} ${active === c.id ? 'is-active' : ''}" data-id="${c.id}" aria-label="${esc(c.name)}, ${esc(p.title)}${c.unread_admin ? `, ${c.unread_admin} unread` : ''}">
        <span class="ms-item-media"><img src="${esc(p.cover)}" alt="" loading="lazy"><span class="ms-initials">${esc(M.initials(c.name))}</span>${c.tenant_online ? '<span class="ms-dot"></span>' : ''}</span>
        <span class="ms-item-main">
          <span class="ms-item-top"><strong>${esc(c.name)}</strong><time>${esc(M.shortTime(c.updated_at))}</time></span>
          <span class="ms-item-prop">${c.viewing_availability ? '<span class="ms-tag">Viewing</span>' : ''}${esc(p.title)}</span>
          <span class="ms-item-bottom"><span class="ms-item-prev">${prev}</span>${c.unread_admin ? `<span class="conv-badge">${c.unread_admin}</span>` : ''}</span>
        </span>
      </button></li>`;
    }).join('');
    $$('.ms-item', listEl).forEach(b => b.addEventListener('click', () => openConv(parseInt(b.dataset.id, 10))));
  }

  function renderProps() {
    const list = $('[data-props]');
    list.innerHTML = state.properties.map(p => {
      const convs = [...state.convs.values()].filter(c => c.property_slug === p.slug);
      const un = convs.reduce((a, c) => a + c.unread_admin, 0);
      return `<li class="prop-row">
        <img src="${esc(p.cover)}" alt="" loading="lazy">
        <div><h3><a href="/property/${esc(p.slug)}" target="_blank" rel="noopener">${esc(p.title)}</a></h3><p>${esc(p.priceLabel)} · ${esc(p.postcode)} · ${convs.length} conversation${convs.length === 1 ? '' : 's'}${un ? ` · <strong style="color:var(--clay)">${un} unread</strong>` : ''}</p></div>
        <div class="seg" role="group" aria-label="Status for ${esc(p.title)}">
          ${['available', 'let', 'hidden'].map(s => `<button type="button" data-slug="${esc(p.slug)}" data-status="${s}" aria-pressed="${p.status === s}">${s === 'available' ? 'Available' : s === 'let' ? 'Let agreed' : 'Hidden'}</button>`).join('')}
        </div>
      </li>`;
    }).join('');
    $$('.seg button', list).forEach(b => b.addEventListener('click', async () => {
      try { await api(`/api/admin/properties/${encodeURIComponent(b.dataset.slug)}/status`, { method: 'POST', body: JSON.stringify({ status: b.dataset.status }) }); await loadInbox(); }
      catch (e) { alert(e.message); }
    }));
  }

  // ----- conversation pane -----
  function presenceText(c) {
    if (!c) return '';
    if (c.tenant_online) return '<span class="ms-online">Active now</span>';
    return c.tenant_last_active ? `Active ${esc(M.ago(c.tenant_last_active))}` : 'Offline';
  }
  async function openConv(id) {
    active = id; seenSent[id] = seenSent[id] || 0;
    history.replaceState(null, '', '#c' + id);
    root.classList.add('show-main');
    renderList();
    let d;
    try { d = await api(`/api/admin/conversations/${id}`); } catch (e) { main.innerHTML = `<div class="admin-empty"><p>${esc(e.message)}</p></div>`; return; }
    if (active !== id) return;
    activeData = d;
    const c = state.convs.get(id) || {};
    const p = propBy(d.property_slug);
    const chatUrl = location.origin + '/chat/' + d.token;
    const waDigits = (d.phone || '').replace(/[^0-9+]/g, '').replace(/^\+/, '').replace(/^0(7\d{9})$/, '44$1');
    main.innerHTML = `
      <header class="ms-head ms-head-admin">
        <button type="button" class="ms-back a-back" data-back aria-label="Back to chats">←</button>
        <span class="ms-head-av ms-head-prop"><img src="${esc(p.cover)}" alt=""><span class="ms-initials">${esc(M.initials(d.name))}</span><span class="ms-dot" data-head-dot ${c.tenant_online ? '' : 'hidden'}></span></span>
        <div class="ms-head-main">
          <strong>${esc(d.name)}</strong>
          <span class="ms-head-sub"><span data-head-presence>${presenceText(c)}</span> · <a href="/property/${esc(d.property_slug)}" target="_blank" rel="noopener">${esc(p.title)}</a></span>
        </div>
        <div class="ms-head-actions">
          <button type="button" class="ms-iconbtn" data-info-toggle aria-expanded="false" title="Tenant details" aria-label="Tenant details"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg></button>
        </div>
      </header>
      <div class="ms-info ms-info-admin" data-info hidden>
        <dl>
          <div><dt>Email</dt><dd><a href="mailto:${esc(d.email)}?subject=${encodeURIComponent('Re: ' + p.title)}">${esc(d.email)}</a></dd></div>
          <div><dt>Phone</dt><dd>${d.phone ? `<a href="tel:${esc(d.phone.replace(/[^0-9+]/g, ''))}">${esc(d.phone)}</a>${waDigits.length >= 10 ? ` · <a href="https://wa.me/${esc(waDigits)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}` : '<span class="muted">not given</span>'}</dd></div>
          <div><dt>Property</dt><dd>${esc(p.title)} · ${esc(p.priceLabel)}</dd></div>
          <div><dt>Started</dt><dd>${esc(new Date(d.created_at).toLocaleString())}</dd></div>
        </dl>
        <div class="a-actions">
          <button type="button" class="btn btn-light btn-sm" data-copy-link>Copy tenant link</button>
          <button type="button" class="btn btn-light btn-sm" data-delete>Delete conversation</button>
        </div>
      </div>
      <div class="ms-viewing-banner" data-viewing ${d.viewing_availability ? '' : 'hidden'}><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><span><strong>Viewing requested</strong><span data-viewing-text>Available: ${esc(d.viewing_availability || '')}</span></span></div>
      <div class="ms-scroll" data-scroll>
        <ol class="ms-thread" data-thread aria-live="polite" aria-label="Messages"></ol>
        <div class="ms-row them ms-typing-row" data-typing hidden><span class="ms-av" aria-hidden="true"><span class="ms-av-init">${esc(M.initials(d.name))}</span></span><div class="ms-bubble ms-typing" aria-label="${esc(d.name)} is typing"><i></i><i></i><i></i></div></div>
      </div>
      <button type="button" class="ms-jump" data-jump hidden>↓ <span>New messages</span></button>
      <form class="ms-composer" data-reply>
        <label class="sr" for="r-msg">Reply to ${esc(d.name)}</label>
        <textarea id="r-msg" rows="1" placeholder="Aa: reply to ${esc(d.name.split(' ')[0])}" maxlength="4000" enterkeyhint="send"></textarea>
        <button class="ms-send" type="submit" aria-label="Send"><svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7z"/></svg></button>
      </form>
      <p class="ms-hint">Enter to send · Shift+Enter for a new line${state.email ? ' · the tenant is also emailed' : ''}</p>`;
    thread = new M.Thread({
      list: $('[data-thread]', main), scroller: $('[data-scroll]', main), typingEl: $('[data-typing]', main), jumpBtn: $('[data-jump]', main),
      me: 'landlord', otherName: d.name, otherAvatar: `<span class="ms-av-init">${esc(M.initials(d.name))}</span>`, onRetry: retry,
    });
    thread.receipts = d.receipts || {};
    thread.setMessages(d.messages, (d.receipts || {}).admin_seen_id);
    thread.setTyping(!!d.tenant_typing || state.typing.has(id));
    $('[data-back]', main).addEventListener('click', () => { root.classList.remove('show-main'); active = null; thread = null; history.replaceState(null, '', location.pathname); renderList(); });
    const ib = $('[data-info-toggle]', main), info = $('[data-info]', main);
    ib.addEventListener('click', () => { info.hidden = !info.hidden; ib.setAttribute('aria-expanded', String(!info.hidden)); });
    $('[data-copy-link]', main).addEventListener('click', async (e) => { try { await navigator.clipboard.writeText(chatUrl); e.target.textContent = 'Copied!'; } catch { prompt('Tenant conversation link:', chatUrl); } });
    $('[data-delete]', main).addEventListener('click', async () => {
      if (!confirm(`Delete the conversation with ${d.name} permanently? Their chat link will stop working.`)) return;
      await api(`/api/admin/conversations/${id}`, { method: 'DELETE' });
    });
    $('[data-scroll]', main).addEventListener('scroll', () => { if (thread && thread.nearBottom()) maybeSeen(); }, { passive: true });
    let typingBusy = false;
    M.composer({
      form: $('[data-reply]', main), textarea: $('#r-msg', main), onSend: (b) => send(id, b),
      onTyping: (on) => { if (typingBusy && on) return; typingBusy = true; api(`/api/admin/conversations/${id}/typing`, { method: 'POST', body: JSON.stringify({ typing: on }) }).catch(() => {}).finally(() => { typingBusy = false; }); },
    });
    if (matchMedia('(min-width: 721px)').matches) $('#r-msg', main).focus();
    maybeSeen();
  }

  async function send(id, body) {
    if (!thread || active !== id) return;
    const tmp = thread.addPending(body);
    try {
      const d = await api(`/api/admin/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ message: body }) });
      if (thread && active === id) { if (d.receipts) thread.receipts = d.receipts; thread.resolvePending(tmp, { id: d.id, sender: 'landlord', body: d.body, created_at: d.created_at, kind: 'message' }); }
    } catch (e) { if (thread) thread.failPending(tmp); }
  }
  function retry(tmp) { if (!thread) return; const p = thread.takePending(tmp); thread.render(); if (p) send(active, p.body); }

  let seenT = null;
  function maybeSeen() {
    clearTimeout(seenT);
    seenT = setTimeout(async () => {
      if (!active || !thread) return;
      const id = active, last = thread.lastOtherId();
      const c = state.convs.get(id);
      if (!last || last <= Math.max(seenSent[id] || 0, (thread.receipts || {}).admin_seen_id || 0)) return;
      if (document.visibilityState !== 'visible' || !document.hasFocus() || !thread.nearBottom()) return;
      seenSent[id] = last;
      if (c) { c.unread_admin = 0; renderList(); totals(); }
      try { const r = await api(`/api/admin/conversations/${id}/seen`, { method: 'POST', body: JSON.stringify({ upTo: last }) }); if (thread && active === id) thread.setReceipts(r); } catch {}
    }, 400);
  }
  ['focus', 'visibilitychange'].forEach(ev => (ev === 'focus' ? window : document).addEventListener(ev, maybeSeen));

  // ----- real-time stream -----
  M.stream('/api/admin/stream', {
    hello: (d) => { state.typing = new Set(d.typing || []); loadInbox().then(() => { if (active && thread) resync(); }); },
    message: (d) => {
      if (d.summary) state.convs.set(d.conversation_id, { ...(state.convs.get(d.conversation_id) || {}), ...d.summary });
      const m = d.message;
      if (m.sender === 'tenant') state.typing.delete(d.conversation_id);
      if (active === d.conversation_id && thread) {
        thread.add([m]); if (m.sender === 'tenant') thread.setTyping(false);
        if (m.kind === 'viewing' && m.meta) { const b = $('[data-viewing]', main); if (b) { b.hidden = false; $('[data-viewing-text]', b).textContent = 'Available: ' + m.meta.availability; } }
        maybeSeen();
      }
      if (m.sender === 'tenant') {
        if (!state.properties.length || !state.convs.get(d.conversation_id) || !d.summary) loadInbox();
        const c = state.convs.get(d.conversation_id) || {};
        const looking = active === d.conversation_id && document.visibilityState === 'visible' && document.hasFocus();
        M.alerts.ping();
        if (!looking) M.alerts.notify(`${m.kind === 'viewing' ? 'Viewing request' : 'New message'} from ${c.name || 'a tenant'}`, (m.kind === 'viewing' && m.meta ? `[${m.meta.availability}] ` : '') + m.body, 'kp-admin-' + d.conversation_id, () => openConv(d.conversation_id));
      }
      renderList(); totals();
    },
    summary: (s) => { if (s) { state.convs.set(s.id, { ...(state.convs.get(s.id) || {}), ...s }); if (seenSent[s.id] && active === s.id) state.convs.get(s.id).unread_admin = 0; renderList(); totals(); } },
    receipt: (r) => { if (active === r.conversation_id && thread) thread.setReceipts(r); },
    typing: (d) => {
      if (d.typing) state.typing.add(d.conversation_id); else state.typing.delete(d.conversation_id);
      if (active === d.conversation_id && thread) thread.setTyping(d.typing);
      renderList();
    },
    presence: (p) => {
      const c = state.convs.get(p.conversation_id); if (!c) return;
      c.tenant_online = p.tenant_online; c.tenant_last_active = p.tenant_last_active;
      if (active === p.conversation_id) { const el = $('[data-head-presence]', main), dot = $('[data-head-dot]', main); if (el) el.innerHTML = presenceText(c); if (dot) dot.hidden = !c.tenant_online; }
      renderList();
    },
    deleted: (d) => {
      state.convs.delete(d.conversation_id);
      if (active === d.conversation_id) { active = null; thread = null; root.classList.remove('show-main'); main.innerHTML = '<div class="admin-empty"><p>Conversation deleted.</p></div>'; history.replaceState(null, '', location.pathname); }
      renderList(); totals();
    },
  }, (s) => { $('[data-conn]').hidden = s === 'open'; });
  async function resync() {
    if (!active || !thread) return;
    try { const d = await api(`/api/admin/conversations/${active}?after=${Math.max(0, ...thread.msgs.map(m => m.id))}`); thread.add(d.messages); thread.setReceipts(d.receipts); } catch {}
  }
  setInterval(() => { if (document.visibilityState === 'visible') { loadInbox(); resync(); } }, 30000); // safety net
  setInterval(() => { renderList(); if (active) { const c = state.convs.get(active); const el = $('[data-head-presence]', main); if (el && c) el.innerHTML = presenceText(c); } }, 60000);

  loadInbox().then(() => {
    // deep links from notification emails: /admin?c=<id> (survives sign-in) or /admin#c<id>
    const q = new URLSearchParams(location.search).get('c'); const m = location.hash.match(/^#c(\d+)$/);
    const id = parseInt(q || (m && m[1]), 10);
    if (q) history.replaceState(null, '', location.pathname + (id ? '#c' + id : ''));
    if (id && state.convs.has(id)) openConv(id);
  });
})();
