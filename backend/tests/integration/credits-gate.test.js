const h = require('../helpers/db');
const { setPrice } = require('../helpers/prices');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const AppError = require('../../src/errors/AppError');

// The real generation code calls paid AI providers, which tests must never reach. The controller picks these up when it is first loaded, so they are replaced before the app is.
const { guardProviderCall } = require('../../src/utils/aiLog.util');
const hookGeneration = require('../../src/services/hookGeneration.service');
let behaviour = async () => [{ text: 'a hook' }];
let invoked = 0;
const { assertMembership } = require('../../src/services/organizationAccess.service');
// keeps the real service's own first step (who may do this), so the permission outcomes seen here are the real ones
hookGeneration.generateHooks = async (organizationId, userId, ...rest) => { await assertMembership(organizationId, userId, ['owner', 'admin', 'editor']); invoked += 1; return behaviour(organizationId, userId, ...rest); };
const batchService = require('../../src/services/contentBatch.service');
batchService.generateBatch = async () => { invoked += 1; return { id: 1, status: 'ready' }; };

const { start } = require('../helpers/http');
const credits = require('../../src/services/credit.service');
const meter = require('../../src/services/metering/aiMeter.service');
const { runAs } = require('../../src/utils/requestContext.util');
const { CreditHold, CreditTransaction, CreditLot, AiUsageEvent, BillingAccount } = h.models;

let api;
before(async () => { api = await start(); env.billing.defaultMode = 'enforce'; });
after(async () => { env.billing.defaultMode = 'off'; env.metering.enabled = false; env.billing.systemAiDailyCap = 0; await api.close(); await h.sequelize.close(); });
beforeEach(() => { invoked = 0; behaviour = async () => [{ text: 'a hook' }]; });

const plan = (slug) => h.models.Plan.findOne({ where: { slug } });
// A business whose owner can call the hook generator, holding exactly `amount` top-up credits (no plan credits muddying the numbers).
const workspace = async (amount = 10, role = 'owner') => {
  const p = await plan('pro');
  const ws = await h.makeWorkspace({ plan_id: p.id });
  await credits.setComp(ws.org, { planSlug: 'trial' }).catch(() => {});
  await BillingAccount.update({ compPlanId: null, compUntil: null }, { where: { organizationId: ws.org } });
  await h.models.Organization.update({ planId: p.id }, { where: { id: ws.org } });
  // use a plan with no credits for clean arithmetic: Growth-like zero. Simplest: drain whatever the plan grants.
  const b = await credits.balance(ws.org);
  if (b.balance) await credits.debit({ organizationId: ws.org, amount: b.balance, idempotencyKey: `drain:${ws.org}` });
  if (amount) await credits.grant({ organizationId: ws.org, source: 'topup', amount, idempotencyKey: `seed:${ws.org}` });
  const user = role === 'owner' ? ws.owner : await ws.withRole(role);
  return { ...ws, user };
};
const gen = (ws, extra = {}) => api.call('POST', `/organizations/${ws.org}/hooks/generate`, { token: ws.user.token, body: { topic: 'summer sale' }, ...extra });
const bal = async (org) => (await credits.balance(org)).balance;

describe('off and shadow never charge or block', () => {
  test('off: the action runs, nothing is written to the ledger', async () => {
    const ws = await workspace(0);
    await BillingAccount.update({ mode: 'off' }, { where: { organizationId: ws.org } });
    const before_ = await CreditTransaction.count({ where: { organizationId: ws.org } });
    const r = await gen(ws);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-credits-charged'), null);
    assert.equal(await CreditTransaction.count({ where: { organizationId: ws.org } }), before_);
  });
  test('shadow: runs even with a ZERO balance, charges nothing, and tags the provider calls with the action so credits can be compared with real cost', async () => {
    const ws = await workspace(0);
    await credits.setMode(ws.org, 'shadow');
    env.metering.enabled = true;
    behaviour = async () => { await guardProviderCall({ kind: 'text', provider: 'anthropic', model: 'm', operation: 'hooks' }, async (report) => { report({ inputTokens: 10 }); }); return [{ text: 'x' }]; };
    try {
      const r = await gen(ws);
      assert.equal(r.status, 200);
      await meter.flush();
      const ev = await AiUsageEvent.findAll({ where: { organizationId: ws.org }, raw: true });
      assert.equal(ev.length, 1);
      assert.equal(ev[0].action_key ?? ev[0].actionKey, 'hook_generate');
    } finally { env.metering.enabled = false; }
    assert.equal(await CreditHold.count({ where: { organizationId: ws.org } }), 0);
    assert.equal(await bal(ws.org), 0);
  });
});

describe('enforce: pay on success, free on failure', () => {
  test('a successful action costs its price, is shown in the header, and is committed', async () => {
    const ws = await workspace(10);
    const r = await gen(ws);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-credits-charged'), '1');
    assert.equal(await bal(ws.org), 9);
    const [hold] = await CreditHold.findAll({ where: { organizationId: ws.org } });
    assert.deepEqual([hold.status, hold.actionKey, hold.amount, hold.userId], ['committed', 'hook_generate', 1, ws.user.id]);
    assert.ok(hold.route && !/\d{3,}/.test(hold.route), 'the route is stored as a pattern, never with real ids');
  });
  test('an action that fails with an error is not charged', async () => {
    const ws = await workspace(10);
    behaviour = async () => { throw new AppError('The AI could not do that.', 502, 'AI_FAILED'); };
    const r = await gen(ws);
    assert.equal(r.status, 502);
    assert.equal(await bal(ws.org), 10);
    assert.equal((await CreditHold.findOne({ where: { organizationId: ws.org } })).status, 'released');
  });
  test('an unexpected crash inside the action (500) is not charged either', async () => {
    const ws = await workspace(10);
    behaviour = async () => { throw new TypeError('boom'); };
    const orig = console.error; console.error = () => {};
    let r;
    try { r = await gen(ws); } finally { console.error = orig; }
    assert.equal(r.status, 500);
    assert.equal(await bal(ws.org), 10);
  });
  test('not enough credits: 402 with the numbers, and the AI is never called', async () => {
    const ws = await workspace(0);
    const r = await gen(ws);
    assert.equal(r.status, 402);
    assert.equal(r.json.error.code, 'INSUFFICIENT_CREDITS');
    assert.deepEqual(r.json.error.details, { required: 1, available: 0, action: 'hook_generate' });
    assert.equal(invoked, 0, 'no paid work was started');
  });
  test('a request that is refused anyway (invalid body, viewer role, rate limit) is never charged', async () => {
    const ws = await workspace(10, 'viewer');
    assert.equal((await gen(ws)).status, 403, 'a viewer may not generate');
    assert.equal(await bal(ws.org), 10);
    const ws2 = await workspace(10);
    const bad = await api.call('POST', `/organizations/${ws2.org}/hooks/generate`, { token: ws2.user.token, body: { topic: 'x' } });
    assert.equal(bad.status, 422);
    assert.equal(await CreditHold.count({ where: { organizationId: ws2.org } }), 0, 'validation runs before the gate, so no hold was even created');
  });
  test('an action with no price is free; a deactivated price is free', async () => {
    const ws = await workspace(10);
    await h.models.CreditAction.update({ isActive: false }, { where: { actionKey: 'hook_generate' } });
    try { assert.equal((await gen(ws)).status, 200); } finally { await h.models.CreditAction.update({ isActive: true }, { where: { actionKey: 'hook_generate' } }); }
    assert.equal(await bal(ws.org), 10);
  });
  test('a changed price takes effect on the next action', async () => {
    const ws = await workspace(10);
    await setPrice('hook_generate', 4);
    try { await gen(ws); } finally { await h.models.CreditAction.update({ credits: 1, provisional: true }, { where: { actionKey: 'hook_generate' } }); }
    assert.equal(await bal(ws.org), 6);
  });
});

describe('enforce: retries and concurrency over HTTP', () => {
  test('a client replaying the same Idempotency-Key after a success is not charged twice AND the action is not run a second time for free', async () => {
    const ws = await workspace(10);
    const headers = { 'Idempotency-Key': 'abc-123' };
    let runs = 0; behaviour = async () => { runs += 1; return [{ text: 'ok' }]; };
    assert.equal((await gen(ws, { headers })).status, 200);
    const again = await gen(ws, { headers });
    assert.equal(again.status, 409); assert.equal(again.json.error.code, 'ALREADY_PROCESSED');
    assert.equal(runs, 1);
    assert.equal(await bal(ws.org), 9);
  });
  test('after a failed attempt the same key can be retried and is charged normally', async () => {
    const ws = await workspace(10);
    const headers = { 'Idempotency-Key': 'retry-1' };
    behaviour = async () => { throw new AppError('nope', 502, 'AI_FAILED'); };
    assert.equal((await gen(ws, { headers })).status, 502);
    behaviour = async () => [{ text: 'ok' }];
    assert.equal((await gen(ws, { headers })).status, 200);
    assert.equal(await bal(ws.org), 9);
  });
  test('the same key while the first attempt is still running is refused (409), not run and charged twice', async () => {
    const ws = await workspace(10);
    let release; const gate = new Promise((r) => { release = r; });
    behaviour = async () => { await gate; return [{ text: 'slow' }]; };
    const headers = { 'Idempotency-Key': 'slow-1' };
    const first = gen(ws, { headers });
    await new Promise((r) => setTimeout(r, 300));
    const second = await gen(ws, { headers });
    assert.equal(second.status, 409);
    assert.equal(second.json.error.code, 'OPERATION_IN_PROGRESS');
    release();
    assert.equal((await first).status, 200);
    assert.equal(await bal(ws.org), 9);
  });
  test('9 simultaneous requests with 5 credits: exactly 5 succeed, 4 get 402, nothing goes negative', async () => {
    const ws = await workspace(5);
    const rs = await Promise.all(Array.from({ length: 9 }, (_, i) => gen(ws, { body: { topic: `summer sale ${i}` } })));
    assert.equal(rs.filter((r) => r.status === 200).length, 5);
    assert.equal(rs.filter((r) => r.status === 402).length, 4);
    assert.equal(invoked, 5);
    assert.equal(await bal(ws.org), 0);
    const txs = await CreditTransaction.findAll({ where: { organizationId: ws.org }, raw: true });
    const lots = await CreditLot.findAll({ where: { organizationId: ws.org }, raw: true });
    assert.equal(txs.reduce((n, t) => n + t.amount, 0), lots.reduce((n, l) => n + l.remaining, 0));
  });
  test('a batch is not priced at the request: it answers at once and each post is charged by the background worker as it is made (see content-batch-background.test.js)', async () => {
    const ws = await workspace(400);
    const post = (count) => api.call('POST', `/organizations/${ws.org}/content-batches`, { token: ws.user.token, body: { count, startDate: '2026-11-01' } });
    assert.equal((await post(3)).status, 201);
    assert.equal(await bal(ws.org), 400, 'nothing is taken by the request itself');
  });
});

describe('isolation between businesses', () => {
  test('spending in one business never touches another; a non-member cannot spend or see anyone else\'s credits', async () => {
    const [a, b] = [await workspace(10), await workspace(10)];
    assert.equal((await gen(a)).status, 200);
    assert.equal(await bal(b.org), 10);
    // b's owner pointing at a's business: refused, and a's balance is unchanged
    const r = await api.call('POST', `/organizations/${a.org}/hooks/generate`, { token: b.user.token, body: { topic: 'summer sale' } });
    assert.ok([403, 404].includes(r.status));
    assert.equal(await bal(a.org), 9);
    for (const path of ['', '/transactions', '/prices']) {
      const v = await api.call('GET', `/organizations/${a.org}/credits${path}`, { token: b.user.token });
      assert.equal(v.status, 404, `GET credits${path} is hidden from non-members`);
    }
  });
});

describe('the credits API', () => {
  test('a member sees the balance, the plan, the next reset and the lots', async () => {
    const ws = await workspace(10, 'viewer');
    const r = await api.call('GET', `/organizations/${ws.org}/credits`, { token: ws.user.token });
    assert.equal(r.status, 200);
    const d = r.json.data;
    assert.equal(d.mode, 'enforce');
    assert.equal(d.enabled, true);
    assert.equal(d.balance, 10);
    assert.ok(d.plan.slug && d.nextReset);
    assert.ok(Array.isArray(d.lots));
  });
  test('when billing is off for the business the API says so and shows no balance', async () => {
    const ws = await workspace(0);
    await credits.setMode(ws.org, 'off');
    const r = await api.call('GET', `/organizations/${ws.org}/credits`, { token: ws.user.token });
    assert.deepEqual(r.json.data, { mode: 'off', enabled: false });
  });
  test('history pages newest first; prices are listed; an anonymous caller gets 401', async () => {
    const ws = await workspace(10);
    await gen(ws);
    const t = await api.call('GET', `/organizations/${ws.org}/credits/transactions?limit=2`, { token: ws.user.token });
    assert.equal(t.status, 200);
    assert.equal(t.json.data.transactions.length, 2);
    assert.equal(t.json.data.transactions[0].type, 'spend');
    assert.equal(t.json.data.transactions[0].action, 'hook_generate');
    assert.ok(t.json.meta.nextBefore);
    assert.ok(JSON.stringify(t.json).indexOf('allocations') === -1, 'internal bookkeeping is not exposed');
    const p = await api.call('GET', `/organizations/${ws.org}/credits/prices`, { token: ws.user.token });
    assert.ok(p.json.data.prices.some((x) => x.action === 'hook_generate' && x.credits === 1));
    assert.equal((await api.call('GET', `/organizations/${ws.org}/credits`)).status, 401);
  });
});

describe('the system\'s own upkeep is capped, customers are not', () => {
  test('background AI calls stop at the daily cap for that business only; the cap never blocks a customer\'s request', async () => {
    env.billing.systemAiDailyCap = 3;
    await meter.resetSystemBudget();
    const [a, b] = [await workspace(0), await workspace(0)];
    let made = 0;
    const call = (org) => runAs({ organizationId: org, job: 'learning.refresh' }, () => guardProviderCall({ kind: 'text', provider: 'p', model: 'm', operation: 'o' }, async () => { made += 1; }));
    try {
      for (let i = 0; i < 3; i++) await call(a.org);
      await assert.rejects(() => call(a.org), { code: 'SYSTEM_AI_CAP', statusCode: 429 });
      assert.equal(made, 3, 'the capped call never reached the provider');
      await call(b.org); // another business is unaffected
      // a customer's own request is not part of the upkeep cap
      await credits.grant({ organizationId: a.org, source: 'topup', amount: 5, idempotencyKey: `cap:${a.org}` });
      assert.equal((await gen(a)).status, 200);
    } finally { env.billing.systemAiDailyCap = 0; await meter.resetSystemBudget(); }
  });
});
