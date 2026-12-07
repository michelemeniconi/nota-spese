'use strict';
// Builds the numbered monthly report for one person. This is the single place
// where receipts get their order number and name ("01 - Esercizio").

const { monthLabelCap, fmtDate } = require('./dates');

const CATEGORIES = ['Ristorante', 'Bar', 'Carburante', 'Pedaggi', 'Parcheggio', 'Trasporti',
  'Hotel', 'Spesa', 'Materiali', 'Altro'];

const ACCENTS = ['oceano', 'smeraldo', 'ambra', 'viola', 'corallo', 'grafite'];
const SECTION_COLORS = ['oceano', 'ambra', 'smeraldo', 'viola', 'corallo', 'petrolio', 'rosa', 'grafite'];
// Print colours for the PDF (light theme values).
const PRINT_COLORS = { oceano: '#1f5f8b', smeraldo: '#1e7a5a', ambra: '#b5651d', viola: '#6b4fa3', corallo: '#c2412d',
  grafite: '#3a4552', petrolio: '#2f7a85', rosa: '#a33a5c' };

const DEFAULT_SECTIONS = [
  { id: 'corp', label: 'Carta aziendale' },
  { id: 'pers', label: 'Spese personali' },
];

const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const money = (v) => eur.format(Number(v) || 0).replace(/ /g, ' ');
const pad2 = (n) => String(n).padStart(2, '0');

function cleanName(s) {
  return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }

/**
 * @param {object} profile  person settings (sections, reportName)
 * @param {object[]} receipts  receipts of that month (any order)
 * @param {string} month  YYYY-MM
 */
function buildReport(profile, receipts, month) {
  const sections = (profile.sections && profile.sections.length ? profile.sections : DEFAULT_SECTIONS)
    .map((s) => ({ id: s.id, label: s.label, color: s.color, items: [], total: 0 }));
  const byId = Object.fromEntries(sections.map((s) => [s.id, s]));

  // Receipts whose section was removed from the settings are kept in a fallback group,
  // so nothing silently disappears from a report.
  for (const r of receipts) {
    let s = byId[r.section];
    if (!s) {
      s = byId.__other || (byId.__other = { id: '__other', label: 'Altre spese', items: [], total: 0 });
      if (!sections.includes(s)) sections.push(s);
    }
    s.items.push(r);
  }

  const byCategory = {};
  let total = 0;
  for (const s of sections) {
    s.items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id)));
    s.items = s.items.map((r, i) => ({ ...r, n: i + 1, name: `${pad2(i + 1)} - ${cleanName(r.merchant) || 'Esercizio'}` }));
    s.total = round2(s.items.reduce((t, r) => t + (Number(r.amount) || 0), 0));
    total += s.total;
    for (const r of s.items) byCategory[r.category || 'Altro'] = round2((byCategory[r.category || 'Altro'] || 0) + Number(r.amount || 0));
  }

  return {
    month,
    title: `Nota spese ${monthLabelCap(month)}`,
    person: profile.reportName || profile.displayName || '',
    accent: PRINT_COLORS[(profile.theme && profile.theme.accent) || 'oceano'] || PRINT_COLORS.oceano,
    sections,
    total: round2(total),
    count: sections.reduce((t, s) => t + s.items.length, 0),
    byCategory: Object.entries(byCategory).sort((a, b) => b[1] - a[1]).map(([category, amount]) => ({ category, amount })),
  };
}

function recapText(rep) {
  const L = [`${rep.title.toUpperCase()}`, `Titolare: ${rep.person}`, ''];
  for (const s of rep.sections) {
    L.push(`${s.label.toUpperCase()} (${s.items.length} scontrini)`);
    if (!s.items.length) L.push('  nessuna spesa');
    for (const r of s.items) L.push(`  ${r.name}  ·  ${fmtDate(r.date)}  ·  ${money(r.amount)}`);
    L.push(`  Subtotale: ${money(s.total)}`, '');
  }
  L.push(`TOTALE MESE: ${money(rep.total)}`);
  if (rep.byCategory.length) {
    L.push('', 'Per categoria:');
    for (const c of rep.byCategory) L.push(`  ${c.category}: ${money(c.amount)}`);
  }
  return L.join('\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function recapHtml(rep, note) {
  const td = 'style="padding:4px 10px;border-bottom:1px solid #e3e7ec"';
  const tdr = 'style="padding:4px 10px;border-bottom:1px solid #e3e7ec;text-align:right;white-space:nowrap"';
  let h = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#18212b">`;
  h += `<h2 style="margin:0 0 4px">${esc(rep.title)}</h2><p style="margin:0 0 16px;color:#5d6a78">${esc(rep.person)}</p>`;
  if (note) h += `<p>${esc(note)}</p>`;
  for (const s of rep.sections) {
    h += `<h3 style="margin:18px 0 6px">${esc(s.label)} <span style="color:#5d6a78;font-weight:normal">(${s.items.length})</span></h3>`;
    h += `<table style="border-collapse:collapse;min-width:420px">`;
    if (!s.items.length) h += `<tr><td ${td} colspan="4">Nessuna spesa</td></tr>`;
    for (const r of s.items) {
      h += `<tr><td ${td}>${esc(r.name)}</td><td ${td}>${esc(fmtDate(r.date))}</td><td ${td}>${esc(r.category)}</td><td ${tdr}>${esc(money(r.amount))}</td></tr>`;
    }
    h += `<tr><td ${td} colspan="3"><b>Subtotale</b></td><td ${tdr}><b>${esc(money(s.total))}</b></td></tr></table>`;
  }
  h += `<p style="font-size:16px;margin-top:18px"><b>Totale mese: ${esc(money(rep.total))}</b></p>`;
  if (rep.byCategory.length) {
    h += `<p style="color:#5d6a78;margin-bottom:4px">Per categoria</p><ul style="margin-top:0">`;
    for (const c of rep.byCategory) h += `<li>${esc(c.category)}: ${esc(money(c.amount))}</li>`;
    h += `</ul>`;
  }
  return h + `</div>`;
}

function pdfFileName(rep) {
  const who = cleanName(rep.person).replace(/\s+/g, '_') || 'utente';
  return `Nota_spese_${rep.month}_${who}.pdf`;
}

module.exports = { CATEGORIES, DEFAULT_SECTIONS, ACCENTS, SECTION_COLORS, PRINT_COLORS, buildReport, recapText, recapHtml, money, cleanName, round2, pdfFileName, esc };
