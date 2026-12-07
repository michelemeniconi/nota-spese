'use strict';
/* Nota Spese — web app. Talks only to its own /api (same origin, Microsoft sign-in by Azure).
   Every request carries the signed-in person's session: the data shown is always that account's own. */

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const money = (v) => eur.format(Number(v) || 0);
const fmtDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const shortDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }); };
const monthName = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const t = new Date(y, mo - 1 + d, 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null && k !== false) e.append(k); return e; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ---------- icons (static markup, no user data) ---------- */
const ICONS = {
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.4-2h5.6l1.4 2h1.3A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="m20.5 16-5-5-8.5 8.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  building: '<path d="M4 20.5V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5v15M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5v9M3 20.5h18M8 8h3M8 12h3M8 16h3"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  doc: '<path d="M14 3.5H7.5A2 2 0 0 0 5.5 5.5v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pause: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  swap: '<path d="M7 7.5h11l-3-3M17 16.5H6l3 3"/>',
  logout: '<path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14M10 16.5 5.5 12 10 7.5M5.5 12H15"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  send: '<path d="M20.5 3.5 10 14M20.5 3.5 14 20.5l-4-6.5-6.5-4z"/>',
  // categories
  food: '<path d="M7 3.5v7.5M4.5 3.5V8A2.5 2.5 0 0 0 7 10.5 2.5 2.5 0 0 0 9.5 8V3.5M7 11v9.5M17 20.5V3.5c-2 1-3.5 3.5-3.5 7 0 1.5.8 2.5 2 2.5H17"/>',
  cup: '<path d="M4.5 8.5h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM16.5 10h1.5a2.5 2.5 0 0 1 0 5h-1.9M8 3.5v2M12 3.5v2"/>',
  fuel: '<path d="M5 20.5v-14A2 2 0 0 1 7 4.5h6a2 2 0 0 1 2 2v14M3.5 20.5h13M5 10.5h10M15 8.5l3 2.5v6.5a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
  road: '<path d="M8 3.5 4.5 20.5M16 3.5l3.5 17M12 4.5v2.5M12 10.5v3M12 17v3"/>',
  parking: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M10 16.5v-9h3a2.75 2.75 0 0 1 0 5.5h-3"/>',
  train: '<rect x="5.5" y="3.5" width="13" height="13.5" rx="3"/><path d="M5.5 11h13M9 14h.01M15 14h.01M8.5 20.5 10 17M15.5 20.5 14 17"/>',
  bed: '<path d="M3.5 19v-12M3.5 15.5h17V19M20.5 15.5V12a3 3 0 0 0-3-3h-7v6.5"/><circle cx="7" cy="11.5" r="1.8"/>',
  cart: '<path d="M3.5 4.5h2l2.2 10.5h10l2-7.5H6.5"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="16.5" cy="19" r="1.3"/>',
  box: '<path d="M4 7.5 12 3.5l8 4v9l-8 4-8-4zM4 7.5l8 4 8-4M12 11.5v9"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.2 6.2a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8" cy="8" r="1.4"/>',
};
function ic(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ICONS.tag;
  return s;
}
function catIcon(c) {
  const k = String(c || '').toLowerCase();
  const map = [[/ristor|pranz|cena|pasti|food/, 'food'], [/bar|caff|colaz/, 'cup'], [/carbur|benz|gasol|fuel/, 'fuel'],
    [/pedagg|autostr|telepass/, 'road'], [/parchegg/, 'parking'], [/trasp|treno|taxi|volo|bus|metro|aere/, 'train'],
    [/hotel|allogg|albergo|b&b/, 'bed'], [/spesa|super|aliment/, 'cart'], [/material|cancell|forniture|attrezz/, 'box']];
  for (const [re, n] of map) if (re.test(k)) return n;
  return 'tag';
}

const COLOR_NAMES = { oceano: 'Oceano', smeraldo: 'Smeraldo', ambra: 'Ambra', viola: 'Viola', corallo: 'Corallo', grafite: 'Grafite', petrolio: 'Petrolio', rosa: 'Rosa' };
const cssCol = (c) => `var(--col-${c || 'oceano'})`;
const initials = (name) => {
  const w = String(name || '').replace(/[^\p{L}\s'-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
};
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

const state = { me: null, profile: null, palette: null, month: '', filter: 'all', report: null, sent: null, loading: true };

/* ---------- API ---------- */
function goLogin() {
  location.href = '/.auth/login/aad?post_login_redirect_uri=' + encodeURIComponent(location.pathname + location.search);
}
async function api(path, opts = {}) {
  let r;
  try {
    r = await fetch(path, { credentials: 'same-origin', redirect: 'manual', ...opts });
  } catch {
    throw new Error('Connessione assente. Controlla la rete e riprova.');
  }
  if (r.type === 'opaqueredirect' || r.status === 401) { goLogin(); throw new Error('Accesso scaduto: ti riporto al login.'); }
  if (!r.ok) {
    let msg = 'Operazione non riuscita.';
    try { msg = (await r.json()).error || msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  const ct = r.headers.get('content-type') || '';
  return ct.includes('json') ? r.json() : r.blob();
}
const jsonOpts = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/* ---------- theme ---------- */
function applyTheme(t) {
  const root = document.documentElement;
  if (t.mode && t.mode !== 'auto') root.dataset.theme = t.mode; else delete root.dataset.theme;
  root.style.setProperty('--acc', cssCol(t.accent));
  try { localStorage.setItem('ns-theme', JSON.stringify(t)); } catch { /* private mode */ }
}
const secOf = (id) => state.profile.sections.find((s) => s.id === id);
const secColor = (id) => cssCol((secOf(id) || {}).color || 'grafite');

let toastT;
function toast(msg, isErr) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  clearTimeout(toastT);
  if (!msg) return;
  const t = el('div', { className: 'toast' + (isErr ? ' err' : ''), textContent: msg, role: 'status' });
  document.body.append(t);
  toastT = setTimeout(() => t.remove(), isErr ? 6000 : 2800);
}

/* ---------- main view ---------- */
async function loadMonth() {
  state.loading = true; render();
  try {
    const d = await api(`/api/receipts?month=${state.month}`);
    state.report = d.report; state.sent = d.sent;
  } catch (e) { toast(e.message, true); state.report = null; }
  state.loading = false; render();
}

function sendStatusInfo() {
  const p = state.profile;
  if (state.sent) return { icon: 'check', text: `Inviata il ${new Date(state.sent.at).toLocaleDateString('it-IT')}` };
  if (p.autoSend && p.recipients.length) {
    const sendM = shiftMonth(state.month, 1);
    const [y, m] = sendM.split('-').map(Number);
    const when = new Date(y, m - 1, p.sendDay).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
    return { icon: 'clock', text: `Invio automatico il ${when}` };
  }
  return { icon: 'pause', text: 'Invio automatico spento' };
}

function render() {
  const p = state.profile;
  $('#monthLbl').textContent = monthName(state.month);
  const rep = state.report;
  const sections = rep ? rep.sections : p.sections.map((s) => ({ ...s, items: [], total: 0 }));
  const total = rep ? rep.total : 0;
  const count = rep ? rep.count : 0;

  // hero
  $('#heroLbl').textContent = `Totale di ${monthName(state.month).split(' ')[0]}`;
  $('#totAll').textContent = state.loading ? '…' : money(total);
  $('#heroSub').textContent = state.loading ? 'Carico…' : (count ? plural(count, 'scontrino', 'scontrini') : 'Ancora nessuno scontrino');
  const bar = $('#bar'); bar.innerHTML = '';
  for (const s of sections) if (s.total > 0) { const b = el('span'); b.style.cssText = `--c:${cssCol(s.color)};flex:${s.total}`; bar.append(b); }
  bar.hidden = !(total > 0);
  const lg = $('#legend'); lg.innerHTML = '';
  for (const s of sections) {
    const i = el('i'); i.style.setProperty('--c', cssCol(s.color));
    lg.append(el('span', {}, i, s.label, el('b', { className: 'mono', textContent: money(s.total) })));
  }
  const st = sendStatusInfo();
  const ss = $('#sendStatus'); ss.innerHTML = ''; ss.append(ic(st.icon), st.text);

  // filters
  if (state.filter !== 'all' && !sections.some((s) => s.id === state.filter)) state.filter = 'all';
  const fl = $('#filters'); fl.innerHTML = '';
  const mk = (id, label, n, color) => {
    const b = el('button', { className: 'filter', type: 'button' });
    if (color) { const d = el('i', { className: 'dot' }); d.style.setProperty('--c', color); b.append(d); }
    b.append(label, el('span', { className: 'n', textContent: String(n) }));
    b.setAttribute('aria-pressed', String(state.filter === id));
    b.onclick = () => { state.filter = id; render(); };
    fl.append(b);
  };
  mk('all', 'Tutte', count);
  for (const s of sections) mk(s.id, s.label, s.items.length, cssCol(s.color));

  // list
  const list = $('#list'); list.innerHTML = '';
  if (state.loading) { for (let i = 0; i < 3; i++) list.append(el('div', { className: 'skel' })); return; }
  const shown = state.filter === 'all' ? sections : sections.filter((s) => s.id === state.filter);
  const anyItems = shown.some((s) => s.items.length);
  if (!anyItems) {
    const cur = state.filter === 'all' ? null : shown[0];
    list.append(emptyState(cur));
    return;
  }
  for (const s of shown) {
    if (!s.items.length) continue;
    if (state.filter === 'all') list.append(el('div', { className: 'group-h' }, el('span', { textContent: s.label }), el('span', { className: 'mono', textContent: money(s.total) })));
    for (const r of s.items) list.append(receiptCard(r, s));
  }
}

function receiptCard(r, s) {
  const thumb = el('div', { className: 'thumb' }, ic(catIcon(r.category)),
    el('span', { className: 'badge', textContent: pad(r.n) }));
  thumb.style.setProperty('--c', cssCol(s.color));
  const img = el('img', { alt: '', loading: 'lazy', src: `/api/receipts/${encodeURIComponent(r.id)}/image` });
  img.onerror = () => img.remove();
  thumb.prepend(img);
  const meta = el('div', { className: 'meta' }, ic(catIcon(r.category)), el('span', { textContent: [shortDate(r.date), r.category].filter(Boolean).join(' · ') }));
  const card = el('button', { className: 'card', type: 'button' }, thumb,
    el('div', {}, el('div', { className: 'name', textContent: r.name.replace(/^\d+ - /, '') }), meta),
    el('div', { className: 'val', textContent: money(r.amount) }));
  card.style.setProperty('--c', cssCol(s.color));
  card.setAttribute('aria-label', `${r.name}, ${money(r.amount)}`);
  card.onclick = () => openEdit(r, s.id);
  return card;
}

function emptyState(sec) {
  const art = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  art.setAttribute('viewBox', '0 0 120 90'); art.setAttribute('aria-hidden', 'true');
  art.innerHTML = `<rect x="34" y="8" width="52" height="72" rx="6" fill="var(--surface-2)" stroke="var(--line)" stroke-width="2"/>
    <path d="M34 74l6.5 6 6.5-6 6.5 6 6.5-6 6.5 6 6.5-6 6.5 6 6.5-6" fill="none" stroke="var(--line)" stroke-width="2"/>
    <rect x="44" y="22" width="32" height="5" rx="2.5" fill="var(--acc)" opacity=".75"/>
    <rect x="44" y="35" width="22" height="4" rx="2" fill="var(--line)"/><rect x="44" y="45" width="28" height="4" rx="2" fill="var(--line)"/>
    <rect x="44" y="55" width="18" height="4" rx="2" fill="var(--line)"/>
    <circle cx="90" cy="62" r="15" fill="var(--acc)"/><path d="M84 62h12M90 56v12" stroke="var(--acc-ink, #fff)" stroke-width="3" stroke-linecap="round"/>`;
  return el('div', { className: 'empty' }, art,
    el('b', { textContent: sec ? `Nessuno scontrino in ${sec.label}` : 'Nessuno scontrino questo mese' }),
    el('span', { textContent: 'Tocca “Fotografa”: esercizio, data e importo vengono letti dalla foto.' }));
}

/* ---------- sheets ---------- */
let sheetLocked = false;
let draft = null;
function openSheet(build) {
  const s = $('#sheet'); s.innerHTML = ''; s.append(el('div', { className: 'grab' })); build(s);
  $('#veil').hidden = false; s.scrollTop = 0;
}
function closeSheet() { if (sheetLocked) return; $('#veil').hidden = true; $('#sheet').innerHTML = ''; draft = null; }
$('#veil').addEventListener('click', (e) => { if (e.target.id === 'veil') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#veil').hidden) closeSheet(); });
function sheetHead(title, extra) {
  const x = el('button', { className: 'x', type: 'button', 'aria-label': 'Chiudi' }, ic('x')); x.onclick = closeSheet;
  return el('div', { className: 'sheet-head' }, typeof title === 'string' ? el('h2', { textContent: title }) : title, el('div', { className: 'admin-nav' }, extra, x));
}
function inlineMsg(container) { const m = el('p', { className: 'note' }); container.append(m); return (t, isErr) => { m.textContent = t || ''; m.classList.toggle('err', !!isErr); }; }

function sectionPicker(selected, onPick) {
  const w = el('div', { className: 'seg', role: 'group' });
  for (const s of state.profile.sections) {
    const d = el('i', { className: 'dot' }); d.style.setProperty('--c', cssCol(s.color));
    const b = el('button', { type: 'button' }, d, s.label); b.style.setProperty('--c', cssCol(s.color));
    b.setAttribute('aria-pressed', String(s.id === selected));
    b.onclick = () => { onPick(s.id); w.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); };
    w.append(b);
  }
  return w;
}

function receiptFields(obj, onChange) {
  const w = el('div', { className: 'fields' });
  const es = el('input', { id: 'fMerchant', autocomplete: 'off', placeholder: 'Es. Autogrill Secchia Ovest', value: obj.merchant || '' });
  const da = el('input', { id: 'fDate', type: 'date', value: obj.date || '' });
  const im = el('input', { id: 'fAmount', inputMode: 'decimal', placeholder: '0,00', className: 'mono', value: obj.amount ? String(obj.amount).replace('.', ',') : '' });
  const cats = [...state.profile.categories];
  if (obj.category && !cats.includes(obj.category)) cats.push(obj.category);
  const ca = el('select', { id: 'fCategory' }, ...cats.map((c) => el('option', { textContent: c })));
  ca.value = obj.category && cats.includes(obj.category) ? obj.category : (cats.includes('Altro') ? 'Altro' : cats[0]);
  obj.category = ca.value;
  es.oninput = () => { obj.merchant = es.value; obj.touched = true; onChange(); };
  da.oninput = () => { obj.date = da.value; obj.touched = true; onChange(); };
  im.oninput = () => { obj.amount = im.value.replace(',', '.'); obj.touched = true; };
  ca.onchange = () => { obj.category = ca.value; };
  w.append(
    el('label', { className: 'f full' }, el('span', { textContent: 'Esercizio' }), es),
    el('label', { className: 'f' }, el('span', { textContent: 'Data' }), da),
    el('label', { className: 'f' }, el('span', { textContent: 'Importo €' }), im),
    el('label', { className: 'f full' }, el('span', { textContent: 'Categoria' }), ca));
  w.fill = (v) => {
    if (v.merchant) { es.value = v.merchant; obj.merchant = v.merchant; }
    if (v.date) { da.value = v.date; obj.date = v.date; }
    if (v.amount) { im.value = String(v.amount.toFixed(2)).replace('.', ','); obj.amount = v.amount; }
    if (v.category && cats.includes(v.category)) { ca.value = v.category; obj.category = v.category; }
    onChange();
  };
  return w;
}

function namePreview(box, label, obj, existingId) {
  const sec = secOf(obj.section);
  const m = (obj.date || '').slice(0, 7) || state.month;
  let n;
  if (state.report && state.report.month === m) {
    const items = state.report.sections.find((s) => s.id === obj.section)?.items || [];
    const mine = items.find((r) => r.id === existingId);
    n = mine ? mine.n : items.length + 1;
  }
  box.innerHTML = '';
  box.append(`${label} · ${sec ? sec.label : ''} · ${monthName(m)}\n`, el('b', { textContent: `${n ? pad(n) : 'NN'} - ${(obj.merchant || '').trim() || '…'}` }));
}

/* ---------- capture ---------- */
async function compress(file) {
  let src = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!src) src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const max = 1600, k = Math.min(1, max / Math.max(src.width, src.height));
  const cv = el('canvas', { width: Math.round(src.width * k), height: Math.round(src.height * k) });
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(src, 0, 0, cv.width, cv.height);
  return new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.8));
}

async function onPhoto(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const blob = await compress(file).catch(() => null);
  if (!blob) { toast('Non riesco ad aprire questa foto. Riprova con un’altra immagine.', true); return; }
  const startSection = state.filter !== 'all' ? state.filter : state.profile.sections[0].id;
  const d = draft = { blob, section: startSection, merchant: '', date: new Date().toISOString().slice(0, 10), amount: '', category: '', uploadId: null };
  let fields, msg, saveBtn, np;
  openSheet((s) => {
    np = el('div', { className: 'namepreview' });
    const upd = () => namePreview(np, 'Verrà salvato come', d);
    fields = receiptFields(d, upd);
    saveBtn = el('button', { className: 'btn primary', type: 'button', textContent: 'Salva scontrino', disabled: true });
    s.append(sheetHead('Nuovo scontrino'),
      el('img', { className: 'preview', alt: 'Foto dello scontrino', src: URL.createObjectURL(blob) }),
      el('div', { className: 'f' }, el('span', { textContent: 'Dove va questa spesa?' }), sectionPicker(d.section, (id) => { d.section = id; upd(); })));
    msg = inlineMsg(s);
    s.append(fields, np, saveBtn);
    upd();
  });
  const note = $('#sheet .note'); note.innerHTML = ''; note.append(el('span', { className: 'spin' }), 'Carico la foto e leggo lo scontrino…');
  try {
    const res = await api('/api/receipts/scan', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    if (draft !== d) return;
    d.uploadId = res.uploadId;
    if (res.suggestion && !d.touched) { fields.fill(res.suggestion); msg('Dati letti dallo scontrino: controllali prima di salvare.'); }
    else if (res.suggestion) msg('Dati letti: hai già modificato i campi, li lascio come li hai scritti.');
    else msg('Non sono riuscito a leggere lo scontrino: compila i campi a mano.');
    saveBtn.disabled = false;
  } catch (err) {
    if (draft !== d) return;
    msg(err.message, true);
    return;
  }
  saveBtn.onclick = async () => {
    saveBtn.disabled = true; sheetLocked = true; saveBtn.innerHTML = ''; saveBtn.append(el('span', { className: 'spin' }), 'Salvo…');
    try {
      const { receipt } = await api('/api/receipts', jsonOpts('POST', d));
      sheetLocked = false; closeSheet();
      state.month = receipt.month;
      if (state.filter !== 'all') state.filter = receipt.section;
      await loadMonth(); toast('Scontrino salvato.');
    } catch (err) {
      sheetLocked = false; saveBtn.disabled = false; saveBtn.textContent = 'Salva scontrino'; msg(err.message, true);
    }
  };
}
$('#camInput').addEventListener('change', onPhoto);
$('#galInput').addEventListener('change', onPhoto);

/* ---------- edit ---------- */
function openEdit(r, sectionId) {
  const obj = { section: sectionId, merchant: r.merchant, date: r.date, amount: r.amount, category: r.category };
  let confirmDel = false;
  openSheet((s) => {
    const np = el('div', { className: 'namepreview' });
    const upd = () => namePreview(np, 'Nome', obj, r.id);
    const save = el('button', { className: 'btn primary', type: 'button', textContent: 'Salva modifiche' });
    const del = el('button', { className: 'btn danger', type: 'button', textContent: 'Elimina' });
    s.append(sheetHead(r.name),
      el('img', { className: 'preview', alt: 'Foto dello scontrino', src: `/api/receipts/${encodeURIComponent(r.id)}/image` }),
      sectionPicker(obj.section, (id) => { obj.section = id; upd(); }),
      receiptFields(obj, upd), np);
    const msg = inlineMsg(s);
    s.append(el('div', { className: 'btns' }, save, del));
    upd();
    save.onclick = async () => {
      save.disabled = true;
      try { await api(`/api/receipts/${encodeURIComponent(r.id)}`, jsonOpts('PATCH', obj)); closeSheet(); await loadMonth(); toast('Modifiche salvate.'); }
      catch (e) { save.disabled = false; msg(e.message, true); }
    };
    del.onclick = async () => {
      if (!confirmDel) { confirmDel = true; del.textContent = 'Conferma eliminazione'; del.classList.add('armed'); return; }
      del.disabled = true;
      try { await api(`/api/receipts/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); closeSheet(); await loadMonth(); toast('Scontrino eliminato. Numerazione aggiornata.'); }
      catch (e) { del.disabled = false; msg(e.message, true); }
    };
  });
}

/* ---------- recap ---------- */
function recapText(rep) {
  const L = [rep.title.toUpperCase(), `Titolare: ${rep.person}`, ''];
  for (const s of rep.sections) {
    L.push(`${s.label.toUpperCase()} (${s.items.length} scontrini)`);
    if (!s.items.length) L.push('  nessuna spesa');
    for (const r of s.items) L.push(`  ${r.name}  ·  ${fmtDate(r.date)}  ·  ${money(r.amount)}`);
    L.push(`  Subtotale: ${money(s.total)}`, '');
  }
  L.push(`TOTALE MESE: ${money(rep.total)}`);
  if (rep.byCategory.length) { L.push('', 'Per categoria:'); for (const c of rep.byCategory) L.push(`  ${c.category}: ${money(c.amount)}`); }
  return L.join('\n');
}

async function downloadPdf(url, filename, msg) {
  msg('Preparo il PDF…');
  const blob = await api(url);
  const file = new File([blob], filename, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: filename }); msg('PDF pronto.'); return; } catch (e) { if (e.name === 'AbortError') { msg(''); return; } }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: filename }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  msg('PDF scaricato.');
}

function openRecap() {
  const rep = state.report; const month = state.month;
  if (!rep) return;
  openSheet((s) => {
    s.append(sheetHead('Recap · ' + monthName(month)));
    for (const sec of rep.sections) {
      const box = el('div', { className: 'rsec' },
        el('div', { className: 'h' }, el('span', { textContent: `${sec.label} (${sec.items.length})` }), el('span', { className: 'mono', textContent: money(sec.total) })));
      box.style.setProperty('--c', cssCol(sec.color));
      for (const r of sec.items) box.append(el('div', { className: 'rline' }, el('span', { textContent: `${r.name} · ${fmtDate(r.date)}` }), el('span', { className: 'mono', textContent: money(r.amount) })));
      if (!sec.items.length) box.append(el('div', { className: 'rline' }, el('span', { textContent: 'nessuna spesa' })));
      s.append(box);
    }
    s.append(el('div', { className: 'rtot' }, el('span', { textContent: 'Totale mese' }), el('span', { className: 'mono', textContent: money(rep.total) })));
    if (rep.byCategory.length) s.append(el('p', { className: 'note', textContent: 'Per categoria: ' + rep.byCategory.map((c) => `${c.category} ${money(c.amount)}`).join(' · ') }));

    const bPdf = el('button', { className: 'btn primary', type: 'button', disabled: !rep.count }, ic('download'), 'Scarica PDF');
    const bCopy = el('button', { className: 'btn', type: 'button' }, ic('copy'), 'Copia testo');
    const bSend = el('button', { className: 'btn', type: 'button' }, ic('send'), 'Invia email ora');
    s.append(el('div', { className: 'btns' }, bPdf, bCopy), bSend);
    const msg = inlineMsg(s);
    const who = (rep.person || 'utente').replace(/\s+/g, '_');
    if (state.sent) msg(`Già inviata il ${new Date(state.sent.at).toLocaleString('it-IT')} a ${state.sent.to} (${state.sent.mode}).`);
    bPdf.onclick = async () => { bPdf.disabled = true; try { await downloadPdf(`/api/report/${month}/pdf`, `Nota_spese_${month}_${who}.pdf`, msg); } catch (e) { msg(e.message, true); } bPdf.disabled = false; };
    bCopy.onclick = () => navigator.clipboard.writeText(recapText(rep)).then(() => msg('Recap copiato.'), () => msg('Copia non riuscita.', true));
    let confirm = false;
    bSend.onclick = async () => {
      const to = state.profile.recipients;
      if (!to.length) { msg('Imposta prima un destinatario in Impostazioni → Invio.', true); return; }
      if (!confirm) { confirm = true; bSend.lastChild.textContent = `Conferma invio a ${to.join(', ')}`; bSend.classList.add('primary'); return; }
      bSend.disabled = true; msg('Invio in corso dal tuo Outlook…');
      try { const r = await api(`/api/report/${month}/send`, { method: 'POST' }); msg(`Email inviata a ${r.to.join(', ')}.`); await loadMonth(); }
      catch (e) { msg(e.message, true); }
      bSend.disabled = false; bSend.lastChild.textContent = 'Invia email ora'; bSend.classList.remove('primary'); confirm = false;
    };
  });
}

/* ---------- account ---------- */
function openAccount() {
  const me = state.me;
  openSheet((s) => {
    const av = el('span', { className: 'avatar lg', textContent: initials(me.name) });
    s.append(sheetHead('Il tuo account'),
      el('div', { className: 'account' }, av, el('b', { textContent: me.name }), el('span', { className: 'muted', textContent: me.email })),
      el('div', { className: 'info' }, ic('shield'), el('div', {},
        el('b', { textContent: 'Questa è la tua nota spese personale.' }),
        el('div', { textContent: ' Scontrini, sezioni e impostazioni sono legati al tuo account Microsoft: li vedi solo tu' + (me.isAdmin ? ' (e gli amministratori, come te, nella vista Azienda).' : ' e gli amministratori dell’azienda.') + ' Ogni collega che entra con il proprio account ha la sua.' }))),
      el('a', { className: 'btn', href: '/.auth/logout?post_logout_redirect_uri=/' }, ic('swap'), 'Cambia account'),
      el('a', { className: 'linkbtn', href: '/.auth/logout?post_logout_redirect_uri=/' }, 'Esci'));
  });
}

/* ---------- settings ---------- */
function swatches(colors, selected, onPick, small) {
  const w = el('div', { className: 'swatches', role: 'radiogroup' });
  for (const c of colors) {
    const b = el('button', { className: 'sw' + (small ? ' sm' : ''), type: 'button', title: COLOR_NAMES[c] || c, 'aria-label': COLOR_NAMES[c] || c }, ic('check'));
    b.style.setProperty('--c', cssCol(c));
    b.setAttribute('aria-pressed', String(c === selected));
    b.onclick = () => { onPick(c); w.querySelectorAll('.sw').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); };
    w.append(b);
  }
  return w;
}

function openSettings(startTab = 'profilo') {
  const p = state.profile;
  const pal = state.palette;
  const d = {
    reportName: p.reportName || '', sections: p.sections.map((s) => ({ ...s })), categories: [...p.categories],
    theme: { ...p.theme }, recipients: p.recipients.join(', '), cc: p.cc.join(', '), sendDay: p.sendDay, autoSend: p.autoSend,
  };
  const original = { ...p.theme };
  let tab = startTab;
  let saved = false;
  openSheet((s) => {
    const tabsEl = el('div', { className: 'tabs', role: 'tablist' });
    const panel = el('div', { className: 'panel' });
    const TABS = [['profilo', 'Profilo'], ['aspetto', 'Aspetto'], ['sezioni', 'Sezioni'], ['categorie', 'Categorie'], ['invio', 'Invio']];
    const draw = () => {
      tabsEl.innerHTML = '';
      for (const [id, label] of TABS) {
        const b = el('button', { type: 'button', role: 'tab', textContent: label });
        b.setAttribute('aria-selected', String(id === tab));
        b.onclick = () => { tab = id; draw(); };
        tabsEl.append(b);
      }
      panel.innerHTML = '';
      PANELS[tab]();
    };
    const PANELS = {
      profilo() {
        const rn = el('input', { id: 'sReportName', value: d.reportName, maxLength: 80 });
        rn.oninput = () => { d.reportName = rn.value; };
        panel.append(
          el('label', { className: 'f' }, el('span', { textContent: 'Nome sulla nota spese' }), rn),
          el('p', { className: 'note', textContent: 'Compare nel titolo del PDF e nell’email. Di solito nome e cognome.' }),
          el('div', { className: 'info' }, ic('shield'), el('div', { textContent: `Sei entrato come ${state.me.email}. Questa nota spese è solo tua.` })));
      },
      aspetto() {
        panel.append(
          el('div', { className: 'f' }, el('span', { textContent: 'Colore principale' }),
            swatches(pal.accents, d.theme.accent, (c) => { d.theme.accent = c; applyTheme(d.theme); })),
          el('div', { className: 'f' }, el('span', { textContent: 'Tema' }), modeSeg()),
          el('p', { className: 'note', textContent: 'Il colore principale si usa anche nell’intestazione del PDF.' }));
      },
      sezioni() {
        panel.append(el('p', { className: 'note', textContent: 'Le sezioni tra cui scegli dopo ogni foto (fino a 6). La numerazione riparte da 01 in ogni sezione, ogni mese.' }));
        d.sections.forEach((sec, i) => {
          const inp = el('input', { value: sec.label, maxLength: 40, 'aria-label': `Nome sezione ${i + 1}` });
          inp.id = `sSec${i}`;
          inp.oninput = () => { sec.label = inp.value; };
          const rm = el('button', { className: 'btn small', type: 'button', disabled: d.sections.length < 2, 'aria-label': 'Rimuovi sezione' }, ic('x'));
          rm.onclick = () => { d.sections.splice(i, 1); draw(); };
          panel.append(el('div', { className: 'secrow' }, el('div', { className: 'r' }, inp, rm),
            swatches(pal.sectionColors, sec.color, (c) => { sec.color = c; }, true)));
        });
        if (d.sections.length < 6) {
          const add = el('button', { className: 'btn small', type: 'button' }, ic('plus'), 'Aggiungi sezione');
          add.onclick = () => {
            const used = new Set(d.sections.map((x) => x.color));
            d.sections.push({ id: '', label: 'Nuova sezione', color: pal.sectionColors.find((c) => !used.has(c)) || 'grafite' }); draw();
          };
          panel.append(add);
        }
      },
      categorie() {
        const chips = el('div', { className: 'chips' });
        d.categories.forEach((c, i) => {
          const rm = el('button', { type: 'button', 'aria-label': `Rimuovi ${c}`, disabled: d.categories.length < 2 }, ic('x'));
          rm.onclick = () => { d.categories.splice(i, 1); draw(); };
          chips.append(el('span', { className: 'chipx' }, ic(catIcon(c)), c, rm));
        });
        const inp = el('input', { placeholder: 'Nuova categoria', maxLength: 30, 'aria-label': 'Nuova categoria' });
        const add = el('button', { className: 'btn small', type: 'button' }, ic('plus'), 'Aggiungi');
        const doAdd = () => {
          const v = inp.value.trim();
          if (v && d.categories.length < 20 && !d.categories.some((x) => x.toLowerCase() === v.toLowerCase())) { d.categories.push(v); draw(); setTimeout(() => panel.querySelector('input')?.focus(), 0); }
        };
        add.onclick = doAdd; inp.onkeydown = (e) => { if (e.key === 'Enter') doAdd(); };
        panel.append(el('p', { className: 'note', textContent: 'Le categorie tra cui scegli per ogni scontrino (fino a 20). Il totale per categoria compare nel recap.' }),
          chips, el('div', { className: 'addrow' }, inp, add));
      },
      invio() {
        const to = el('input', { id: 'sTo', type: 'text', inputMode: 'email', placeholder: 'amministrazione@azienda.it', value: d.recipients });
        const cc = el('input', { id: 'sCc', type: 'text', inputMode: 'email', placeholder: 'facoltativo', value: d.cc });
        const day = el('select', { id: 'sDay' }, ...Array.from({ length: 28 }, (_, i) => el('option', { value: i + 1, textContent: `Giorno ${i + 1} del mese` })));
        day.value = String(d.sendDay);
        const auto = el('input', { id: 'sAuto', type: 'checkbox', checked: d.autoSend });
        to.oninput = () => { d.recipients = to.value; }; cc.oninput = () => { d.cc = cc.value; };
        day.onchange = () => { d.sendDay = Number(day.value); }; auto.onchange = () => { d.autoSend = auto.checked; };
        panel.append(
          el('label', { className: 'switch' }, el('span', { textContent: 'Invia in automatico la nota del mese precedente' }), auto),
          el('label', { className: 'f' }, el('span', { textContent: 'Destinatari (separati da virgola)' }), to),
          el('label', { className: 'f' }, el('span', { textContent: 'Copia conoscenza' }), cc),
          el('label', { className: 'f' }, el('span', { textContent: 'Giorno di invio' }), day),
          el('div', { className: 'info' }, ic('mail'), el('div', { textContent: `L’email parte dalla tua casella Outlook (${state.me.email}) con il recap e il PDF degli scontrini.` })));
      },
    };
    function modeSeg() {
      const w = el('div', { className: 'seg' });
      for (const [m, label] of [['auto', 'Automatico'], ['light', 'Chiaro'], ['dark', 'Scuro']]) {
        const b = el('button', { type: 'button', textContent: label });
        b.setAttribute('aria-pressed', String(d.theme.mode === m));
        b.onclick = () => { d.theme.mode = m; applyTheme(d.theme); w.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); };
        w.append(b);
      }
      return w;
    }
    const save = el('button', { className: 'btn primary', type: 'button', textContent: 'Salva impostazioni' });
    s.append(sheetHead('Impostazioni'), tabsEl, panel);
    const msg = inlineMsg(s);
    s.append(save);
    draw();
    save.onclick = async () => {
      save.disabled = true;
      try {
        const r = await api('/api/me/settings', jsonOpts('PUT', d));
        saved = true;
        state.profile = r.profile; applyTheme(r.profile.theme); closeSheet(); renderHeader(); await loadMonth(); toast('Impostazioni salvate.');
      } catch (e) { save.disabled = false; msg(e.message, true); }
    };
  });
  // If the sheet closes without saving, put the previous look back.
  const obs = new MutationObserver(() => { if ($('#veil').hidden) { obs.disconnect(); if (!saved) applyTheme(original); } });
  obs.observe($('#veil'), { attributes: true, attributeFilter: ['hidden'] });
}

/* ---------- first access ---------- */
function openWelcome() {
  const me = state.me; const p = state.profile;
  const d = { reportName: p.reportName || me.name, recipients: p.recipients.join(', '), theme: { ...p.theme } };
  openSheet((s) => {
    const rn = el('input', { id: 'wName', value: d.reportName, maxLength: 80 });
    const to = el('input', { id: 'wTo', type: 'text', inputMode: 'email', placeholder: 'amministrazione@azienda.it (facoltativo)', value: d.recipients });
    rn.oninput = () => { d.reportName = rn.value; }; to.oninput = () => { d.recipients = to.value; };
    const go = el('button', { className: 'btn primary', type: 'button', textContent: 'Inizia' });
    const notMe = el('a', { className: 'linkbtn', href: '/.auth/logout?post_logout_redirect_uri=/', textContent: `Non sei ${firstName(me.name)}? Cambia account` });
    s.append(
      el('div', { className: 'account' }, el('span', { className: 'avatar lg', textContent: initials(me.name) }),
        el('b', { textContent: `Ciao ${firstName(me.name)}!` }), el('span', { className: 'muted', textContent: me.email })),
      el('div', { className: 'info' }, ic('shield'), el('div', {}, el('b', { textContent: 'Questa è la tua nota spese personale.' }),
        el('div', { textContent: 'È legata al tuo account: scontrini e impostazioni li vedi solo tu e gli amministratori dell’azienda.' }))),
      el('label', { className: 'f' }, el('span', { textContent: 'Nome sulla nota spese' }), rn),
      el('label', { className: 'f' }, el('span', { textContent: 'A chi la mandi ogni mese?' }), to),
      el('div', { className: 'f' }, el('span', { textContent: 'Scegli il tuo colore' }),
        swatches(state.palette.accents, d.theme.accent, (c) => { d.theme.accent = c; applyTheme(d.theme); })));
    const msg = inlineMsg(s);
    s.append(go, notMe);
    go.onclick = async () => {
      go.disabled = true;
      try {
        const r = await api('/api/me/settings', jsonOpts('PUT', { ...d, onboarded: true }));
        state.profile = r.profile; applyTheme(r.profile.theme); sheetLocked = false; closeSheet(); renderHeader(); render();
        toast(r.profile.recipients.length ? 'Pronto! Attiva l’invio automatico da Impostazioni → Invio.' : 'Pronto! Fotografa il primo scontrino.');
      } catch (e) { go.disabled = false; msg(e.message, true); }
    };
  });
}

/* ---------- admin ---------- */
function openAdmin() {
  let month = state.month;
  openSheet((s) => {
    const title = el('h2');
    const prev = el('button', { className: 'x', type: 'button', 'aria-label': 'Mese precedente' }, ic('left'));
    const next = el('button', { className: 'x', type: 'button', 'aria-label': 'Mese successivo' }, ic('right'));
    const box = el('div', { className: 'people' });
    const tot = el('p', { className: 'note' });
    s.append(sheetHead(title, el('span', { className: 'admin-nav' }, prev, next)), tot, box);
    const msg = inlineMsg(s);
    const load = async () => {
      title.textContent = 'Azienda · ' + monthName(month);
      box.innerHTML = ''; for (let i = 0; i < 2; i++) box.append(el('div', { className: 'skel' }));
      try {
        const d = await api(`/api/admin/overview?month=${month}`);
        box.innerHTML = '';
        tot.textContent = `${plural(d.people.length, 'persona', 'persone')} · totale ${money(d.total)}`;
        if (!d.people.length) box.append(el('p', { className: 'note', textContent: 'Nessun utente ha ancora aperto l’app.' }));
        for (const p of d.people) {
          const b = el('button', { className: 'btn small', type: 'button', disabled: !p.count }, ic('download'), 'PDF');
          b.onclick = async () => { b.disabled = true; try { await downloadPdf(`/api/report/${month}/pdf?user=${encodeURIComponent(p.oid)}`, `Nota_spese_${month}_${p.name.replace(/\s+/g, '_')}.pdf`, msg); } catch (e) { msg(e.message, true); } b.disabled = false; };
          const sent = p.sent ? `inviata il ${new Date(p.sent.at).toLocaleDateString('it-IT')}` : (p.autoSend ? `invio automatico il giorno ${p.sendDay}` : 'invio automatico spento');
          box.append(el('div', { className: 'person' },
            el('span', { className: 'avatar', textContent: initials(p.name) }),
            el('div', {}, el('b', { textContent: p.name }), el('div', { className: 'note', textContent: `${plural(p.count, 'scontrino', 'scontrini')} · ${money(p.total)}` })), b,
            el('div', { className: 'meta', textContent: p.sections.map((x) => `${x.label}: ${money(x.total)}`).join(' · ') + ` — ${sent}` })));
        }
      } catch (e) { box.innerHTML = ''; msg(e.message, true); }
    };
    prev.onclick = () => { month = shiftMonth(month, -1); load(); };
    next.onclick = () => { month = shiftMonth(month, 1); load(); };
    load();
  });
}

/* ---------- boot ---------- */
function renderHeader() {
  const me = state.me;
  $('#avatar').textContent = initials(me.name);
  $('#hello').textContent = `Ciao ${firstName(me.name)} · ${me.email}`;
  $('#who').textContent = 'La tua nota spese';
  $('#btnAdmin').hidden = !me.isAdmin;
}

$('#btnSettings').append(ic('gear'));
$('#btnAdmin').append(ic('building'));
$('#prevM').append(ic('left'));
$('#nextM').append(ic('right'));
$('#btnRecap').append(ic('doc'), 'Recap');
$('#galBtn').prepend(ic('image'));
$('#camBtn').prepend(ic('camera'), 'Fotografa');

$('#prevM').onclick = () => { state.month = shiftMonth(state.month, -1); loadMonth(); };
$('#nextM').onclick = () => { state.month = shiftMonth(state.month, 1); loadMonth(); };
$('#btnRecap').onclick = openRecap;
$('#btnSettings').onclick = () => openSettings();
$('#btnAdmin').onclick = openAdmin;
$('#btnMe').onclick = openAccount;
$('#sendStatus').onclick = () => openSettings('invio');

(async () => {
  try {
    const me = await api('/api/me');
    state.me = me.user; state.profile = me.profile; state.palette = me.palette;
    state.month = me.today.slice(0, 7);
    applyTheme(me.profile.theme);
    renderHeader();
    if (!me.features.ocr) toast('Lettura automatica non attiva: i campi vanno compilati a mano.', true);
    await loadMonth();
    if (!me.profile.onboarded) openWelcome();
  } catch (e) { toast(e.message, true); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
