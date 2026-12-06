'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

test('daily job sends last month once, only on each person\'s chosen day', async () => {
  const sendsDone = new Set(['2026-11|already']);
  const sentCalls = [];
  const fakeStore = {
    listProfiles: async () => [
      { oid: 'due', email: 'a@x.it', autoSend: true, recipients: ['amm@x.it'], sendDay: 1 },
      { oid: 'already', email: 'b@x.it', autoSend: true, recipients: ['amm@x.it'], sendDay: 1 },
      { oid: 'otherday', email: 'c@x.it', autoSend: true, recipients: ['amm@x.it'], sendDay: 5 },
      { oid: 'off', email: 'd@x.it', autoSend: false, recipients: ['amm@x.it'], sendDay: 1 },
    ],
    getSend: async (m, oid) => (sendsDone.has(`${m}|${oid}`) ? {} : null),
  };
  const fakeSend = { sendMonthlyReport: async (p, month, mode) => { sentCalls.push([p.oid, month, mode]); return { to: p.recipients, count: 2 }; } };
  const orig = Module._load;
  Module._load = function (req, parent, ...rest) {
    if (req === '../lib/store') return fakeStore;
    if (req === '../lib/sendReport') return fakeSend;
    return orig.call(this, req, parent, ...rest);
  };
  const { runDaily } = require('../src/functions/monthly');
  Module._load = orig;
  const ctx = { log() {}, error() {} };
  const res = await runDaily(ctx, new Date('2026-12-01T06:30:00Z'));
  assert.deepStrictEqual(sentCalls, [['due', '2026-11', 'automatico']]);
  assert.deepStrictEqual(res, { sent: 1, skipped: 3, failed: 0 });
});
