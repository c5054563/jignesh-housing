/* Shared Messenger-style chat UI: thread rendering (grouped bubbles, ticks, seen, typing), composer, alerts, SSE stream. */
(function () {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linkify = (h) => h.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener nofollow">$1</a>');
  const svg = (p, cls) => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const TICK = {
    sending: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>', 'tk tk-sending'),
    sent: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'tk tk-sent'),
    delivered: svg('<path d="m2 12.5 4.5 4.5L16 7.5M10 15.5l1.5 1.5L21 7.5"/>', 'tk tk-delivered'),
    seen: svg('<path d="m2 12.5 4.5 4.5L16 7.5M10 15.5l1.5 1.5L21 7.5"/>', 'tk tk-seen'),
    failed: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>', 'tk tk-failed'),
  };
  const LABEL = { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', seen: 'Seen', failed: 'Not sent, tap to retry' };
  const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtFull = (d) => new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function fmtSep(d) {
    const t = new Date(d), n = new Date(), y = new Date(); y.setDate(n.getDate() - 1);
    if (t.toDateString() === n.toDateString()) return 'Today ' + fmtTime(t);
    if (t.toDateString() === y.toDateString()) return 'Yesterday ' + fmtTime(t);
    if (n - t < 6 * 864e5) return t.toLocaleDateString([], { weekday: 'long' }) + ' ' + fmtTime(t);
    return t.toLocaleDateString([], { day: 'numeric', month: 'short', year: t.getFullYear() !== n.getFullYear() ? 'numeric' : undefined }) + ' ' + fmtTime(t);
  }
  function ago(iso) {
    if (!iso) return '';
    const s = (Date.now() - new Date(iso)) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function shortTime(iso) {
    const t = new Date(iso), n = new Date();
    if (t.toDateString() === n.toDateString()) return fmtTime(t);
    if (n - t < 6 * 864e5) return t.toLocaleDateString([], { weekday: 'short' });
    return t.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }
  const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const GAP_GROUP = 5 * 60e3, GAP_SEP = 30 * 60e3;

  class Thread {
    constructor({ list, scroller, typingEl, jumpBtn, me, otherAvatar, otherName, onRetry }) {
      Object.assign(this, { list, scroller, typingEl, jumpBtn, me, otherAvatar, otherName, onRetry });
      this.msgs = []; this.pending = []; this.receipts = {}; this.fresh = new Set(); this.divider = null; this.seq = 0;
      if (jumpBtn) jumpBtn.addEventListener('click', () => this.scrollToBottom(true));
      scroller.addEventListener('scroll', () => { if (this.nearBottom() && jumpBtn) jumpBtn.hidden = true; });
      list.addEventListener('click', (e) => { const r = e.target.closest('[data-retry]'); if (r && this.onRetry) this.onRetry(r.dataset.retry); });
    }
    nearBottom() { const s = this.scroller; return s.scrollHeight - s.scrollTop - s.clientHeight < 140; }
    scrollToBottom(smooth) { const s = this.scroller; s.scrollTo({ top: s.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); if (this.jumpBtn) this.jumpBtn.hidden = true; }
    setMessages(msgs, dividerAfterId) {
      this.msgs = msgs.slice().sort((a, b) => a.id - b.id);
      const firstUnread = dividerAfterId != null ? this.msgs.find(m => m.sender !== this.me && m.id > dividerAfterId) : null;
      this.divider = firstUnread ? firstUnread.id : null;
      this.render(); requestAnimationFrame(() => {
        const d = this.list.querySelector('.ms-divider');
        if (d) d.scrollIntoView({ block: 'center' }); else this.scrollToBottom(false);
      });
    }
    has(id) { return this.msgs.some(m => m.id === id); }
    add(newMsgs, { mine = false } = {}) {
      const added = [];
      let dropped = false;
      for (const m of newMsgs) if (!this.has(m.id)) {
        this.msgs.push(m); this.fresh.add(m.id); added.push(m);
        // my own message echoed back by the live stream: retire the matching optimistic bubble right away
        if (m.sender === this.me) { const i = this.pending.findIndex(p => p.status === 'sending' && p.body === m.body); if (i >= 0) { this.pending.splice(i, 1); dropped = true; } }
      }
      if (!added.length) { if (dropped) this.render(); return added; }
      this.msgs.sort((a, b) => a.id - b.id);
      const atBottom = this.nearBottom();
      this.render();
      if (atBottom || mine || added.every(m => m.sender === this.me)) this.scrollToBottom(true);
      else if (this.jumpBtn && added.some(m => m.sender !== this.me)) this.jumpBtn.hidden = false;
      return added;
    }
    addPending(body, extra) { const tmp = { tmp: 'p' + (++this.seq), sender: this.me, body, created_at: new Date().toISOString(), status: 'sending', ...(extra || {}) }; this.pending.push(tmp); this.render(); this.scrollToBottom(true); return tmp.tmp; }
    resolvePending(tmpId, msg) { this.pending = this.pending.filter(p => p.tmp !== tmpId); if (!msg || !this.add([msg], { mine: true }).length) this.render(); }
    failPending(tmpId) { const p = this.pending.find(x => x.tmp === tmpId); if (p) { p.status = 'failed'; this.render(); } }
    takePending(tmpId) { const p = this.pending.find(x => x.tmp === tmpId); this.pending = this.pending.filter(x => x.tmp !== tmpId); return p; }
    setReceipts(r) { if (!r) return; this.receipts = r; this.render(); }
    otherSide() { return this.me === 'tenant' ? 'admin' : 'tenant'; }
    status(m) {
      if (m.status) return m.status;
      const o = this.otherSide();
      if (m.id <= (this.receipts[o + '_seen_id'] || 0)) return 'seen';
      if (m.id <= (this.receipts[o + '_delivered_id'] || 0)) return 'delivered';
      return 'sent';
    }
    lastOtherId() { let id = 0; for (const m of this.msgs) if (m.sender !== this.me && m.id > id) id = m.id; return id; }
    unreadFrom(seenId) { return this.msgs.filter(m => m.sender !== this.me && m.id > (seenId || 0)).length; }
    setTyping(on) {
      if (!this.typingEl) return;
      const was = !this.typingEl.hidden; this.typingEl.hidden = !on;
      if (on && !was && this.nearBottom()) this.scrollToBottom(true);
    }
    render() {
      const all = this.msgs.concat(this.pending);
      const o = this.otherSide();
      const seenId = this.receipts[o + '_seen_id'] || 0;
      let lastSeenMine = null;
      for (const m of this.msgs) if (m.sender === this.me && m.id <= seenId) lastSeenMine = m.id;
      const lastMine = [...this.msgs].reverse().find(m => m.sender === this.me);
      let html = '';
      if (!all.length) html = '<li class="ms-empty">No messages yet. Say hello 👋</li>';
      const sepBefore = (m, prev) => !prev || new Date(m.created_at).toDateString() !== new Date(prev.created_at).toDateString() || (new Date(m.created_at) - new Date(prev.created_at)) > GAP_SEP;
      const joined = (a, b) => a && b && a.sender === b.sender && a.kind !== 'viewing' && b.kind !== 'viewing' && !sepBefore(b, a) && (new Date(b.created_at) - new Date(a.created_at)) < GAP_GROUP && !(b.id && b.id === this.divider);
      all.forEach((m, i) => {
        const prev = all[i - 1], next = all[i + 1];
        if (sepBefore(m, prev)) html += `<li class="ms-sep"><span>${esc(fmtSep(m.created_at))}</span></li>`;
        if (m.id && m.id === this.divider) html += '<li class="ms-divider"><span>New messages</span></li>';
        const start = !joined(prev, m), end = !joined(m, next);
        const pos = start && end ? 'single' : start ? 'first' : end ? 'last' : 'mid';
        const mine = m.sender === this.me;
        const st = mine ? this.status(m) : null;
        const viewing = m.kind === 'viewing' && m.meta && m.meta.availability;
        const isNew = m.id && this.fresh.has(m.id);
        html += `<li class="ms-row ${mine ? 'me' : 'them'} pos-${pos}${isNew ? ' is-new' : ''}${m.status === 'failed' ? ' is-failed' : ''}" ${m.id ? `data-id="${m.id}"` : ''}>
          ${mine ? '' : `<span class="ms-av" aria-hidden="true">${end ? this.otherAvatar : ''}</span>`}
          <div class="ms-bubble${viewing ? ' ms-viewing' : ''}" title="${esc(fmtFull(m.created_at))}">
            ${start && !mine && this.otherName ? `<span class="sr">${esc(this.otherName)}:</span>` : ''}
            ${viewing ? `<div class="ms-v-head"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Viewing request</div><div class="ms-v-when"><span>Available</span>${esc(m.meta.availability)}</div>` : ''}
            <div class="ms-text">${linkify(esc(m.body))}</div>
            <span class="ms-meta"><time datetime="${esc(m.created_at)}">${fmtTime(m.created_at)}</time>${mine ? `<span class="ms-tick" title="${LABEL[st]}" aria-label="${LABEL[st]}">${TICK[st]}</span>` : ''}</span>
          </div>
          ${m.status === 'failed' ? `<button type="button" class="ms-retry" data-retry="${m.tmp}">Retry</button>` : ''}
        </li>`;
        if (mine && m.id && m.id === lastSeenMine) {
          const at = this.receipts[o + '_seen_at'];
          html += `<li class="ms-seen">${lastMine && lastMine.id === m.id ? '' : ''}Seen${at ? ' ' + esc(shortTime(at)) : ''}</li>`;
        }
      });
      this.list.innerHTML = html;
      this.fresh.clear();
    }
  }

  // Composer: Enter to send, Shift+Enter for a new line, auto-grow, typing signals
  function composer({ form, textarea, onSend, onTyping }) {
    let typing = false, lastSig = 0, idle = null;
    const stop = () => { clearTimeout(idle); if (typing) { typing = false; onTyping && onTyping(false); } };
    const grow = () => { textarea.style.height = 'auto'; textarea.style.height = Math.min(textarea.scrollHeight, 160) + 'px'; };
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.requestSubmit(); }
    });
    textarea.addEventListener('input', () => {
      grow();
      if (!textarea.value.trim()) { stop(); return; }
      const t = Date.now();
      if (!typing || t - lastSig > 2500) { typing = true; lastSig = t; onTyping && onTyping(true); }
      clearTimeout(idle); idle = setTimeout(stop, 3500);
    });
    textarea.addEventListener('blur', stop);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const body = textarea.value.trim(); if (!body) return;
      textarea.value = ''; grow(); stop();
      onSend(body); textarea.focus();
    });
    return { stop, grow };
  }

  // Alerts: sound, browser notification, tab title count
  const alerts = (() => {
    let ctx = null; const base = document.title;
    const unlock = () => { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch {} };
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));
    function ping() {
      try {
        unlock(); if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime;
        [[660, 0], [990, 0.09]].forEach(([f, d]) => {
          const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28);
          o.connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.3);
        });
      } catch {}
    }
    function notify(title, body, tag, onclick) {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      try { const n = new Notification(title, { body: String(body || '').slice(0, 160), icon: '/favicon.svg', badge: '/favicon.svg', tag }); n.onclick = () => { window.focus(); onclick && onclick(); n.close(); }; } catch {}
    }
    function setCount(n) { document.title = n > 0 ? `(${n}) ${base}` : base; }
    return { ping, notify, setCount, unlock };
  })();

  // Server-sent event stream read through fetch() POST, with auto-reconnect + connection state callback.
  // (EventSource can only GET, and Cloudflare quick tunnels hold streamed GET responses until they end.)
  function stream(url, handlers, onState) {
    let ctrl = null, closed = false, retryT = null, failures = 0, waiting = false;
    const state = (s) => { try { onState && onState(s); } catch (e) {} };
    function dispatch(block) {
      let ev = 'message', data = [];
      for (const line of block.split('\n')) {
        if (!line || line[0] === ':') continue;
        const k = line.indexOf(':'); const f = k < 0 ? line : line.slice(0, k);
        let v = k < 0 ? '' : line.slice(k + 1); if (v[0] === ' ') v = v.slice(1);
        if (f === 'event') ev = v; else if (f === 'data') data.push(v);
      }
      if (!data.length) return;
      if (ev === 'hello') { failures = 0; state('open'); }
      const fn = handlers[ev]; if (!fn) return;
      try { fn(JSON.parse(data.join('\n'))); } catch (err) { console.error(err); }
    }
    async function connect() {
      if (closed) return;
      waiting = false;
      ctrl = new AbortController();
      let lastByte = Date.now(), gotHello = false;
      // watchdog: no bytes for 50s (server pings every 20s) -> reconnect
      const dog = setInterval(() => { if (Date.now() - lastByte > 50000) ctrl.abort(); }, 5000);
      try {
        const r = await fetch(url, { method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: ctrl.signal,
          headers: { Accept: 'text/event-stream', 'X-Requested-With': 'kp' } });
        if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
        const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          lastByte = Date.now();
          buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); if (block.includes('event: hello')) gotHello = true; dispatch(block); }
        }
      } catch (e) { /* network error / abort */ }
      clearInterval(dog);
      if (closed) return;
      if (!gotHello) failures++;
      state('reconnecting');
      clearTimeout(retryT); waiting = true;
      retryT = setTimeout(connect, failures ? Math.min(30000, 1000 * 2 ** Math.min(failures, 5)) : 500);
    }
    connect();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !closed && waiting) { clearTimeout(retryT); failures = 0; connect(); } });
    return { close() { closed = true; clearTimeout(retryT); if (ctrl) ctrl.abort(); } };
  }

  window.Messenger = { Thread, composer, alerts, stream, esc, ago, shortTime, initials, fmtTime };
})();
