'use strict';
// Shared by the "Invia ora" button and the daily scheduler.

const store = require('./store');
const { buildReport, recapHtml, pdfFileName } = require('./report');
const { buildPdf } = require('./pdf');
const { sendMail } = require('./mail');
const { monthLabel } = require('./dates');

async function sendMonthlyReport(profile, month, mode) {
  if (!profile.recipients || !profile.recipients.length) throw new Error('Nessun destinatario impostato.');
  const receipts = await store.listReceipts(profile.oid, month);
  const rep = buildReport(profile, receipts, month);
  const subject = `Nota spese ${monthLabel(month)} - ${rep.person}`;
  let attachment;
  let note;
  if (rep.count) {
    attachment = { name: pdfFileName(rep), bytes: await buildPdf(rep, (b) => store.getPhoto(b)) };
    note = 'In allegato il PDF con il riepilogo e tutti gli scontrini.';
  } else {
    note = `Nessuna spesa registrata per ${monthLabel(month)}.`;
  }
  await sendMail({ fromOid: profile.oid, to: profile.recipients, cc: profile.cc, subject, html: recapHtml(rep, note), attachment });
  await store.recordSend(month, profile.oid, { mode, to: profile.recipients.join(', '), count: rep.count, total: rep.total });
  return { count: rep.count, total: rep.total, to: profile.recipients };
}

module.exports = { sendMonthlyReport };
