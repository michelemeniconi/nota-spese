'use strict';
const { app } = require('@azure/functions');
const crypto = require('crypto');
const { getUser, HttpError } = require('../lib/auth');
const store = require('../lib/store');
const { buildReport, cleanName, round2, pdfFileName, ACCENTS, SECTION_COLORS } = require('../lib/report');
const { isMonth, isDate, romeToday } = require('../lib/dates');
const { readReceipt, configured: ocrConfigured } = require('../lib/ocr');
const { buildPdf } = require('../lib/pdf');
const { configured: mailConfigured } = require('../lib/mail');
const { sendMonthlyReport } = require('../lib/sendReport');

const MAX_IMAGE = 8 * 1024 * 1024;
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const json = (body, status = 200) => ({ status, jsonBody: body, headers: { 'Cache-Control': 'no-store' } });

function route(handler) {
  return async (request, context) => {
    try {
      const user = getUser(request);
      return await handler(request, context, user);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      context.error(e);
      return json({ error: 'Errore del server. Riprova tra poco.' }, 500);
    }
  };
}

async function readJson(request) {
  try { return await request.json(); } catch { throw new HttpError(400, 'Dati non validi.'); }
}

function sectionIds(profile) { return profile.sections.map((s) => s.id); }

function validateReceipt(body, profile) {
  const merchant = cleanName(body.merchant);
  const amount = round2(String(body.amount).replace(',', '.'));
  if (!merchant) throw new HttpError(400, 'Inserisci il nome dell\'esercizio.');
  if (!(amount > 0) || amount > 100000) throw new HttpError(400, 'Inserisci un importo valido.');
  if (!isDate(body.date)) throw new HttpError(400, 'Inserisci una data valida.');
  if (!sectionIds(profile).includes(body.section)) throw new HttpError(400, 'Scegli una sezione.');
  const category = profile.categories.includes(body.category) ? body.category : (profile.categories.includes('Altro') ? 'Altro' : profile.categories[0]);
  return { merchant, amount, date: body.date, month: body.date.slice(0, 7), section: body.section, category };
}

/* ---------- me & settings ---------- */
app.http('me', {
  route: 'api/me', methods: ['GET'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const profile = await store.getProfile(user);
    return json({
      user: { name: user.name, email: user.email, isAdmin: user.isAdmin },
      profile, today: romeToday().iso, palette: { accents: ACCENTS, sectionColors: SECTION_COLORS },
      features: { ocr: ocrConfigured(), mail: mailConfigured() },
    });
  }),
});

app.http('settings', {
  route: 'api/me/settings', methods: ['PUT'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const b = await readJson(req);
    const p = await store.getProfile(user);
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);

    if (has('reportName')) p.reportName = cleanName(b.reportName) || user.name;
    if (has('recipients')) p.recipients = list(b.recipients).slice(0, 10);
    if (has('cc')) p.cc = list(b.cc).slice(0, 10);
    for (const a of [...p.recipients, ...p.cc]) if (!EMAIL_RE.test(a)) throw new HttpError(400, `Indirizzo email non valido: ${a}`);
    if (has('sendDay')) {
      const d = Math.trunc(Number(b.sendDay));
      if (!(d >= 1 && d <= 28)) throw new HttpError(400, 'Il giorno di invio va da 1 a 28.');
      p.sendDay = d;
    }
    if (has('autoSend')) p.autoSend = !!b.autoSend;
    if (p.autoSend && !p.recipients.length) throw new HttpError(400, 'Per l\'invio automatico serve almeno un destinatario.');

    if (has('sections')) {
      const sections = [];
      for (const s of (Array.isArray(b.sections) ? b.sections : []).slice(0, 6)) {
        const label = cleanName(s.label).slice(0, 40);
        if (!label) continue;
        const id = /^[a-z0-9]{2,12}$/.test(s.id || '') ? s.id : crypto.randomBytes(4).toString('hex');
        const color = SECTION_COLORS.includes(s.color) ? s.color : SECTION_COLORS[sections.length % SECTION_COLORS.length];
        if (!sections.some((x) => x.id === id)) sections.push({ id, label, color });
      }
      if (!sections.length) throw new HttpError(400, 'Serve almeno una sezione.');
      p.sections = sections;
    }
    if (has('categories')) {
      const cats = [];
      for (const c of (Array.isArray(b.categories) ? b.categories : []).slice(0, 20)) {
        const v = cleanName(c).slice(0, 30);
        if (v && !cats.some((x) => x.toLowerCase() === v.toLowerCase())) cats.push(v);
      }
      if (!cats.length) throw new HttpError(400, 'Serve almeno una categoria.');
      p.categories = cats;
    }
    if (has('theme')) {
      const t = b.theme || {};
      p.theme = {
        accent: ACCENTS.includes(t.accent) ? t.accent : p.theme.accent,
        mode: ['auto', 'light', 'dark'].includes(t.mode) ? t.mode : p.theme.mode,
      };
    }
    if (has('onboarded')) p.onboarded = !!b.onboarded;
    await store.saveProfile(p);
    return json({ profile: p });
  }),
});

/* ---------- receipts ---------- */
app.http('receiptsList', {
  route: 'api/receipts', methods: ['GET'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const month = req.query.get('month');
    if (!isMonth(month)) throw new HttpError(400, 'Mese non valido.');
    const profile = await store.getProfile(user);
    const receipts = await store.listReceipts(user.oid, month);
    const sent = await store.getSend(month, user.oid);
    return json({ report: buildReport(profile, receipts, month), sent: sent ? { at: sent.at, to: sent.to, mode: sent.mode } : null });
  }),
});

app.http('receiptsScan', {
  route: 'api/receipts/scan', methods: ['POST'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const buf = Buffer.from(await req.arrayBuffer());
    if (!buf.length || buf.length > MAX_IMAGE) throw new HttpError(400, 'Foto troppo grande o vuota.');
    if (!(buf[0] === 0xff && buf[1] === 0xd8)) throw new HttpError(400, 'La foto deve essere in formato JPEG.');
    const uploadId = crypto.randomUUID();
    await store.putPhoto(`${user.oid}/${uploadId}.jpg`, buf);
    let suggestion = null;
    try { suggestion = await readReceipt(buf, (m) => ctx.warn(m)); } catch (e) { ctx.warn('OCR: ' + e.message); }
    return json({ uploadId, suggestion });
  }),
});

app.http('receiptsCreate', {
  route: 'api/receipts', methods: ['POST'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const b = await readJson(req);
    const profile = await store.getProfile(user);
    const v = validateReceipt(b, profile);
    if (!/^[0-9a-f-]{36}$/.test(b.uploadId || '')) throw new HttpError(400, 'Foto mancante.');
    const blob = `${user.oid}/${b.uploadId}.jpg`;
    if (!(await store.photoExists(blob))) throw new HttpError(400, 'Foto non trovata: scattala di nuovo.');
    const r = { id: `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`, ...v, blob, createdAt: Date.now() };
    await store.saveReceipt(user.oid, r);
    return json({ receipt: r }, 201);
  }),
});

app.http('receiptsItem', {
  route: 'api/receipts/{id}', methods: ['PATCH', 'DELETE'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const id = req.params.id;
    const existing = await store.getReceipt(user.oid, id);
    if (!existing) throw new HttpError(404, 'Scontrino non trovato.');
    if (req.method === 'DELETE') {
      await store.deleteReceipt(user.oid, id);
      await store.deletePhoto(existing.blob).catch(() => {});
      return json({ ok: true });
    }
    const profile = await store.getProfile(user);
    const v = validateReceipt({ ...existing, ...(await readJson(req)) }, profile);
    const r = { ...existing, ...v };
    await store.saveReceipt(user.oid, r);
    return json({ receipt: r });
  }),
});

app.http('receiptImage', {
  route: 'api/receipts/{id}/image', methods: ['GET'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const owner = await ownerFor(req, user);
    const r = await store.getReceipt(owner, req.params.id);
    if (!r) throw new HttpError(404, 'Scontrino non trovato.');
    const body = await store.getPhoto(r.blob);
    return { status: 200, body, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } };
  }),
});

/* ---------- report ---------- */
async function ownerFor(req, user) {
  const other = req.query.get('user');
  if (!other || other === user.oid) return user.oid;
  if (!user.isAdmin) throw new HttpError(403, 'Solo gli amministratori possono vedere le spese di altri.');
  return other;
}

app.http('reportPdf', {
  route: 'api/report/{month}/pdf', methods: ['GET'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const month = req.params.month;
    if (!isMonth(month)) throw new HttpError(400, 'Mese non valido.');
    const owner = await ownerFor(req, user);
    const profile = owner === user.oid ? await store.getProfile(user) : await store.getProfileByOid(owner);
    if (!profile) throw new HttpError(404, 'Utente non trovato.');
    const rep = buildReport(profile, await store.listReceipts(owner, month), month);
    const pdf = await buildPdf(rep, (b) => store.getPhoto(b));
    return { status: 200, body: pdf, headers: {
      'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="${pdfFileName(rep)}"` } };
  }),
});

app.http('reportSend', {
  route: 'api/report/{month}/send', methods: ['POST'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    const month = req.params.month;
    if (!isMonth(month)) throw new HttpError(400, 'Mese non valido.');
    const profile = await store.getProfile(user);
    if (!profile.recipients.length) throw new HttpError(400, 'Imposta almeno un destinatario nelle impostazioni.');
    try {
      const res = await sendMonthlyReport(profile, month, 'manuale');
      return json({ ok: true, ...res });
    } catch (e) {
      ctx.error(e);
      throw new HttpError(502, 'Email non inviata: ' + e.message);
    }
  }),
});

/* ---------- admin ---------- */
app.http('adminOverview', {
  route: 'api/admin/overview', methods: ['GET'], authLevel: 'anonymous',
  handler: route(async (req, ctx, user) => {
    if (!user.isAdmin) throw new HttpError(403, 'Area riservata agli amministratori.');
    const month = req.query.get('month');
    if (!isMonth(month)) throw new HttpError(400, 'Mese non valido.');
    const [profiles, sends] = await Promise.all([store.listProfiles(), store.listSends(month)]);
    const sentBy = Object.fromEntries(sends.map((s) => [s.rowKey, s]));
    const people = [];
    for (const p of profiles) {
      const rep = buildReport(p, await store.listReceipts(p.oid, month), month);
      people.push({
        oid: p.oid, name: p.reportName || p.displayName, email: p.email, count: rep.count, total: rep.total,
        sections: rep.sections.map((s) => ({ label: s.label, count: s.items.length, total: s.total })),
        autoSend: p.autoSend, sendDay: p.sendDay, recipients: p.recipients,
        sent: sentBy[p.oid] ? { at: sentBy[p.oid].at, mode: sentBy[p.oid].mode } : null,
      });
    }
    people.sort((a, b) => a.name.localeCompare(b.name, 'it'));
    return json({ month, people, total: round2(people.reduce((t, p) => t + p.total, 0)) });
  }),
});
