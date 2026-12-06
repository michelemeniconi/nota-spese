'use strict';
/* Nota Spese — web app. Talks only to its own /api (same origin, Microsoft sign-in by Azure). */

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const money = (v) => eur.format(Number(v) || 0);
const fmtDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const monthName = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }); };
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const t = new Date(y, mo - 1 + d, 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) if (k != null) e.append(k); return e; };

const state = { me: null, profile: null, categories: [], month: '', tab: null, report: null, sent: null, loading: true };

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

/* ---------- section colours ---------- */
function secStyle(id) {
  const i = Math.max(0, state.profile.sections.findIndex((s) => s.id === id)) % 6;
  return `--c:var(--s${i});--cs:var(--s${i}-soft)`;
}

function showStatus(msg, ms) {
  const s = $('#status');
  if (!msg) { s.hidden = true; return; }
  s.textContent = msg; s.hidden = false;
  if (ms) setTimeout(() => { if (s.textContent === msg) s.hidden = true; }, ms);
}

/* ---------- main view ---------- */
async function loadMonth() {
  state.loading = true; render();
  try {
    const d = await api(`/api/receipts?month=${state.month}`);
    state.report = d.report; state.sent = d.sent;
  } catch (e) { showStatus(e.message); state.report = null; }
  state.loading = false; render();
}

function render() {
  $('#monthLbl').textContent = monthName(state.month);
  const tabs = $('#tabs'); tabs.innerHTML = '';
  const rep = state.report;
  const sections = rep ? rep.sections : state.profile.sections.map((s) => ({ ...s, items: [], total: 0 }));
  if (!sections.some((s) => s.id === state.tab)) state.tab = sections[0].id;
  for (const s of sections) {
    const b = el('button', { className: 'tot', type: 'button' },
      el('span', { className: 'lbl', textContent: s.label }),
      el('span', { className: 'amt mono', textContent: money(s.total) }),
      el('span', { className: 'cnt', textContent: `${s.items.length} scontrin${s.items.length === 1 ? 'o' : 'i'}` }));
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(s.id === state.tab)); b.style.cssText = secStyle(s.id);
    b.onclick = () => { state.tab = s.id; render(); };
    tabs.append(b);
  }
  $('#totAll').textContent = money(rep ? rep.total : 0);
  $('#sentLbl').textContent = state.sent
    ? `Totale mese · inviata il ${new Date(state.sent.at).toLocaleDateString('it-IT')}`
    : 'Totale mese';

  const list = $('#list'); list.innerHTML = '';
  const cur = sections.find((s) => s.id === state.tab);
  if (state.loading) list.append(el('div', { className: 'empty' }, el('b', { textContent: 'Carico gli scontrini…' })));
  else if (!cur.items.length) {
    list.append(el('div', { className: 'empty' },
      el('b', { textContent: `Nessuno scontrino in ${cur.label}` }),
      el('span', { textContent: 'Tocca “Fotografa scontrino”: esercizio, data e importo vengono letti dalla foto.' })));
  }
  for (const r of cur.items) {
    const img = el('img', { className: 'thumb', alt: '', loading: 'lazy', src: `/api/receipts/${encodeURIComponent(r.id)}/image` });
    const n = el('span', { className: 'n', textContent: pad(r.n) }); n.style.cssText = secStyle(cur.id);
    const row = el('button', { className: 'row', type: 'button' }, img,
      el('div', {}, el('div', { className: 'name' }, n, r.name.replace(/^\d+ - /, '')),
        el('div', { className: 'meta', textContent: [fmtDate(r.date), r.category].filter(Boolean).join(' · ') })),
      el('div', { className: 'val', textContent: money(r.amount) }));
    row.onclick = () => openEdit(r, cur.id);
    list.append(row);
  }
  const p = state.profile;
  $('#autoNote').textContent = p.autoSend && p.recipients.length
    ? `Il giorno ${p.sendDay} di ogni mese la nota spese del mese precedente parte in automatico dal tuo Outlook verso ${p.recipients.join(', ')}.`
    : 'Invio automatico spento: attivalo in ⚙︎ Impostazioni.';
}

/* ---------- sheets ---------- */
let sheetLocked = false;
function openSheet(build) { const s = $('#sheet'); s.innerHTML = ''; build(s); $('#veil').hidden = false; }
function closeSheet() { if (sheetLocked) return; $('#veil').hidden = true; $('#sheet').innerHTML = ''; draft = null; }
$('#veil').addEventListener('click', (e) => { if (e.target.id === 'veil') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#veil').hidden) closeSheet(); });
function sheetHead(title, closeLabel = 'Chiudi') {
  const x = el('button', { className: 'chip', type: 'button', textContent: closeLabel }); x.onclick = closeSheet;
  return el('div', { className: 'sheet-head' }, el('h2', { textContent: title }), x);
}
function inlineMsg(container) { const m = el('div', { className: 'note' }); container.append(m); return (t, isErr) => { m.textContent = t || ''; m.classList.toggle('err', !!isErr); }; }

function sectionPicker(selected, onPick) {
  const w = el('div', { className: 'seg' });
  for (const s of state.profile.sections) {
    const b = el('button', { type: 'button', textContent: s.label }); b.style.cssText = secStyle(s.id);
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
  const ca = el('select', { id: 'fCategory' }, ...state.categories.map((c) => el('option', { textContent: c })));
  ca.value = obj.category || 'Altro';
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
    if (v.category) { ca.value = v.category; obj.category = v.category; }
    onChange();
  };
  return w;
}

function predictedName(obj, existingId) {
  const sec = state.profile.sections.find((s) => s.id === obj.section);
  const m = (obj.date || '').slice(0, 7) || state.month;
  let n;
  const sameMonth = state.report && state.report.month === m;
  const items = sameMonth ? (state.report.sections.find((s) => s.id === obj.section)?.items || []) : null;
  if (items) {
    const mine = items.find((r) => r.id === existingId);
    n = mine ? mine.n : items.length + 1;
  }
  const name = (obj.merchant || '').trim() || '…';
  return `${sec ? sec.label : ''} · ${monthName(m)}\n${n ? pad(n) : 'NN'} - ${name}`;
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

let draft = null;
$('#camInput').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const blob = await compress(file).catch(() => null);
  if (!blob) { showStatus('Non riesco ad aprire questa foto. Riprova con un’altra immagine.', 5000); return; }
  const d = draft = { blob, section: state.tab, merchant: '', date: new Date().toISOString().slice(0, 10), amount: '', category: 'Altro', uploadId: null };
  let fields, msg, saveBtn, np;
  openSheet((s) => {
    const upd = () => { np.textContent = 'Verrà salvato come:\n' + predictedName(d); };
    np = el('div', { className: 'namepreview' });
    fields = receiptFields(d, upd);
    saveBtn = el('button', { className: 'btn primary', type: 'button', textContent: 'Salva scontrino', disabled: true });
    s.append(sheetHead('Nuovo scontrino', 'Annulla'),
      el('img', { className: 'preview', alt: 'Foto dello scontrino', src: URL.createObjectURL(blob) }),
      el('div', { className: 'f' }, el('span', { textContent: 'Dove va questa spesa?' }), sectionPicker(d.section, (id) => { d.section = id; upd(); })));
    msg = inlineMsg(s);
    s.append(fields, np, saveBtn);
    upd();
  });
  msg('');
  $('#sheet .note').innerHTML = '<span class="spin"></span>Carico la foto e leggo lo scontrino…';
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
    saveBtn.disabled = true; sheetLocked = true; saveBtn.innerHTML = '<span class="spin"></span>Salvo…';
    try {
      const { receipt } = await api('/api/receipts', jsonOpts('POST', d));
      sheetLocked = false; closeSheet();
      state.month = receipt.month; state.tab = receipt.section;
      await loadMonth(); showStatus('Scontrino salvato.', 2500);
    } catch (err) {
      sheetLocked = false; saveBtn.disabled = false; saveBtn.textContent = 'Salva scontrino'; msg(err.message, true);
    }
  };
});

/* ---------- edit ---------- */
function openEdit(r, sectionId) {
  const obj = { section: sectionId, merchant: r.merchant, date: r.date, amount: r.amount, category: r.category };
  let confirmDel = false;
  openSheet((s) => {
    const np = el('div', { className: 'namepreview' });
    const upd = () => { np.textContent = 'Nome:\n' + predictedName(obj, r.id); };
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
      try { await api(`/api/receipts/${encodeURIComponent(r.id)}`, jsonOpts('PATCH', obj)); closeSheet(); await loadMonth(); showStatus('Modifiche salvate.', 2500); }
      catch (e) { save.disabled = false; msg(e.message, true); }
    };
    del.onclick = async () => {
      if (!confirmDel) { confirmDel = true; del.textContent = 'Conferma eliminazione'; return; }
      del.disabled = true;
      try { await api(`/api/receipts/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); closeSheet(); await loadMonth(); showStatus('Scontrino eliminato. La numerazione è stata aggiornata.', 3000); }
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
    const pre = el('pre', { className: 'recap', textContent: recapText(rep) });
    const bPdf = el('button', { className: 'btn primary', type: 'button', textContent: 'Scarica PDF', disabled: !rep.count });
    const bCopy = el('button', { className: 'btn', type: 'button', textContent: 'Copia recap' });
    const bSend = el('button', { className: 'btn', type: 'button', textContent: 'Invia email ora' });
    s.append(sheetHead('Recap ' + monthName(month)), pre, el('div', { className: 'btns' }, bPdf, bCopy, bSend));
    const msg = inlineMsg(s);
    const who = (rep.person || 'utente').replace(/\s+/g, '_');
    if (state.sent) msg(`Già inviata il ${new Date(state.sent.at).toLocaleString('it-IT')} a ${state.sent.to} (${state.sent.mode}).`);
    bPdf.onclick = async () => { bPdf.disabled = true; try { await downloadPdf(`/api/report/${month}/pdf`, `Nota_spese_${month}_${who}.pdf`, msg); } catch (e) { msg(e.message, true); } bPdf.disabled = false; };
    bCopy.onclick = () => navigator.clipboard.writeText(pre.textContent).then(() => msg('Recap copiato.'), () => msg('Copia non riuscita: seleziona il testo a mano.', true));
    let confirm = false;
    bSend.onclick = async () => {
      const to = state.profile.recipients;
      if (!to.length) { msg('Imposta prima un destinatario in ⚙︎ Impostazioni.', true); return; }
      if (!confirm) { confirm = true; bSend.textContent = `Conferma invio a ${to.join(', ')}`; return; }
      bSend.disabled = true; msg('Invio in corso dal tuo Outlook…');
      try { const r = await api(`/api/report/${month}/send`, { method: 'POST' }); msg(`Email inviata a ${r.to.join(', ')}.`); await loadMonth(); }
      catch (e) { msg(e.message, true); }
      bSend.disabled = false; bSend.textContent = 'Invia email ora'; confirm = false;
    };
  });
}

/* ---------- settings ---------- */
function openSettings() {
  const p = state.profile;
  const sections = p.sections.map((s) => ({ ...s }));
  openSheet((s) => {
    const rn = el('input', { id: 'sReportName', value: p.reportName || '' });
    const secBox = el('div', { className: 'fields' });
    const drawSections = () => {
      secBox.innerHTML = '';
      sections.forEach((sec, i) => {
        const inp = el('input', { value: sec.label, maxLength: 40, 'aria-label': `Nome sezione ${i + 1}` });
        inp.id = `sSec${i}`;
        inp.oninput = () => { sec.label = inp.value; };
        const rm = el('button', { className: 'btn small', type: 'button', textContent: 'Rimuovi', disabled: sections.length < 2 });
        rm.onclick = () => { sections.splice(i, 1); drawSections(); };
        const dot = el('span', { className: 'dot' }); dot.style.cssText = `--c:var(--s${i % 6})`;
        secBox.append(el('div', { className: 'secrow full' }, dot, inp, rm));
      });
      if (sections.length < 6) {
        const add = el('button', { className: 'btn small', type: 'button', textContent: '+ Aggiungi sezione' });
        add.onclick = () => { sections.push({ id: '', label: 'Nuova sezione' }); drawSections(); };
        secBox.append(el('div', { className: 'full' }, add));
      }
    };
    drawSections();
    const to = el('input', { id: 'sTo', type: 'text', inputMode: 'email', placeholder: 'amministrazione@azienda.it', value: p.recipients.join(', ') });
    const cc = el('input', { id: 'sCc', type: 'text', inputMode: 'email', placeholder: 'facoltativo', value: p.cc.join(', ') });
    const day = el('select', { id: 'sDay' }, ...Array.from({ length: 28 }, (_, i) => el('option', { value: i + 1, textContent: `Giorno ${i + 1}` })));
    day.value = String(p.sendDay);
    const auto = el('input', { id: 'sAuto', type: 'checkbox', checked: p.autoSend });
    const save = el('button', { className: 'btn primary', type: 'button', textContent: 'Salva impostazioni' });
    s.append(sheetHead('Impostazioni'),
      el('h3', { textContent: 'Intestazione' }),
      el('label', { className: 'f' }, el('span', { textContent: 'Nome sulla nota spese' }), rn),
      el('h3', { textContent: 'Sezioni' }),
      el('p', { className: 'note', textContent: 'Le sezioni tra cui scegli dopo ogni foto. La numerazione degli scontrini riparte da 01 in ogni sezione, ogni mese.' }),
      secBox,
      el('h3', { textContent: 'Invio email' }),
      el('div', { className: 'fields' },
        el('label', { className: 'f full' }, el('span', { textContent: 'Destinatari (separati da virgola)' }), to),
        el('label', { className: 'f full' }, el('span', { textContent: 'Copia conoscenza' }), cc),
        el('label', { className: 'f full' }, el('span', { textContent: 'Giorno di invio' }), day)),
      el('label', { className: 'switch' }, auto, 'Invia in automatico la nota spese del mese precedente'),
      el('p', { className: 'note', textContent: `L’email parte dalla tua casella Outlook (${state.me.email}) con il recap e il PDF degli scontrini.` }));
    const msg = inlineMsg(s);
    const logout = el('a', { href: '/.auth/logout?post_logout_redirect_uri=/', textContent: 'Esci dall’account', className: 'note' });
    s.append(save, logout);
    save.onclick = async () => {
      save.disabled = true;
      try {
        const body = { reportName: rn.value, sections, recipients: to.value, cc: cc.value, sendDay: Number(day.value), autoSend: auto.checked };
        const r = await api('/api/me/settings', jsonOpts('PUT', body));
        state.profile = r.profile; closeSheet(); await loadMonth(); renderHeader(); showStatus('Impostazioni salvate.', 2500);
      } catch (e) { save.disabled = false; msg(e.message, true); }
    };
  });
}

/* ---------- admin ---------- */
function openAdmin() {
  let month = state.month;
  openSheet((s) => {
    const title = el('h2');
    const prev = el('button', { className: 'chip icon', type: 'button', textContent: '‹', 'aria-label': 'Mese precedente' });
    const next = el('button', { className: 'chip icon', type: 'button', textContent: '›', 'aria-label': 'Mese successivo' });
    const close = el('button', { className: 'chip', type: 'button', textContent: 'Chiudi' }); close.onclick = closeSheet;
    const box = el('div', { className: 'people' });
    const tot = el('p', { className: 'note' });
    s.append(el('div', { className: 'sheet-head' }, title, el('div', { className: 'btns' }, prev, next, close)), tot, box);
    const msg = inlineMsg(s);
    const load = async () => {
      title.textContent = 'Azienda · ' + monthName(month);
      box.innerHTML = ''; box.append(el('div', { className: 'person' }, el('span', { textContent: 'Carico…' })));
      try {
        const d = await api(`/api/admin/overview?month=${month}`);
        box.innerHTML = '';
        tot.textContent = `${d.people.length} persone · totale ${money(d.total)}`;
        if (!d.people.length) box.append(el('div', { className: 'person' }, el('span', { textContent: 'Nessun utente ha ancora aperto l’app.' })));
        for (const p of d.people) {
          const b = el('button', { className: 'btn small', type: 'button', textContent: 'PDF', disabled: !p.count });
          b.onclick = async () => { b.disabled = true; try { await downloadPdf(`/api/report/${month}/pdf?user=${encodeURIComponent(p.oid)}`, `Nota_spese_${month}_${p.name.replace(/\s+/g, '_')}.pdf`, msg); } catch (e) { msg(e.message, true); } b.disabled = false; };
          const sent = p.sent ? `inviata il ${new Date(p.sent.at).toLocaleDateString('it-IT')}` : (p.autoSend ? `invio automatico il giorno ${p.sendDay}` : 'invio automatico spento');
          box.append(el('div', { className: 'person' },
            el('div', {}, el('b', { textContent: p.name }), el('div', { className: 'note', textContent: `${p.count} scontrini · ${money(p.total)}` })), b,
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
  $('#who').textContent = state.profile.reportName || state.me.name;
  $('#btnAdmin').hidden = !state.me.isAdmin;
}

$('#prevM').onclick = () => { state.month = shiftMonth(state.month, -1); loadMonth(); };
$('#nextM').onclick = () => { state.month = shiftMonth(state.month, 1); loadMonth(); };
$('#btnRecap').onclick = openRecap;
$('#btnSettings').onclick = openSettings;
$('#btnAdmin').onclick = openAdmin;

(async () => {
  try {
    const me = await api('/api/me');
    state.me = me.user; state.profile = me.profile; state.categories = me.categories;
    state.month = me.today.slice(0, 7);
    if (!me.features.ocr) showStatus('Lettura automatica degli scontrini non attiva: i campi vanno compilati a mano.');
    renderHeader();
    await loadMonth();
  } catch (e) { showStatus(e.message); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
