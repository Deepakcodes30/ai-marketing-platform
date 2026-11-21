const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The Business Brain question cards and "ask" box were removed: nothing else ever read their answers, so every one cost credits for nothing.
let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

describe('Business Brain Q&A is gone, the rest of the Brain is not', () => {
  test('the three Q&A endpoints no longer exist', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/business-brain/answers`, { token: t })).status, 404);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/business-brain/answers/sells/generate`, { token: t })).status, 404);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/business-brain/ask`, { token: t, body: { question: 'what do we sell?' } })).status, 404);
  });

  test('the context view and version history still work', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    const ctx = await srv.call('GET', `/organizations/${ws.org}/business-brain/context`, { token: t });
    assert.equal(ctx.status, 200);
    assert.match(ctx.json.data.context, /Business:/);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/business-brain/versions`, { token: t })).status, 200);
  });

  test('the two prices are off, so nothing can charge them, but they stay on file for past charges', async () => {
    const rows = await h.models.CreditAction.findAll({ where: { actionKey: ['brain_answer', 'brain_ask'] } });
    if (rows.length) for (const r of rows) assert.equal(r.isActive, false, `${r.actionKey} is still active`);
    const prices = require('../../src/config/creditPrices.json');
    assert.equal(prices.actions.brain_answer, undefined);
    assert.equal(prices.actions.brain_ask, undefined);
  });

  test('no code is left that reads the Q&A service, and its table is kept untouched', () => {
    assert.equal(fs.existsSync(path.join(__dirname, '..', '..', 'src', 'services', 'businessBrainQA.service.js')), false);
    assert.ok(h.models.BusinessBrainAnswer, 'the model and table stay, so no data is lost');
  });
});
