'use strict';
// Runs every morning. Each person picks the day of the month their report goes out
// (default: the 1st); on that day the previous month's report is sent once.

const { app } = require('@azure/functions');
const store = require('../lib/store');
const { romeToday, shiftMonth } = require('../lib/dates');
const { sendMonthlyReport } = require('../lib/sendReport');

async function runDaily(context, now = new Date()) {
  const today = romeToday(now);
  const month = shiftMonth(`${today.year}-${String(today.month).padStart(2, '0')}`, -1);
  const profiles = await store.listProfiles();
  let sent = 0, skipped = 0, failed = 0;
  for (const p of profiles) {
    if (!p.autoSend || !p.recipients.length || p.sendDay !== today.day) { skipped++; continue; }
    if (await store.getSend(month, p.oid)) { skipped++; continue; }
    try {
      const r = await sendMonthlyReport(p, month, 'automatico');
      context.log(`Nota spese ${month} inviata per ${p.email} a ${r.to.join(', ')} (${r.count} scontrini).`);
      sent++;
    } catch (e) {
      failed++;
      context.error(`Invio nota spese ${month} per ${p.email} non riuscito: ${e.message}`);
    }
  }
  context.log(`Invio mensile: ${sent} inviate, ${skipped} saltate, ${failed} errori.`);
  return { sent, skipped, failed };
}

app.timer('monthlySend', {
  // 06:30 UTC = 07:30 in Italy in winter, 08:30 in summer.
  schedule: '0 30 6 * * *',
  handler: (timer, context) => runDaily(context),
});

module.exports = { runDaily };
