'use strict';
// Server-rendered HTML templates
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const V = '24'; // asset version (bump to bust caches)

const ICONS = {
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  bed: '<path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M3 18v2M21 18v2M7 9V6.5A1.5 1.5 0 0 1 8.5 5h7A1.5 1.5 0 0 1 17 6.5V9"/>',
  bath: '<path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-2zM6 12V6a2 2 0 0 1 3.4-1.4M7 19l-1 2M17 19l1 2"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>',
  home: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14.5 8.5l2 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  sofa: '<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2zM5 18v2M19 18v2"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3zM7 11h10"/><circle cx="7.5" cy="16" r="1"/><circle cx="16.5" cy="16" r="1"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  pound: '<path d="M16 6.5A4 4 0 0 0 8.5 8v12M6 13h8M6 20h12"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
  paw: '<circle cx="7" cy="10" r="1.6"/><circle cx="11" cy="6.5" r="1.6"/><circle cx="15.5" cy="7.5" r="1.6"/><circle cx="18" cy="11.5" r="1.6"/><path d="M8 17c0-3 2.5-5 4.5-5s4.5 2.5 4 5c-.4 2-2.5 1.6-4 1.6S8 19.5 8 17z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1"/>',
};
const WA_PATH = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z';
const icon = (n, cls = '') => n === 'whatsapp'
  ? `<svg class="ic ic-wa ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${WA_PATH}"/></svg>`
  : `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

const LOGO = `<svg class="logo-mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="var(--forest)"/><path d="M9 19.5 20 10l11 9.5" fill="none" stroke="var(--brass-light)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 30V19.5M15 24.5l7-5.5M17.5 23l6 7" fill="none" stroke="var(--cream)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const waLink = (site, text) => `https://wa.me/${site.whatsapp}${text ? '?text=' + encodeURIComponent(text) : ''}`;
const mailLink = (site, subject) => `mailto:${site.email}?subject=${encodeURIComponent(subject || 'Enquiry: Khan Properties Sheffield')}`;
const fmtPrice = (p) => p.price ? `£${p.price.toLocaleString('en-GB')}` : 'POA';
const loc = (p) => p.postcodeLabel || [p.street, `Sheffield ${p.postcode}`].filter(Boolean).join(', ');
const cover = (p) => p.photos[0] ? p.photos[0] : { src: p.placeholder, thumb: p.placeholder, w: 1200, h: 900 };
const typeShort = (p) => p.type === 'room' ? 'Private room' : p.typeLabel;
const bedsLabel = (p) => p.beds === 0 ? 'Studio' : `${p.beds} bed`;
const billsCls = (p) => p.bills === true ? (p.councilTax ? 'badge-all' : 'badge-bills') : p.bills === false ? 'badge-nobills' : 'badge-ask';

function layout(site, { title, description, body, page, ogImage, canonical, bodyClass = '', noindex = false, data = null }) {
  const fullTitle = title ? `${title} · ${site.brand}` : `${site.brand} · Homes to rent in Sheffield`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || 'Studios, flats and private rooms to rent in Sheffield, let directly by the landlord. Real photos, clear prices and a direct chat with the landlord.')}">
<meta name="theme-color" content="#1E3D34">
${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description || 'Homes to rent in Sheffield, let directly by the landlord.')}">
<meta property="og:type" content="website">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">` : ''}
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/fraunces-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/manrope-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css?v=${V}">
${page === 'listing' ? '<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">' : ''}
</head>
<body class="page-${page} ${bodyClass}">
<a class="skip" href="#main">Skip to content</a>
${page === 'admin' ? '' : header(site)}
<main id="main">${body}</main>
${page === 'admin' ? '' : contactBlock(site) + footer(site)}
${data ? `<script type="application/json" id="page-data">${json(data)}</script>` : ''}
<script type="application/json" id="site-data">${json({ whatsapp: site.whatsapp || null })}</script>
${page === 'listing' ? '<script src="/vendor/leaflet/leaflet.js" defer></script>' : ''}
${page === 'admin' ? `<script src="/js/messenger.js?v=${V}" defer></script><script src="/js/admin.js?v=${V}" defer></script>` : `<script src="/js/site.js?v=${V}" defer></script>`}
${page === 'chat' ? `<script src="/js/messenger.js?v=${V}" defer></script><script src="/js/chat.js?v=${V}" defer></script>` : ''}
</body>
</html>`;
}

function header(site) {
  return `<header class="site-header" data-header>
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="${esc(site.brand)}, home">${LOGO}<span class="brand-text"><span class="brand-name">Khan Properties</span><span class="brand-sub">Sheffield</span></span></a>
    <nav class="nav" aria-label="Main">
      <a href="/#homes">Homes</a>
      <a href="/#how">How it works</a>
      <a href="#contact">Contact</a>
      <a class="nav-msgs" href="#" data-my-messages hidden>${icon('chat')}<span>My messages</span><span class="dot-badge" data-my-unread hidden></span></a>
    </nav>
  </div>
</header>`;
}

function contactBlock(site) {
  const wa = site.whatsapp ? `<a class="btn btn-wa" href="${esc(waLink(site, 'Hi Jignesh, I found Khan Properties Sheffield online and have a question about a property.'))}" target="_blank" rel="noopener">${icon('whatsapp')}<span>WhatsApp</span></a>` : '';
  const phone = site.whatsapp ? `<li>${icon('phone')}<a href="tel:+${esc(site.whatsapp)}">${esc(site.phoneDisplay)}</a></li>` : '';
  return `<section class="contact-band" id="contact" aria-labelledby="contact-h">
  <div class="wrap contact-inner reveal">
    <div class="contact-copy">
      <p class="eyebrow">Talk to a real person</p>
      <h2 id="contact-h">Questions about a home? <em>Just ask.</em></h2>
      <p>Viewings, move-in dates, deposits: message us about any listing and you'll get a private chat link to follow the conversation.</p>
    </div>
    <div class="contact-card">
      <div class="contact-person">
        <div class="avatar" aria-hidden="true">JT</div>
        <div><p class="contact-name">${esc(site.contactName)}</p><p class="contact-role">Lettings contact, ${esc(site.brand)}</p></div>
      </div>
      <ul class="contact-lines">
        <li>${icon('mail')}<a href="${esc(mailLink(site))}">${esc(site.email)}</a></li>
        ${phone}
      </ul>
      <div class="contact-actions">
        <a class="btn btn-light" href="${esc(mailLink(site))}">${icon('mail')}<span>Email</span></a>
        ${wa}
      </div>
    </div>
  </div>
</section>`;
}

function footer(site) {
  return `<footer class="site-footer">
  <div class="wrap footer-inner">
    <a class="brand brand-footer" href="/">${LOGO}<span class="brand-text"><span class="brand-name">Khan Properties</span><span class="brand-sub">Sheffield</span></span></a>
    <p class="footer-note">Homes to rent across Sheffield, let directly by the landlord. Details marked “Ask landlord” haven't been confirmed yet. Please check them before you commit.</p>
    <p class="footer-small">© ${new Date().getFullYear()} ${esc(site.brand)} · Map data © <a href="https://www.openstreetmap.org/copyright" rel="noopener" target="_blank">OpenStreetMap</a> contributors</p>
  </div>
</footer>`;
}

function card(p, i = 0) {
  const c = cover(p);
  const types = [p.type, ...(p.alsoTypes || [])].join(' ');
  const ribbon = p.status === 'let' ? '<span class="ribbon ribbon-let">Let agreed</span>' : p.roomsLabel ? `<span class="ribbon">${esc(p.roomsLabel)}</span>` : p.availableNow ? '<span class="ribbon ribbon-now">Available now</span>' : '';
  return `<article class="card reveal ${p.status === 'let' ? 'is-let' : ''}" style="--d:${(i % 3) * 70}ms" data-card data-price="${p.price || ''}" data-types="${esc(types)}" data-area="${esc(p.areaKey)}" data-bills="${p.bills ? 1 : 0}" data-status="${esc(p.status)}" data-sort="${p.sort}">
  <a class="card-link" href="/property/${esc(p.slug)}">
    <div class="card-media">
      <img src="${esc(c.thumb)}" alt="${esc(p.title)}: ${p.photos.length ? 'cover photo' : 'photos coming soon'}" loading="${i < 3 ? 'eager' : 'lazy'}" decoding="async" width="640" height="480">
      ${p.billsBadge ? `<span class="badge ${billsCls(p)}">${icon('bolt')}${esc(p.billsBadge)}</span>` : ''}
      ${ribbon}
      ${p.photos.length ? `<span class="photo-count">${icon('camera')}${p.photos.length}</span>` : ''}
    </div>
    <div class="card-body">
      <p class="card-price">${p.price ? `${fmtPrice(p)}<span> pcm${p.pricePer ? ' ' + esc(p.pricePer) : ''}</span>` : '<span class="poa">Price on request</span>'}</p>
      <h3 class="card-title">${esc(p.title)}</h3>
      <p class="card-loc">${icon('pin')}${esc(p.postcodeLabel || p.postcode)}<span class="sep">·</span>${esc(p.area)}</p>
      <ul class="chips">
        <li>${icon('home')}${esc(typeShort(p))}</li>
        <li>${icon('bed')}${esc(bedsLabel(p))}</li>
        <li>${icon('bath')}${p.baths} bath</li>
      </ul>
    </div>
  </a>
</article>`;
}

function home(site, props) {
  const avail = props.filter(p => p.status === 'available');
  const prices = avail.map(p => p.price).filter(Boolean);
  const minPrice = prices.length ? Math.min(...prices) : null;
  const allInc = avail.filter(p => p.bills && p.councilTax && p.price).map(p => p.price);
  const allIncMin = allInc.length ? Math.min(...allInc) : null;
  const collage = props.filter(p => p.photos.length && p.status === 'available').slice(0, 3);
  const pick = (slug, n) => { const p = props.find(x => x.slug === slug); return p && p.photos[n] ? p.photos[n] : null; };
  const heroImgs = [pick('pitsmoor-road-one-bed', 0), pick('studio-a-s3-7he', 0), pick('s11-8de-rooms', 0)].filter(Boolean);
  const areas = [['pitsmoor', 'Pitsmoor'], ['walkley', 'Walkley'], ['sharrow', 'Sharrow & Nether Edge'], ['wicker', 'The Wicker & City']];
  const body = `
<section class="hero">
  <div class="hero-bg" aria-hidden="true"></div>
  <div class="wrap hero-inner">
    <div class="hero-copy">
      <p class="eyebrow eyebrow-light"><span class="pulse" aria-hidden="true"></span>${avail.length} home${avail.length === 1 ? '' : 's'} to rent in Sheffield</p>
      <h1>Your next home in Sheffield, <em>let directly</em> by the landlord.</h1>
      <p class="lede">Studios, flats and self-contained rooms across Pitsmoor, Walkley, Sharrow and the Wicker. Real photos, clear prices, and a direct line to the landlord.</p>
      <div class="hero-stats">
        ${minPrice ? `<div><strong>£${minPrice}</strong><span>pcm, lowest rent</span></div>` : ''}
        <div><strong>${avail.filter(p => p.bills).length}</strong><span>with bills included</span></div>
        <div><strong>1:1</strong><span>chat with the landlord</span></div>
      </div>
    </div>
    <div class="hero-art" aria-hidden="true">
      ${heroImgs.map((im, i) => `<figure class="polaroid p${i + 1}"><img src="${esc(im.thumb)}" alt="" width="640" height="853"></figure>`).join('')}
      ${allIncMin ? `<div class="hero-tag">${icon('bolt')}<span><strong>All-inclusive</strong> homes from £${allIncMin} pcm</span></div>` : ''}
    </div>
  </div>
</section>

<section class="search-wrap" aria-label="Search homes">
  <form class="wrap search" data-search role="search">
    <div class="field">
      <label for="f-max">Max rent</label>
      <select id="f-max" name="max">
        <option value="">Any price</option><option value="500">Up to £500</option><option value="600">Up to £600</option><option value="700">Up to £700</option><option value="800">Up to £800</option>
      </select>
    </div>
    <div class="field">
      <label for="f-type">Type</label>
      <select id="f-type" name="type">
        <option value="">Any type</option><option value="studio">Studio</option><option value="flat">One-bed flat</option><option value="room">Private room</option>
      </select>
    </div>
    <div class="field">
      <label for="f-area">Area</label>
      <select id="f-area" name="area">
        <option value="">All of Sheffield</option>${areas.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}
      </select>
    </div>
    <label class="toggle">
      <input type="checkbox" name="bills" value="1"><span class="toggle-ui" aria-hidden="true"></span><span>Bills included</span>
    </label>
    <button class="btn btn-primary search-btn" type="submit">${icon('arrow')}<span>Show homes</span></button>
  </form>
</section>

<section class="section" id="homes" aria-labelledby="homes-h">
  <div class="wrap">
    <div class="section-head">
      <div>
        <p class="eyebrow">Available now &amp; coming soon</p>
        <h2 id="homes-h">Homes to rent</h2>
        <p class="result-count" aria-live="polite" data-count></p>
      </div>
      <div class="field field-inline">
        <label for="f-sort">Sort</label>
        <select id="f-sort" data-sort-select>
          <option value="featured">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option>
        </select>
      </div>
    </div>
    <div class="grid" data-grid>
      ${props.map((p, i) => card(p, i)).join('')}
    </div>
    <div class="empty" data-empty hidden>
      <p><strong>No homes match those filters.</strong></p>
      <p>Try a higher budget or another area, or <a href="#contact">tell us what you're looking for</a>.</p>
      <button class="btn btn-ghost" type="button" data-reset>Clear filters</button>
    </div>
  </div>
</section>

<section class="section section-how" id="how" aria-labelledby="how-h">
  <div class="wrap">
    <p class="eyebrow">Simple and direct</p>
    <h2 id="how-h">How renting with us works</h2>
    <ol class="steps">
      <li class="step reveal" style="--d:0ms"><span class="step-n">01</span>${icon('camera')}<h3>Browse real photos</h3><p>Every listing shows the actual home, with prices and what's included.</p></li>
      <li class="step reveal" style="--d:80ms"><span class="step-n">02</span>${icon('chat')}<h3>Message the landlord</h3><p>Send an enquiry and get a private chat link. Replies appear there instantly.</p></li>
      <li class="step reveal" style="--d:160ms"><span class="step-n">03</span>${icon('key')}<h3>View &amp; move in</h3><p>Arrange a viewing, agree the details and pick up your keys.</p></li>
    </ol>
  </div>
</section>`;
  const og = collage[0] ? `/img/${collage[0].slug}/cover.jpg` : null;
  return layout(site, { body, page: 'home', ogImage: og });
}

function factRow(ic, label, value) {
  const ask = value === 'Ask landlord';
  return `<tr><th scope="row">${icon(ic)}${esc(label)}</th><td${ask ? ' class="ask"' : ''}>${ask ? `<a href="#enquire" class="ask-link">Ask landlord</a>` : esc(value)}</td></tr>`;
}

function listing(site, p, others, base) {
  const photos = p.photos;
  const c = cover(p);
  const billsText = p.bills === true ? 'Included' : p.bills === false ? 'Not included' : 'Ask landlord';
  const gallery = photos.length ? `
<div class="gallery g-${Math.min(photos.length, 5)}" data-gallery>
  ${photos.slice(0, 5).map((ph, i) => `<button type="button" class="g-item g-${i}" data-open="${i}" aria-label="Open photo ${i + 1} of ${photos.length}">
    <img src="${esc(i === 0 ? ph.src : ph.thumb)}" alt="${esc(p.title)}, photo ${i + 1}" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" width="${ph.w}" height="${ph.h}">
  </button>`).join('')}
  <button type="button" class="btn btn-light g-all" data-open="0">${icon('grid')}<span>View all ${photos.length} photos</span></button>
</div>` : `
<div class="gallery gallery-placeholder"><img src="${esc(p.placeholder)}" alt="Illustration: photos coming soon" width="1200" height="700"></div>`;

  const waBtn = site.whatsapp ? `<a class="btn btn-wa btn-block" href="${esc(waLink(site, `Hi, I'm interested in ${p.title} (${p.postcodeLabel || p.postcode}): ${base}/property/${p.slug}`))}" target="_blank" rel="noopener">${icon('whatsapp')}<span>WhatsApp the landlord</span></a>` : '';
  const body = `
<div class="wrap listing">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Homes</a><span aria-hidden="true">/</span><a href="/?area=${esc(p.areaKey)}#homes">${esc(p.area)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(p.title)}</span></nav>
  <header class="listing-head">
    <div>
      <div class="listing-badges">
        ${p.status === 'let' ? '<span class="pill pill-let">Let agreed</span>' : p.availableNow ? '<span class="pill pill-now">Available now</span>' : '<span class="pill">Available</span>'}
        ${p.roomsLabel ? `<span class="pill pill-brass">${esc(p.roomsLabel)}</span>` : ''}
        ${p.billsBadge ? `<span class="pill ${billsCls(p)}">${icon('bolt')}${esc(p.billsBadge)}</span>` : ''}
      </div>
      <h1>${esc(p.title)}</h1>
      <p class="listing-loc">${icon('pin')}${esc(loc(p))}</p>
    </div>
    <div class="listing-price-top"><span class="price-big">${p.price ? fmtPrice(p) : 'POA'}</span><span class="price-unit">${p.price ? 'pcm' + (p.pricePer ? ' ' + esc(p.pricePer) : '') : 'price on request'}</span></div>
  </header>
  ${gallery}
  <div class="listing-grid">
    <div class="listing-main">
      <ul class="quick">
        <li>${icon('home')}<span><strong>${esc(p.typeLabel)}</strong>Type</span></li>
        <li>${icon('bed')}<span><strong>${p.beds === 0 ? 'Studio' : p.beds}</strong>${p.beds === 0 ? 'Open plan' : 'Bedroom'}</span></li>
        <li>${icon('bath')}<span><strong>${p.baths}</strong>Bathroom</span></li>
        <li>${icon('bolt')}<span><strong>${p.bills === true ? (p.councilTax ? 'All incl.' : 'Included') : p.bills === false ? 'Not incl.' : 'Ask'}</strong>Bills</span></li>
      </ul>

      <section class="block reveal" aria-labelledby="about-h">
        <h2 id="about-h">About this home</h2>
        ${p.description.map(d => `<p>${esc(d)}</p>`).join('')}
        <ul class="ticks">${p.highlights.map(h => `<li>${icon('check')}${esc(h)}</li>`).join('')}</ul>
        ${p.photoNote ? `<p class="note">${icon('camera')}${esc(p.photoNote)}</p>` : ''}
      </section>

      <section class="block reveal" aria-labelledby="facts-h">
        <h2 id="facts-h">Key facts</h2>
        <table class="facts">
          <tbody>
            ${factRow('pound', 'Rent', p.price ? `£${p.price} per month${p.pricePer ? ' ' + p.pricePer : ''}` : 'Price on request')}
            ${factRow('bolt', 'Bills', billsText)}
            ${factRow('home', 'Council tax', p.councilTaxText)}
            ${factRow('shield', 'Deposit', p.deposit)}
            ${factRow('calendar', 'Available from', p.available)}
            ${factRow('clock', 'Minimum tenancy', p.minTenancy)}
            ${factRow('key', 'Property type', p.typeLabel)}
            ${factRow('bed', 'Bedrooms', p.beds === 0 ? 'Studio (open plan)' : String(p.beds))}
            ${factRow('bath', 'Bathrooms', p.bathsText || String(p.baths))}
            ${factRow('sofa', 'Furnishing', p.furnished)}
            ${factRow('car', 'Parking', p.parking)}
            ${factRow('users', 'Children', p.children)}
            ${factRow('paw', 'Pets', p.pets)}
            ${factRow('pin', 'Location', p.postcodeLabel || `${p.street ? p.street + ', ' : ''}${p.postcode} (${p.area})`)}
          </tbody>
        </table>
      </section>

      <section class="block reveal" aria-labelledby="map-h">
        <h2 id="map-h">Location</h2>
        <p class="muted">${esc(p.area)}, ${esc(p.postcodeLabel || p.postcode)}. The circle shows the approximate area, not the exact address.</p>
        <div class="map" id="map" role="region" aria-label="Map showing the approximate location"></div>
      </section>

      <section class="block block-enquire reveal" id="enquire" aria-labelledby="enq-h">
        <div class="contact-card-x">
          <div class="cx-head">
            <h2 id="enq-h">${icon('calendar')}<span data-cx-title>Request viewing</span></h2>
            <div class="cx-tabs" role="tablist" aria-label="Contact type">
              <button type="button" role="tab" class="cx-tab is-on" aria-selected="true" data-mode="viewing">${icon('calendar')}Request viewing</button>
              <button type="button" role="tab" class="cx-tab" aria-selected="false" data-mode="question">${icon('chat')}Ask a question</button>
            </div>
          </div>
          <div class="existing" data-existing hidden></div>
          <form class="enquiry" data-contact novalidate>
            <input type="hidden" name="property" value="${esc(p.slug)}">
            <input type="hidden" name="mode" value="viewing">
            <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
            <div class="who-summary" data-who-summary hidden>
              <p>From (<button type="button" class="linkbtn" data-edit="from">edit</button>): <strong data-who-name></strong> <span class="muted">(<span data-who-email></span>)</span></p>
              <p data-who-phone-row>My number (<button type="button" class="linkbtn" data-edit="phone">edit</button>): <strong data-who-phone></strong></p>
            </div>
            <div class="row2" data-who-from>
              <div class="field"><label for="e-name">Your name</label><input id="e-name" name="name" autocomplete="name" required maxlength="80"></div>
              <div class="field"><label for="e-email">Email</label><input id="e-email" name="email" type="email" autocomplete="email" required maxlength="160"></div>
            </div>
            <div class="field" data-who-phone-field><label for="e-phone">Phone number <span class="opt" data-phone-opt hidden>(optional)</span></label><input id="e-phone" name="phone" type="tel" autocomplete="tel" maxlength="30" placeholder="e.g. 07700 900123"></div>
            <div class="field" data-viewing-only>
              <label for="e-avail">When are you available for viewings? <span class="opt">(max 200 characters)</span></label>
              <input id="e-avail" name="availability" maxlength="200" placeholder="e.g. Weekday evenings after 6pm, or Saturday morning" autocomplete="off">
              <span class="counter" data-counter aria-live="polite">0 / 200</span>
            </div>
            <div class="prev-note" data-prev-note hidden>
              <p>${icon('sparkle')}<span>We've automatically included your last message to a landlord to help speed things up. Please check the details are still accurate and update anything before sending.</span></p>
              <button type="button" class="btn btn-ghost btn-sm" data-remove-prev>Remove previous enquiry message</button>
            </div>
            <div class="field"><label for="e-msg">Message</label><textarea id="e-msg" name="message" rows="5" maxlength="4000" placeholder="Introduce yourself: who'll be living there, your work or study, and when you'd like to move in."></textarea></div>
            <p class="form-error" role="alert" data-error hidden></p>
            <div class="cx-submit">
              <button class="btn btn-primary" type="submit">${icon('send')}<span data-submit-label>Request viewing</span></button>
              <p class="fineprint">You'll go straight to your private chat with the landlord. We'll email you a copy of the link. No account needed.</p>
            </div>
          </form>
        </div>
      </section>
    </div>

    <aside class="listing-side" aria-label="Price and contact">
      <div class="side-card">
        <p class="side-price">${p.price ? `${fmtPrice(p)} <span>pcm${p.pricePer ? ' ' + esc(p.pricePer) : ''}</span>` : 'Price on request'}</p>
        <p class="side-sub">${p.bills === true ? (p.councilTax ? 'Bills and council tax included' : 'Bills included · council tax separate') : p.bills === false ? 'Bills not included' : 'Ask about bills'}</p>
        <ul class="side-facts">
          <li>${icon('calendar')}<span>${esc(p.available === 'Ask landlord' ? 'Move-in date: ask landlord' : p.available)}</span></li>
          <li>${icon('shield')}<span>Deposit: ${esc(p.deposit.toLowerCase() === 'ask landlord' ? 'ask landlord' : p.deposit)}</span></li>
        </ul>
        ${p.status === 'let' ? '<p class="let-note">This home has been let. You can still message us about similar homes.</p>' : ''}
        <a class="btn btn-primary btn-block" href="#enquire" data-jump-enquire data-jump-mode="viewing">${icon('calendar')}<span>Request viewing</span></a>
        <a class="btn btn-light btn-block" href="#enquire" data-jump-enquire data-jump-mode="question">${icon('chat')}<span>Ask a question</span></a>
        ${waBtn}
        <a class="btn btn-light btn-block" href="${esc(mailLink(site, `Enquiry: ${p.title} (${p.postcodeLabel || p.postcode})`))}">${icon('mail')}<span>Email</span></a>
        <div class="side-contact"><div class="avatar avatar-sm" aria-hidden="true">JT</div><div><strong>${esc(site.contactName)}</strong><span>${esc(site.email)}</span>${site.whatsapp ? `<span>${esc(site.phoneDisplay)}</span>` : ''}</div></div>
      </div>
    </aside>
  </div>

  ${others.length ? `<section class="section more" aria-labelledby="more-h"><h2 id="more-h">More homes you might like</h2><div class="grid">${others.map((o, i) => card(o, i)).join('')}</div></section>` : ''}
</div>
<div class="mobile-cta" data-mobile-cta>
  <div><strong>${p.price ? fmtPrice(p) : 'POA'}</strong>${p.price ? `<span> pcm${p.pricePer ? ' ' + esc(p.pricePer) : ''}</span>` : ''}</div>
  <div class="mobile-cta-btns">
    ${site.whatsapp ? `<a class="btn btn-wa btn-icon" href="${esc(waLink(site, `Hi, I'm interested in ${p.title}: ${base}/property/${p.slug}`))}" target="_blank" rel="noopener" aria-label="WhatsApp the landlord">${icon('whatsapp')}</a>` : ''}
    <a class="btn btn-primary" href="#enquire" data-jump-enquire data-jump-mode="viewing">${icon('calendar')}<span>Request viewing</span></a>
  </div>
</div>
<dialog class="lightbox" data-lightbox aria-label="Photo viewer">
  <div class="lb-top"><span class="lb-count" data-lb-count></span><button type="button" class="lb-btn" data-lb-close aria-label="Close">${icon('close')}</button></div>
  <button type="button" class="lb-btn lb-prev" data-lb-prev aria-label="Previous photo">${icon('left')}</button>
  <figure class="lb-stage"><img data-lb-img alt=""></figure>
  <button type="button" class="lb-btn lb-next" data-lb-next aria-label="Next photo">${icon('right')}</button>
  <div class="lb-thumbs" data-lb-thumbs></div>
</dialog>`;
  return layout(site, {
    title: `${p.title}, ${p.priceLabel}`, description: `${p.typeLabel} to rent in ${p.area}, Sheffield ${p.postcode}. ${p.priceLabel}${p.billsBadge ? ', ' + p.billsBadge.toLowerCase() : ''}. ${p.short}.`,
    body, page: 'listing', ogImage: photos.length ? `${base}/img/${p.slug}/cover.jpg` : null, canonical: `${base}/property/${p.slug}`,
    data: { slug: p.slug, title: p.title, postcodeLabel: p.postcodeLabel || p.postcode, lat: p.lat, lng: p.lng, radius: p.radius, postcode: p.postcode, area: p.area, photos: photos.map(ph => ({ src: ph.src, thumb: ph.thumb, w: ph.w, h: ph.h })) },
  });
}

function chat(site, p, c) {
  const cv = p ? cover(p) : null;
  const body = `
<div class="wrap ms-page">
  <section class="ms-shell ms-tenant" aria-label="Conversation with the landlord">
    <header class="ms-head">
      <a class="ms-back" href="${p ? `/property/${esc(p.slug)}` : '/'}" aria-label="Back to the listing">${icon('left')}</a>
      <span class="ms-head-av">${LOGO}<span class="ms-dot" data-presence-dot hidden></span></span>
      <div class="ms-head-main">
        <strong>Khan Properties · Landlord</strong>
        <span class="ms-head-sub" data-presence>Usually replies within a day</span>
      </div>
      <div class="ms-head-actions">
        <span class="ms-conn" data-conn hidden>Reconnecting…</span>
        <button type="button" class="ms-iconbtn" data-notify hidden title="Notify me of replies" aria-label="Turn on reply notifications">${icon('bell')}</button>
        <button type="button" class="ms-iconbtn" data-info-toggle aria-expanded="false" aria-controls="ms-info" title="Conversation details" aria-label="Conversation details">${icon('key')}</button>
      </div>
    </header>
    ${p ? `<a class="ms-propbar" href="/property/${esc(p.slug)}"><img src="${esc(cv.thumb)}" alt="" width="72" height="54"><span><strong>${esc(p.title)}</strong><span>${esc(p.priceLabel)} · ${esc(p.postcodeLabel || p.postcode)}</span></span><span class="ms-viewing-pill" data-viewing-pill ${c.viewing_availability ? '' : 'hidden'}>${icon('calendar')}<span data-viewing-text>${esc(c.viewing_availability ? 'Viewing requested: ' + c.viewing_availability : '')}</span></span></a>` : ''}
    <div class="ms-info" id="ms-info" data-info hidden>
      <p>Hi ${esc(c.name)}, this is your private conversation. Bookmark or copy this link to come back from any device:</p>
      <div class="linkbox"><input type="text" readonly value="" data-chat-link aria-label="Your private conversation link"><button type="button" class="btn btn-light btn-sm" data-copy>${icon('copy')}<span>Copy</span></button></div>
    </div>
    <div class="ms-toast" data-toast role="status" hidden></div>
    <div class="ms-scroll" data-scroll>
      <ol class="ms-thread" data-thread aria-live="polite" aria-label="Messages"></ol>
      <div class="ms-row them ms-typing-row" data-typing hidden><span class="ms-av" aria-hidden="true"><span class="ms-av-logo">KP</span></span><div class="ms-bubble ms-typing" aria-label="The landlord is typing"><i></i><i></i><i></i></div></div>
    </div>
    <button type="button" class="ms-jump" data-jump hidden>${icon('arrow')}<span>New messages</span></button>
    <form class="ms-composer" data-composer>
      <label class="sr" for="c-msg">Write a message</label>
      <textarea id="c-msg" name="message" rows="1" placeholder="Aa: write a message" maxlength="4000" enterkeyhint="send"></textarea>
      <button class="ms-send" type="submit" aria-label="Send">${icon('send')}</button>
    </form>
    <p class="ms-hint">Enter to send · Shift+Enter for a new line</p>
    <p class="form-error" role="alert" data-error hidden></p>
  </section>
</div>`;
  return layout(site, { title: 'Your conversation', body, page: 'chat', noindex: true, bodyClass: 'ms-body', data: { token: c.token, slug: c.property_slug, title: p ? p.title : '', name: c.name } });
}

function adminLogin(site, error, convId) {
  const body = `
<div class="admin-login">
  <form class="login-card" method="post" action="/admin/login">
    <a class="brand" href="/">${LOGO}<span class="brand-text"><span class="brand-name">Khan Properties</span><span class="brand-sub">Landlord inbox</span></span></a>
    <h1>Sign in</h1>
    ${convId ? `<p class="login-note">Sign in to open the conversation.</p><input type="hidden" name="c" value="${parseInt(convId, 10)}">` : ''}
    ${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ''}
    <div class="field"><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus></div>
    <button class="btn btn-primary btn-block" type="submit">Sign in</button>
  </form>
</div>`;
  return layout(site, { title: 'Landlord sign in', body, page: 'admin', noindex: true, bodyClass: 'admin-login-body' });
}

function adminApp(site, info) {
  const body = `
<div class="admin" data-admin>
  <header class="admin-top">
    <a class="brand" href="/" target="_blank" rel="noopener">${LOGO}<span class="brand-text"><span class="brand-name">Khan Properties</span><span class="brand-sub">Landlord inbox</span></span></a>
    <div class="admin-top-r">
      <span class="ms-conn ms-conn-dark" data-conn hidden>Reconnecting…</span>
      <span class="unread-total" data-total hidden></span>
      <details class="ntfy-help"><summary>${icon('bell')}<span>Alerts</span></summary>
        <div>
          <p><strong>Email:</strong> <span data-email-status>…</span></p>
          <p><strong>Phone push (ntfy):</strong> install the ntfy app, tap + / Subscribe and enter the topic:</p><code>${esc(info.ntfyTopic || 'not configured')}</code>
          <p class="muted">Server: ${esc(info.ntfyServer)}</p>
          <button type="button" class="btn btn-light btn-sm" data-desktop-alerts hidden>Enable desktop notifications</button>
        </div>
      </details>
      <form method="post" action="/admin/logout"><button class="btn btn-ghost btn-sm" type="submit">Sign out</button></form>
    </div>
  </header>
  <div class="admin-body">
    <aside class="admin-side" aria-label="Conversations">
      <div class="ms-side-head">
        <h1>Chats</h1>
        <div class="tabs" role="tablist">
          <button role="tab" class="tab is-on" data-tab="inbox" aria-selected="true">Inbox <span class="count" data-inbox-count></span></button>
          <button role="tab" class="tab" data-tab="props" aria-selected="false">Properties</button>
        </div>
      </div>
      <div class="pane" data-pane="inbox">
        <div class="ms-search">
          <label class="sr" for="a-search">Search conversations</label>
          <input id="a-search" type="search" placeholder="Search name, email or property" data-search autocomplete="off">
          <label for="a-filter" class="sr">Filter by property</label><select id="a-filter" data-filter><option value="">All properties</option></select>
        </div>
        <ul class="ms-list" data-convs></ul>
      </div>
      <div class="pane" data-pane="props" hidden><ul class="prop-list" data-props></ul></div>
    </aside>
    <section class="admin-main" data-main aria-label="Conversation">
      <div class="admin-empty">${icon('chat', 'ic-xl')}<p>Select a conversation to read and reply.</p></div>
    </section>
  </div>
</div>`;
  return layout(site, { title: 'Landlord inbox', body, page: 'admin', noindex: true, bodyClass: 'admin-body-page' });
}

function notFound(site, msg) {
  const body = `<div class="wrap notfound"><p class="eyebrow">404</p><h1>We couldn't find that page.</h1><p class="muted">${esc(msg || 'The home may have been let, or the link is mistyped.')}</p><a class="btn btn-primary" href="/">${icon('home')}<span>See all homes</span></a></div>`;
  return layout(site, { title: 'Not found', body, page: 'notfound', noindex: true });
}

module.exports = { home, listing, chat, adminLogin, adminApp, notFound };
