'use strict';
// Receipt reading with Azure AI Document Intelligence, prebuilt-receipt model (v4.0, 2024-11-30).
// Returns suggestions only; the person always confirms the fields before saving.

const API_VERSION = '2024-11-30';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function configured() {
  return !!(process.env.DOCINTEL_ENDPOINT && process.env.DOCINTEL_KEY);
}

function mapCategory(type) {
  const t = String(type || '').toLowerCase();
  if (/meal|restaurant|food|dining/.test(t)) return 'Ristorante';
  if (/hotel|lodging/.test(t)) return 'Hotel';
  if (/fuel|gas|energy|petrol/.test(t)) return 'Carburante';
  if (/parking/.test(t)) return 'Parcheggio';
  if (/toll/.test(t)) return 'Pedaggi';
  if (/transport|taxi|travel|train|flight/.test(t)) return 'Trasporti';
  if (/supplies|retail/.test(t)) return 'Materiali';
  return 'Altro';
}

function cleanMerchant(s) {
  return String(s || '').split(/\r?\n/)[0]
    .replace(/\b(s\.?\s?r\.?\s?l\.?s?|s\.?\s?p\.?\s?a\.?|s\.?\s?n\.?\s?c\.?|s\.?\s?a\.?\s?s\.?)\b\.?/gi, '')
    .replace(/\s+/g, ' ').replace(/[\s,.-]+$/, '').trim().slice(0, 80);
}

/** Turn an analyzeResult into {merchant, date, amount, category}. Exported for tests. */
function parseResult(analyzeResult) {
  const doc = analyzeResult && analyzeResult.documents && analyzeResult.documents[0];
  if (!doc) return { merchant: '', date: null, amount: null, category: 'Altro' };
  const f = doc.fields || {};
  const merchant = cleanMerchant(f.MerchantName && (f.MerchantName.valueString || f.MerchantName.content));
  const date = (f.TransactionDate && f.TransactionDate.valueDate) || null;
  let amount = null;
  const tot = f.Total;
  if (tot) {
    if (tot.valueCurrency && typeof tot.valueCurrency.amount === 'number') amount = tot.valueCurrency.amount;
    else if (typeof tot.valueNumber === 'number') amount = tot.valueNumber;
    else if (tot.content) {
      const n = Number(String(tot.content).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
      if (!isNaN(n)) amount = n;
    }
  }
  const type = (f.ReceiptType && (f.ReceiptType.valueString || f.ReceiptType.content)) || doc.docType;
  return { merchant, date: /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : null,
    amount: amount != null && amount > 0 ? Math.round(amount * 100) / 100 : null, category: mapCategory(type) };
}

async function readReceipt(jpegBuffer, log = () => {}) {
  if (!configured()) return null;
  const base = process.env.DOCINTEL_ENDPOINT.replace(/\/+$/, '');
  const url = `${base}/documentintelligence/documentModels/prebuilt-receipt:analyze?api-version=${API_VERSION}&locale=it-IT`;
  const headers = { 'Ocp-Apim-Subscription-Key': process.env.DOCINTEL_KEY };
  const start = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/jpeg' }, body: jpegBuffer });
  if (start.status !== 202) {
    log(`Document Intelligence: ${start.status} ${await start.text().catch(() => '')}`);
    return null;
  }
  const opUrl = start.headers.get('operation-location');
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    await sleep(1000);
    const r = await fetch(opUrl, { headers });
    if (!r.ok) { log(`Document Intelligence poll: ${r.status}`); return null; }
    const body = await r.json();
    if (body.status === 'succeeded') return parseResult(body.analyzeResult);
    if (body.status === 'failed') { log(`Document Intelligence failed: ${JSON.stringify(body.error || {})}`); return null; }
  }
  log('Document Intelligence: timeout');
  return null;
}

module.exports = { readReceipt, parseResult, mapCategory, cleanMerchant, configured };
