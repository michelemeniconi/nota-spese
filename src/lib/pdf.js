'use strict';
// PDF: summary page(s) followed by one page per receipt with its photo.

const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { fmtDate } = require('./dates');
const { money } = require('./report');

const A4 = [595.28, 841.89];
const M = 46;
const INK = rgb(0.094, 0.129, 0.169);
const MUTED = rgb(0.365, 0.416, 0.471);
const LINE = rgb(0.85, 0.87, 0.9);
const hex = (h) => { const n = parseInt(String(h || '#18212b').slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const { PRINT_COLORS } = require('./report');

// Standard PDF fonts only cover WinAnsi; replace anything else so a stray emoji
// or non-Latin character in a merchant name never breaks the whole PDF.
function makeSafe(font) {
  const cache = new Map();
  const encodable = (t) => { try { font.widthOfTextAtSize(t, 10); return true; } catch { return false; } };
  const conv = (ch) => {
    if (encodable(ch)) return ch;
    const plain = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return plain && plain !== ch && encodable(plain) ? plain : '?';
  };
  return (s) => Array.from(String(s ?? '')).map((ch) => {
    if (!cache.has(ch)) cache.set(ch, conv(ch));
    return cache.get(ch);
  }).join('');
}

function fit(text, font, size, maxW) {
  if (font.widthOfTextAtSize(text, size) <= maxW) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t + '…', size) > maxW) t = t.slice(0, -1);
  return t + '…';
}

/**
 * @param {object} rep  output of buildReport
 * @param {(blobName:string)=>Promise<Buffer>} loadPhoto
 */
async function buildPdf(rep, loadPhoto) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(rep.title + ' - ' + rep.person);
  pdf.setAuthor(rep.person);
  pdf.setCreator('Nota Spese');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const safe = makeSafe(font);
  const W = A4[0];

  let page = pdf.addPage(A4);
  let y = A4[1] - M;
  const text = (t, x, size, f = font, color = INK, opts = {}) => {
    let s = safe(t);
    if (opts.maxW) s = fit(s, f, size, opts.maxW);
    const dx = opts.right ? f.widthOfTextAtSize(s, size) : 0;
    page.drawText(s, { x: x - dx, y, size, font: f, color });
  };
  const newPage = () => { page = pdf.addPage(A4); y = A4[1] - M; };
  const need = (h) => { if (y - h < M) newPage(); };

  const ACC = hex(rep.accent);
  page.drawRectangle({ x: 0, y: A4[1] - 8, width: W, height: 8, color: ACC });
  text(rep.title, M, 22, bold, ACC); y -= 20;
  text(rep.person, M, 12, font, MUTED); y -= 34;

  const cols = { name: M, date: 318, cat: 392, amt: W - M };
  for (const s of rep.sections) {
    need(60);
    page.drawRectangle({ x: M, y: y - 1, width: 4, height: 12, color: hex(PRINT_COLORS[s.color] || rep.accent) });
    text(`${s.label}  (${s.items.length})`, M + 10, 13, bold); y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE }); y -= 16;
    if (!s.items.length) { text('Nessuna spesa', M, 10, font, MUTED); y -= 16; }
    for (const r of s.items) {
      need(18);
      text(r.name, cols.name, 10, font, INK, { maxW: cols.date - cols.name - 10 });
      text(fmtDate(r.date), cols.date, 10);
      text(r.category || '', cols.cat, 10, font, MUTED, { maxW: cols.amt - cols.cat - 70 });
      text(money(r.amount), cols.amt, 10, font, INK, { right: true });
      y -= 16;
    }
    need(30);
    text('Subtotale', M, 10, bold); text(money(s.total), cols.amt, 10, bold, INK, { right: true }); y -= 30;
  }
  need(40);
  page.drawLine({ start: { x: M, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 1.5, color: INK });
  text('Totale mese', M, 14, bold); text(money(rep.total), cols.amt, 14, bold, INK, { right: true }); y -= 30;
  if (rep.byCategory.length) {
    need(20 + rep.byCategory.length * 14);
    text('Per categoria', M, 10, bold, MUTED); y -= 15;
    for (const c of rep.byCategory) { text(c.category, M, 10, font, MUTED); text(money(c.amount), 220, 10, font, MUTED, { right: true }); y -= 14; }
  }

  for (const s of rep.sections) {
    for (const r of s.items) {
      newPage();
      page.drawRectangle({ x: 0, y: A4[1] - 8, width: W, height: 8, color: hex(PRINT_COLORS[s.color] || rep.accent) });
      text(`${s.label}  ·  ${r.name}`, M, 14, bold, INK, { maxW: W - 2 * M }); y -= 18;
      text(`${fmtDate(r.date)}  ·  ${r.category}  ·  ${money(r.amount)}`, M, 11, font, MUTED); y -= 16;
      try {
        const img = await pdf.embedJpg(await loadPhoto(r.blob));
        const maxW = W - 2 * M, maxH = y - M;
        const k = Math.min(maxW / img.width, maxH / img.height, 1.5);
        const w = img.width * k, h = img.height * k;
        page.drawImage(img, { x: (W - w) / 2, y: y - h, width: w, height: h });
      } catch {
        y -= 10; text('Foto dello scontrino non disponibile.', M, 11, font, MUTED);
      }
    }
  }
  return Buffer.from(await pdf.save());
}

module.exports = { buildPdf };
