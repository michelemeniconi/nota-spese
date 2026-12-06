'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('zlib');
const { PDFDocument } = require('pdf-lib');
const { buildPdf } = require('../src/lib/pdf');
const { buildReport } = require('../src/lib/report');

// Minimal valid JPEG generated once via PIL in the test fixture.
const fs = require('fs');
const path = require('path');
const JPEG = fs.readFileSync(path.join(__dirname, 'fixture.jpg'));

const profile = { reportName: 'Mario Rossi', sections: [{ id: 'corp', label: 'Carta aziendale' }, { id: 'pers', label: 'Spese personali' }] };
const items = [
  { id: 'a', section: 'corp', merchant: 'Caffè Ñandú 😀 中', amount: 3.2, createdAt: 1, date: '2026-11-02', month: '2026-11', category: 'Bar', blob: 'ok' },
  { id: 'b', section: 'pers', merchant: 'Hotel Bellavista', amount: 120, createdAt: 2, date: '2026-11-05', month: '2026-11', category: 'Hotel', blob: 'missing' },
];

test('PDF has a summary page plus one page per receipt, survives odd text and missing photos', async () => {
  const rep = buildReport(profile, items, '2026-11');
  const bytes = await buildPdf(rep, async (b) => { if (b === 'missing') throw new Error('404'); return JPEG; });
  const doc = await PDFDocument.load(bytes);
  assert.strictEqual(doc.getPageCount(), 3);
  fs.writeFileSync(path.join(__dirname, '..', 'test-output.pdf'), bytes);
});

test('mail: small attachment goes inline, large one uses an upload session, then sends', async () => {
  process.env.GRAPH_TENANT_ID = 't'; process.env.GRAPH_CLIENT_ID = 'c'; process.env.GRAPH_CLIENT_SECRET = 's';
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body });
    const ok = (body, status = 200) => ({ ok: true, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (String(url).includes('/oauth2/')) return ok({ access_token: 'tok', expires_in: 3600 });
    if (String(url).endsWith('/messages')) return ok({ id: 'draft1' }, 201);
    if (String(url).endsWith('/createUploadSession')) return ok({ uploadUrl: 'https://outlook.office.com/upload/1' }, 201);
    if (String(url).startsWith('https://outlook.office.com/upload')) return ok({}, 200);
    if (String(url).endsWith('/send')) return ok(null, 202);
    return ok({}, 201);
  };
  delete require.cache[require.resolve('../src/lib/mail')];
  const { sendMail } = require('../src/lib/mail');

  await sendMail({ fromOid: 'oid-1', to: ['a@b.it'], subject: 's', html: '<p>x</p>', attachment: { name: 'f.pdf', bytes: Buffer.alloc(1000) } });
  const small = calls.splice(0);
  assert.deepStrictEqual(small.map((c) => `${c.method} ${c.url.replace('https://graph.microsoft.com/v1.0', '')}`).slice(1), [
    'POST /users/oid-1/messages', 'POST /users/oid-1/messages/draft1/attachments', 'POST /users/oid-1/messages/draft1/send']);

  await sendMail({ fromOid: 'oid-1', to: ['a@b.it'], subject: 's', html: '<p>x</p>', attachment: { name: 'f.pdf', bytes: Buffer.alloc(7 * 1024 * 1024) } });
  const puts = calls.filter((c) => c.method === 'PUT');
  assert.strictEqual(puts.length, 3);
  assert.strictEqual(puts[0].headers['Content-Range'], `bytes 0-3145727/${7 * 1024 * 1024}`);
  assert.strictEqual(puts[2].headers['Content-Range'], `bytes 6291456-7340031/${7 * 1024 * 1024}`);
  assert.ok(!('Authorization' in puts[0].headers));
  assert.ok(calls.some((c) => c.url.endsWith('/createUploadSession')));
  assert.ok(calls.at(-1).url.endsWith('/send'));
});
