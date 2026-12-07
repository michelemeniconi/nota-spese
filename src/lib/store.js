'use strict';
// Azure Table Storage (receipts, profiles, sends) + Blob Storage (receipt photos).

const { TableClient, odata } = require('@azure/data-tables');
const { BlobServiceClient } = require('@azure/storage-blob');
const { DEFAULT_SECTIONS, CATEGORIES, SECTION_COLORS, ACCENTS } = require('./report');

const CONTAINER = 'scontrini';
let ready = null;
let clients = null;

function conn() {
  const c = process.env.STORAGE_CONNECTION_STRING || process.env.AzureWebJobsStorage;
  if (!c || !/AccountName=|UseDevelopmentStorage/.test(c)) {
    throw new Error('STORAGE_CONNECTION_STRING non configurata.');
  }
  return c;
}

function getClients() {
  if (!clients) {
    const c = conn();
    const opts = /UseDevelopmentStorage/.test(c) ? { allowInsecureConnection: true } : {};
    clients = {
      receipts: TableClient.fromConnectionString(c, 'receipts', opts),
      profiles: TableClient.fromConnectionString(c, 'profiles', opts),
      sends: TableClient.fromConnectionString(c, 'sends', opts),
      container: BlobServiceClient.fromConnectionString(c).getContainerClient(CONTAINER),
    };
  }
  return clients;
}

async function init() {
  if (!ready) {
    const c = getClients();
    ready = Promise.all([
      c.receipts.createTable().catch(ignoreExists),
      c.profiles.createTable().catch(ignoreExists),
      c.sends.createTable().catch(ignoreExists),
      c.container.createIfNotExists(),
    ]).catch((e) => { ready = null; throw e; });
  }
  await ready;
  return getClients();
}
function ignoreExists(e) { if (e.statusCode !== 409) throw e; }

async function listAll(iter) { const out = []; for await (const e of iter) out.push(e); return out; }

/* ---------- receipts ---------- */
function toReceipt(e) {
  return { id: e.rowKey, section: e.section, merchant: e.merchant, date: e.date, month: e.month,
    amount: Number(e.amount) || 0, category: e.category || 'Altro', blob: e.blob, createdAt: Number(e.createdAt) || 0 };
}

async function listReceipts(oid, month) {
  const c = await init();
  const iter = c.receipts.listEntities({ queryOptions: { filter: odata`PartitionKey eq ${oid} and month eq ${month}` } });
  return (await listAll(iter)).map(toReceipt);
}

async function getReceipt(oid, id) {
  const c = await init();
  try { return toReceipt(await c.receipts.getEntity(oid, id)); }
  catch (e) { if (e.statusCode === 404) return null; throw e; }
}

async function saveReceipt(oid, r) {
  const c = await init();
  await c.receipts.upsertEntity({
    partitionKey: oid, rowKey: r.id, section: r.section, merchant: r.merchant, date: r.date, month: r.month,
    amount: r.amount, category: r.category, blob: r.blob, createdAt: r.createdAt,
  }, 'Replace');
  return r;
}

async function deleteReceipt(oid, id) {
  const c = await init();
  await c.receipts.deleteEntity(oid, id).catch((e) => { if (e.statusCode !== 404) throw e; });
}

/* ---------- photos ---------- */
async function putPhoto(name, buffer) {
  const c = await init();
  await c.container.getBlockBlobClient(name).uploadData(buffer, { blobHTTPHeaders: { blobContentType: 'image/jpeg' } });
}
async function getPhoto(name) {
  const c = await init();
  return c.container.getBlobClient(name).downloadToBuffer();
}
async function photoExists(name) {
  const c = await init();
  return c.container.getBlobClient(name).exists();
}
async function deletePhoto(name) {
  const c = await init();
  await c.container.getBlobClient(name).deleteIfExists();
}

/* ---------- profiles ---------- */
function defaultProfile(user) {
  return {
    oid: user.oid, email: user.email, displayName: user.name, reportName: user.name,
    sections: [
      { id: 'corp', label: 'Carta aziendale', color: 'oceano' },
      { id: 'pers', label: 'Spese personali', color: 'ambra' },
    ],
    categories: [...CATEGORIES],
    theme: { accent: 'oceano', mode: 'auto' },
    recipients: [], cc: [], sendDay: 1, autoSend: false, onboarded: false, updatedAt: 0,
  };
}

function normalizeSections(list) {
  return (list && list.length ? list : DEFAULT_SECTIONS).map((s, i) => ({
    id: s.id, label: s.label, color: SECTION_COLORS.includes(s.color) ? s.color : SECTION_COLORS[i % SECTION_COLORS.length],
  }));
}

function toProfile(e) {
  const parse = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
  const theme = parse(e.theme, {});
  return {
    oid: e.rowKey, email: e.email, displayName: e.displayName, reportName: e.reportName,
    sections: normalizeSections(parse(e.sections, DEFAULT_SECTIONS)),
    categories: parse(e.categories, null) || [...CATEGORIES],
    theme: { accent: ACCENTS.includes(theme.accent) ? theme.accent : 'oceano', mode: ['auto', 'light', 'dark'].includes(theme.mode) ? theme.mode : 'auto' },
    recipients: parse(e.recipients, []), cc: parse(e.cc, []),
    sendDay: Number(e.sendDay) || 1, autoSend: !!e.autoSend,
    // profiles created before onboarding existed count as already set up
    onboarded: e.onboarded === undefined ? true : !!e.onboarded,
    updatedAt: Number(e.updatedAt) || 0,
  };
}

async function getProfile(user) {
  const c = await init();
  try {
    const p = toProfile(await c.profiles.getEntity('profile', user.oid));
    // keep sign-in identity current
    if (p.email !== user.email || p.displayName !== user.name) {
      p.email = user.email; p.displayName = user.name;
      await saveProfile(p);
    }
    return p;
  } catch (e) {
    if (e.statusCode !== 404) throw e;
    const p = defaultProfile(user);
    await saveProfile(p);
    return p;
  }
}

async function saveProfile(p) {
  const c = await init();
  await c.profiles.upsertEntity({
    partitionKey: 'profile', rowKey: p.oid, email: p.email, displayName: p.displayName, reportName: p.reportName,
    sections: JSON.stringify(p.sections), categories: JSON.stringify(p.categories), theme: JSON.stringify(p.theme),
    recipients: JSON.stringify(p.recipients), cc: JSON.stringify(p.cc),
    sendDay: p.sendDay, autoSend: !!p.autoSend, onboarded: !!p.onboarded, updatedAt: Date.now(),
  }, 'Replace');
  return p;
}

async function listProfiles() {
  const c = await init();
  return (await listAll(c.profiles.listEntities({ queryOptions: { filter: odata`PartitionKey eq ${'profile'}` } }))).map(toProfile);
}

async function getProfileByOid(oid) {
  const c = await init();
  try { return toProfile(await c.profiles.getEntity('profile', oid)); }
  catch (e) { if (e.statusCode === 404) return null; throw e; }
}

/* ---------- send log (one automatic send per person per month) ---------- */
async function getSend(month, oid) {
  const c = await init();
  try { return await c.sends.getEntity(month, oid); }
  catch (e) { if (e.statusCode === 404) return null; throw e; }
}
async function recordSend(month, oid, data) {
  const c = await init();
  await c.sends.upsertEntity({ partitionKey: month, rowKey: oid, ...data, at: Date.now() }, 'Replace');
}
async function listSends(month) {
  const c = await init();
  return listAll(c.sends.listEntities({ queryOptions: { filter: odata`PartitionKey eq ${month}` } }));
}

module.exports = {
  init, listReceipts, getReceipt, saveReceipt, deleteReceipt,
  putPhoto, getPhoto, photoExists, deletePhoto,
  getProfile, saveProfile, listProfiles, getProfileByOid, defaultProfile,
  getSend, recordSend, listSends,
};
