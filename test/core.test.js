'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildReport, recapText, recapHtml, pdfFileName } = require('../src/lib/report');
const { romeToday, shiftMonth, isDate, isMonth, monthLabel } = require('../src/lib/dates');
const { parseResult, mapCategory, cleanMerchant } = require('../src/lib/ocr');
const { parsePrincipal } = require('../src/lib/auth');

const profile = { reportName: 'Michele Meniconi', sections: [{ id: 'corp', label: 'Carta aziendale' }, { id: 'pers', label: 'Spese Michele Meniconi' }] };
const R = (id, section, merchant, amount, createdAt, category = 'Bar') => ({ id, section, merchant, amount, createdAt, date: '2026-11-03', month: '2026-11', category, blob: 'x' });

test('numbers receipts per section in photo order', () => {
  const rep = buildReport(profile, [
    R('c', 'corp', 'Esselunga', 10, 300), R('a', 'corp', 'Bar Centrale', 2.5, 100),
    R('b', 'pers', 'Autogrill', 7.2, 200), R('d', 'gone', 'Vecchia sezione', 1, 50),
  ], '2026-11');
  assert.deepStrictEqual(rep.sections[0].items.map((r) => r.name), ['01 - Bar Centrale', '02 - Esselunga']);
  assert.deepStrictEqual(rep.sections[1].items.map((r) => r.name), ['01 - Autogrill']);
  assert.strictEqual(rep.sections[2].label, 'Altre spese');
  assert.strictEqual(rep.total, 20.7);
  assert.strictEqual(rep.count, 4);
  assert.match(recapText(rep), /TOTALE MESE: 20,70/);
  assert.match(recapHtml(rep), /Carta aziendale/);
  assert.strictEqual(pdfFileName(rep), 'Nota_spese_2026-11_Michele_Meniconi.pdf');
});

test('merchant names are sanitised', () => {
  const rep = buildReport(profile, [R('a', 'corp', 'Bar/Caffè: "Roma"', 1, 1)], '2026-11');
  assert.strictEqual(rep.sections[0].items[0].name, '01 - Bar Caffè Roma');
});

test('dates use the Rome calendar', () => {
  assert.strictEqual(romeToday(new Date('2026-11-30T23:30:00Z')).iso, '2026-12-01');
  assert.strictEqual(shiftMonth('2026-01', -1), '2025-12');
  assert.ok(isDate('2026-02-28') && !isDate('2026-02-30'));
  assert.ok(isMonth('2026-12') && !isMonth('2026-13'));
  assert.strictEqual(monthLabel('2026-11'), 'novembre 2026');
});

test('reads Document Intelligence receipt output', () => {
  const r = parseResult({ documents: [{ docType: 'receipt.retailMeal', fields: {
    MerchantName: { valueString: 'TRATTORIA DA MARIO S.R.L.' }, TransactionDate: { valueDate: '2026-11-12' },
    Total: { valueCurrency: { amount: 42.5, currencyCode: 'EUR' } } } }] });
  assert.deepStrictEqual(r, { merchant: 'TRATTORIA DA MARIO', date: '2026-11-12', amount: 42.5, category: 'Ristorante' });
  assert.strictEqual(parseResult({ documents: [{ fields: { Total: { content: '€ 1.234,50' } } }] }).amount, 1234.5);
  assert.strictEqual(parseResult({ documents: [] }).merchant, '');
  assert.strictEqual(mapCategory('Fuel'), 'Carburante');
  assert.strictEqual(cleanMerchant('Q8 Easy Spa\nVia Emilia 4'), 'Q8 Easy');
});

test('reads the Easy Auth principal', () => {
  const p = Buffer.from(JSON.stringify({ claims: [
    { typ: 'http://schemas.microsoft.com/identity/claims/objectidentifier', val: 'oid-1' },
    { typ: 'preferred_username', val: 'M.Rossi@Azienda.it' }, { typ: 'name', val: 'Mario Rossi' },
    { typ: 'http://schemas.microsoft.com/identity/claims/tenantid', val: 'tid-1' }] })).toString('base64');
  assert.deepStrictEqual(parsePrincipal(p), { oid: 'oid-1', email: 'm.rossi@azienda.it', name: 'Mario Rossi', tid: 'tid-1' });
});

test('getUser refuses principal headers when Easy Auth is off', () => {
  const { getUser } = require('../src/lib/auth');
  const req = { headers: new Map([['x-ms-client-principal', 'e30=']]) };
  delete process.env.WEBSITE_AUTH_ENABLED; delete process.env.DEV_USER_OID;
  assert.throws(() => getUser(req), /Accesso richiesto/);
});
