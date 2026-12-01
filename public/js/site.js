/* Khan Properties Sheffield: public site behaviour */
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const pageData = (() => { try { return JSON.parse($('#page-data').textContent); } catch { return null; } })();

  // ---------- conversation store (localStorage) ----------
  const KEY = 'kp_conversations';
  const store = {
    all() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } },
    save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} },
    add(c) { const l = store.all().filter(x => x.token !== c.token); l.unshift(c); store.save(l); },
    remove(token) { store.save(store.all().filter(x => x.token !== token)); },
  };
  window.KP = { store, $, $$ };

  // ---------- header ----------
  const header = $('[data-header]');
  const onScroll = () => header && header.classList.toggle('is-scrolled', window.scrollY > 30);
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

  // ---------- reveal on scroll ----------
  const reveal = (els) => {
    if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('is-in')); return; }
    const io = new IntersectionObserver((entries) => entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -40px 0px', threshold: 0.05 });
    els.forEach(e => io.observe(e));
  };
  reveal($$('.reveal'));

  // ---------- "My messages" badge ----------
  async function refreshMyMessages() {
    const link = $('[data-my-messages]'); if (!link) return;
    const convs = store.all();
    if (!convs.length) { link.hidden = true; return; }
    link.hidden = false;
    link.href = '/chat/' + convs[0].token;
    let unread = 0;
    await Promise.all(convs.slice(0, 5).map(async c => {
      try {
        const r = await fetch('/api/conversations/' + encodeURIComponent(c.token) + '?peek=1&after=999999999', { cache: 'no-store' });
        if (r.status === 404) { store.remove(c.token); return; }
        const d = await r.json(); unread += d.unread || 0;
        if (d.unread && !link.dataset.set) { link.href = '/chat/' + c.token; link.dataset.set = 1; }
      } catch {}
    }));
    const b = $('[data-my-unread]');
    if (b) { b.hidden = !unread; b.textContent = unread; }
    link.setAttribute('aria-label', unread ? `My messages, ${unread} new` : 'My messages');
  }
  if (!document.body.classList.contains('page-chat')) { refreshMyMessages(); setInterval(() => { if (!document.hidden) refreshMyMessages(); }, 30000); }

  // ---------- home: filters ----------
  const form = $('[data-search]');
  if (form) {
    const cards = $$('[data-grid] [data-card]');
    const grid = $('[data-grid]');
    const sortSel = $('[data-sort-select]');
    const count = $('[data-count]');
    const empty = $('[data-empty]');
    const params = new URLSearchParams(location.search);
    ['max', 'type', 'area'].forEach(k => { if (params.get(k) && form.elements[k]) form.elements[k].value = params.get(k); });
    if (params.get('bills') === '1') form.elements.bills.checked = true;
    if (params.get('sort')) sortSel.value = params.get('sort');

    const apply = (push) => {
      const max = parseInt(form.elements.max.value, 10) || 0;
      const type = form.elements.type.value, area = form.elements.area.value, bills = form.elements.bills.checked;
      let shown = 0;
      cards.forEach(c => {
        const price = parseInt(c.dataset.price, 10) || 0;
        const ok = (!max || (price && price <= max)) && (!type || c.dataset.types.split(' ').includes(type)) && (!area || c.dataset.area === area) && (!bills || c.dataset.bills === '1');
        c.hidden = !ok; if (ok) { shown++; c.classList.add('is-in'); }
      });
      const s = sortSel.value;
      const sorted = cards.slice().sort((a, b) => {
        const letA = a.dataset.status === 'let', letB = b.dataset.status === 'let';
        if (letA !== letB) return letA ? 1 : -1;
        const pa = parseInt(a.dataset.price, 10) || 0, pb = parseInt(b.dataset.price, 10) || 0;
        if (s === 'low') return (pa || 1e9) - (pb || 1e9);
        if (s === 'high') return pb - pa;
        return a.dataset.sort - b.dataset.sort;
      });
      sorted.forEach(c => grid.appendChild(c));
      count.textContent = `${shown} home${shown === 1 ? '' : 's'}${shown !== cards.length ? ` match your search (of ${cards.length})` : ''}`;
      empty.hidden = shown > 0;
      if (push) {
        const q = new URLSearchParams();
        if (max) q.set('max', max); if (type) q.set('type', type); if (area) q.set('area', area); if (bills) q.set('bills', '1'); if (s !== 'featured') q.set('sort', s);
        history.replaceState(null, '', (q.toString() ? '?' + q : location.pathname) + '#homes');
      }
    };
    form.addEventListener('change', () => apply(true));
    sortSel.addEventListener('change', () => apply(true));
    form.addEventListener('submit', (e) => { e.preventDefault(); apply(true); $('#homes').scrollIntoView({ behavior: 'smooth' }); });
    $('[data-reset]').addEventListener('click', () => { form.reset(); sortSel.value = 'featured'; apply(true); });
    apply(false);
  }

  // ---------- listing: gallery + lightbox ----------
  const lb = $('[data-lightbox]');
  if (lb && pageData && pageData.photos.length) {
    const photos = pageData.photos;
    const img = $('[data-lb-img]', lb), cnt = $('[data-lb-count]', lb), thumbs = $('[data-lb-thumbs]', lb);
    let idx = 0, lastFocus = null;
    thumbs.innerHTML = photos.map((p, i) => `<button type="button" data-i="${i}" aria-label="Photo ${i + 1}"><img src="${p.thumb}" alt="" loading="lazy"></button>`).join('');
    const show = (i) => {
      idx = (i + photos.length) % photos.length;
      img.src = photos[idx].src; img.alt = `${pageData.title}, photo ${idx + 1} of ${photos.length}`;
      img.style.animation = 'none'; void img.offsetWidth; img.style.animation = '';
      cnt.textContent = `${idx + 1} / ${photos.length}`;
      $$('button', thumbs).forEach((b, j) => b.setAttribute('aria-current', j === idx ? 'true' : 'false'));
      const cur = thumbs.children[idx]; if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
      [idx + 1, idx - 1].forEach(j => { const p = photos[(j + photos.length) % photos.length]; const im = new Image(); im.src = p.src; });
    };
    const open = (i) => { lastFocus = document.activeElement; if (typeof lb.showModal === 'function') lb.showModal(); else lb.setAttribute('open', ''); document.body.style.overflow = 'hidden'; show(i); };
    const close = () => { if (lb.open) lb.close(); };
    lb.addEventListener('close', () => { document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); });
    $$('[data-open]').forEach(b => b.addEventListener('click', () => open(parseInt(b.dataset.open, 10))));
    $('[data-lb-prev]', lb).addEventListener('click', () => show(idx - 1));
    $('[data-lb-next]', lb).addEventListener('click', () => show(idx + 1));
    $('[data-lb-close]', lb).addEventListener('click', close);
    thumbs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(parseInt(b.dataset.i, 10)); });
    lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') show(idx + 1); if (e.key === 'ArrowLeft') show(idx - 1); });
    lb.addEventListener('click', (e) => { if (e.target === lb || e.target.classList.contains('lb-stage')) close(); });
    let sx = null;
    lb.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 45) show(idx + (dx < 0 ? 1 : -1)); sx = null; });
  }

  // ---------- listing: map ----------
  const mapEl = $('#map');
  if (mapEl && pageData) {
    const draw = (lat, lng) => {
      if (!window.L) return;
      const map = L.map(mapEl, { scrollWheelZoom: false, zoomControl: true, attributionControl: true }).setView([lat, lng], pageData.radius > 400 ? 14 : 15);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
      const circle = L.circle([lat, lng], { radius: pageData.radius || 250, color: '#c2603e', weight: 2, fillColor: '#c2603e', fillOpacity: 0.16 }).addTo(map);
      circle.bindTooltip(`${pageData.area} · ${pageData.postcode}`, { permanent: true, direction: 'top', className: 'map-label', offset: [0, -8] });
      map.on('click', () => map.scrollWheelZoom.enable());
    };
    const start = async () => {
      let { lat, lng } = pageData;
      if (!lat) {
        try { const r = await fetch('https://api.postcodes.io/postcodes/' + encodeURIComponent(pageData.postcode)); const d = await r.json(); lat = d.result.latitude; lng = d.result.longitude; } catch { mapEl.textContent = 'Map unavailable'; return; }
      }
      draw(lat, lng);
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((en) => { if (en[0].isIntersecting) { io.disconnect(); window.L ? start() : window.addEventListener('load', start); } }, { rootMargin: '300px' });
      io.observe(mapEl);
    } else window.addEventListener('load', start);
  }

  // ---------- listing: request viewing / ask a question ----------
  const cf = $('[data-contact]');
  let setMode = () => {};
  if (cf && pageData) {
    const err = $('[data-error]', cf);
    const ex = $('[data-existing]');
    const existing = store.all().find(c => c.slug === pageData.slug);
    if (existing) {
      ex.hidden = false;
      ex.innerHTML = `<span><strong>You already have a conversation about this home.</strong><br><span class="muted">New requests continue the same chat.</span></span><a class="btn btn-light btn-sm" href="/chat/${encodeURIComponent(existing.token)}">Open conversation</a>`;
    }
    const me = (() => { try { return JSON.parse(localStorage.getItem('kp_me') || '{}'); } catch { return {}; } })();
    const lastMsg = (() => { try { return localStorage.getItem('kp_last_msg') || ''; } catch { return ''; } })();
    const F = cf.elements;
    const summary = $('[data-who-summary]'), fromRow = $('[data-who-from]'), phoneField = $('[data-who-phone-field]'), phoneRow = $('[data-who-phone-row]');
    ['name', 'email', 'phone'].forEach(k => { if (me[k]) F[k].value = me[k]; });
    function paintWho() {
      const knowFrom = !!(me.name && me.email), knowPhone = !!me.phone;
      summary.hidden = !knowFrom;
      fromRow.hidden = knowFrom && !fromRow.dataset.editing;
      $('[data-who-name]').textContent = F.name.value; $('[data-who-email]').textContent = F.email.value;
      phoneRow.hidden = !(knowFrom && knowPhone) || !!phoneField.dataset.editing;
      $('[data-who-phone]').textContent = F.phone.value;
      phoneField.hidden = knowFrom && knowPhone && !phoneField.dataset.editing;
    }
    $$('[data-edit]', cf).forEach(b => b.addEventListener('click', () => {
      if (b.dataset.edit === 'from') { fromRow.dataset.editing = '1'; fromRow.hidden = false; F.name.focus(); }
      else { phoneField.dataset.editing = '1'; phoneField.hidden = false; phoneRow.hidden = true; F.phone.focus(); }
    }));
    paintWho();

    const counter = $('[data-counter]');
    const upd = () => { counter.textContent = `${F.availability.value.length} / 200`; };
    F.availability.addEventListener('input', upd); upd();

    const defaults = {
      viewing: '',
      question: `Hi, I'm interested in "${pageData.title}" (${pageData.postcodeLabel}). Is it still available?`,
    };
    const note = $('[data-prev-note]');
    let touched = false, mode = 'viewing';
    if (lastMsg) { F.message.value = lastMsg; note.hidden = false; }
    F.message.addEventListener('input', () => { touched = true; });
    $('[data-remove-prev]').addEventListener('click', () => { F.message.value = defaults[mode]; note.hidden = true; touched = true; F.message.focus(); });

    setMode = (m) => {
      mode = m; F.mode.value = m;
      $$('.cx-tab').forEach(t => { const on = t.dataset.mode === m; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', String(on)); });
      $$('[data-viewing-only]', cf).forEach(el => (el.hidden = m !== 'viewing'));
      $('[data-phone-opt]').hidden = m === 'viewing';
      $('[data-submit-label]').textContent = m === 'viewing' ? 'Request viewing' : 'Send message';
      $('[data-cx-title]').textContent = m === 'viewing' ? 'Request viewing' : 'Ask a question';
      if (!touched && !lastMsg) F.message.value = defaults[m];
      err.hidden = true;
    };
    $$('.cx-tab').forEach(t => t.addEventListener('click', () => setMode(t.dataset.mode)));
    setMode('viewing');

    const showErr = (m, field) => {
      err.textContent = m; err.hidden = false;
      if (field && F[field]) {
        if (field === 'name' || field === 'email') { fromRow.hidden = false; fromRow.dataset.editing = '1'; }
        if (field === 'phone') { phoneField.hidden = false; phoneField.dataset.editing = '1'; phoneRow.hidden = true; }
        F[field].focus();
      }
    };
    cf.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true;
      const v = Object.fromEntries(new FormData(cf).entries());
      v.name = v.name.trim(); v.email = v.email.trim(); v.phone = v.phone.trim(); v.message = v.message.trim(); v.availability = (v.availability || '').trim();
      if (v.name.length < 2) return showErr('Please enter your name.', 'name');
      if (!/^\S+@\S+\.\S+$/.test(v.email)) return showErr('Please enter a valid email address.', 'email');
      if (mode === 'viewing' && !/^[0-9+()\-\s]{6,30}$/.test(v.phone)) return showErr('Please add your phone number so the landlord can arrange the viewing.', 'phone');
      if (mode === 'viewing' && v.availability.length < 2) return showErr('Please say when you are available for viewings.', 'availability');
      if (mode === 'question' && v.message.length < 2) return showErr('Please write a message.', 'message');
      const btn = $('button[type=submit]', cf); btn.disabled = true; $('[data-submit-label]').textContent = 'Sending…';
      const prior = store.all().find(c => c.slug === pageData.slug && (!c.email || c.email === v.email.toLowerCase()));
      try {
        let path, kind = mode;
        if (mode === 'viewing') {
          const r = await fetch('/api/viewing-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...v, token: prior ? prior.token : undefined }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) { const er = new Error(d.error || 'Something went wrong. Please try again.'); er.field = d.field; throw er; }
          path = d.path; store.add({ token: d.token, slug: pageData.slug, title: pageData.title, email: v.email.toLowerCase(), created: new Date().toISOString() });
        } else if (prior) {
          const r = await fetch(`/api/conversations/${encodeURIComponent(prior.token)}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: v.message }) });
          if (r.status === 404) { store.remove(prior.token); throw new Error('Your previous conversation was closed. Please press send again to start a new one.'); }
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
          path = '/chat/' + prior.token; kind = 'message';
        } else {
          const r = await fetch('/api/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
          path = d.path; kind = 'message'; store.add({ token: d.token, slug: pageData.slug, title: pageData.title, email: v.email.toLowerCase(), created: new Date().toISOString() });
        }
        try {
          localStorage.setItem('kp_me', JSON.stringify({ name: v.name, email: v.email, phone: v.phone || me.phone || '' }));
          if (v.message) localStorage.setItem('kp_last_msg', v.message);
        } catch {}
        location.href = path + '?sent=' + kind;
      } catch (ex2) { showErr(ex2.message, ex2.field); btn.disabled = false; $('[data-submit-label]').textContent = mode === 'viewing' ? 'Request viewing' : 'Send message'; }
    });
  }

  // mobile CTA hides when enquiry form is on screen
  const mcta = $('[data-mobile-cta]'), enqSec = $('#enquire');
  if (mcta && enqSec && 'IntersectionObserver' in window) {
    new IntersectionObserver((en) => mcta.classList.toggle('is-hidden', en[0].isIntersecting)).observe(enqSec);
  }
  $$('[data-jump-enquire]').forEach(a => a.addEventListener('click', () => {
    if (a.dataset.jumpMode) setMode(a.dataset.jumpMode);
    setTimeout(() => { const f = [...document.querySelectorAll('[data-contact] input:not([type=hidden]), [data-contact] textarea')].find(el => !el.closest('[hidden]') && !el.closest('.hp') && !el.value); if (f) f.focus({ preventScroll: true }); }, 500);
  }));

  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  async function copy(input, btn) {
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
    const t = btn.textContent; btn.textContent = 'Copied!'; setTimeout(() => (btn.textContent = t), 1600);
  }
  window.KP.escapeHtml = escapeHtml; window.KP.copy = copy;
})();
