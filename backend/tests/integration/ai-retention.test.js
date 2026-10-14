const h = require('../helpers/db');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { purge } = require('../../src/services/metering/aiRetention');
const { AiUsageEvent } = h.models;
after(async () => { await h.sequelize.close(); });

const org = async () => (await h.makeWorkspace()).org;
const add = (organizationId, daysAgo) => AiUsageEvent.create({ organizationId, source: 'request', requestId: 'r' + h.unique(), kind: 'text', status: 'ok', createdAt: new Date(Date.now() - daysAgo * 86400000) });

test('dry run counts but deletes nothing; apply deletes only rows older than the window, in batches', async () => {
  const o = await org(); const tag = new Date(Date.now() - 3650 * 86400000); // far past: only this test's rows are older than 3000 days
  for (let i = 0; i < 7; i += 1) await AiUsageEvent.create({ organizationId: o, source: 'request', requestId: 'old' + i, kind: 'text', status: 'ok', createdAt: tag });
  await add(o, 5); await add(o, 40);
  const dry = await purge({ days: 3000 }); assert.equal(dry.applied, false); assert.ok(dry.eligible >= 7); assert.equal(dry.deleted, 0);
  assert.equal(await AiUsageEvent.count({ where: { organizationId: o } }), 9);
  const done = await purge({ days: 3000, apply: true, batch: 3 });
  assert.equal(done.applied, true); assert.ok(done.deleted >= 7);
  assert.equal(await AiUsageEvent.count({ where: { organizationId: o } }), 2, 'recent rows are untouched');
});
test('a window shorter than 30 days is refused', async () => {
  await assert.rejects(() => purge({ days: 7, apply: true }), /at least 30/);
  await assert.rejects(() => purge({ days: undefined }), /whole number/);
});
