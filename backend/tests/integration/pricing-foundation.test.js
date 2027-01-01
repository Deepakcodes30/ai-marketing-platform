// Admin Phase 2: versioned pricing, purchase snapshots, the prepaid price rule and the comparison log. Purchases go through the real checkout.
const h = require('../helpers/db');
const { setPrice } = require('../helpers/prices');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const fake = require('../../src/services/payments/fake.provider');
const sync = require('../../src/services/pricing/sync');
const resolver = require('../../src/services/pricing/resolver');
const { Plan, CreditAction, BillingSubscription, PlanVersion, ActionPriceVersion, PackVersion, CreditPolicyVersion, SubscriptionTerm, AdminAuditLog, PricingShadowDiff, CreditPack } = h.models;

const ACTION = 'carousel_generate';
const DAY = 86400000;
let api; let originalCost; const saved = [];
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
const TABLES = ['subscription_terms', 'plan_version_events', 'plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions', 'admin_audit_log', 'pricing_shadow_diffs'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); }; // raw SQL: the models themselves refuse to delete

before(async () => {
  api = await start();
  originalCost = (await CreditAction.findByPk(ACTION)).credits;
  await setPrice(ACTION, 10);
  await wipe();
  await sync.mirror();
});
after(async () => { await setPrice(ACTION, originalCost); env.billing.defaultMode = 'off'; await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
});
afterEach(async () => {
  while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; }
  env.pricing.shadow = false; billing.clock.now = () => new Date(); credits.clock.now = () => new Date();
  await cost(10);
});

const cost = async (n) => { await setPrice(ACTION, n); await sync.mirror(); };
const planBySlug = (slug) => Plan.findOne({ where: { slug } });
const workspace = async () => {
  const ws = await h.makeWorkspace({ plan_id: (await planBySlug('trial')).id });
  ws.call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  const r = await ws.call('PUT', '/profile', { body: { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: 'owner@example.com', gstin: '27BBBBB1111B1Z5' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return ws;
};
const checkout = async (ws, item, months = 1) => {
  const r = await ws.call('POST', '/checkout', { body: { kind: 'plan', item, months, acknowledgeForfeit: true } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
};
const pay = async (ws, c) => {
  const paymentId = `pay_${h.unique()}${h.unique()}`;
  const r = await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
  assert.deepEqual(r.json.data, { status: 'paid' }, JSON.stringify(r.json));
  return c.paymentId;
};
const buy = async (ws, item = 'starter', months = 1) => pay(ws, await checkout(ws, item, months));
const priceFor = (ws, at) => resolver.actionPrice(ACTION, { organizationId: ws.org, at });
const terms = (ws) => SubscriptionTerm.findAll({ where: { organizationId: ws.org }, order: [['id', 'ASC']] });

describe('versions built from the live database', () => {
  test('every action, plan, pack and policy has a version that matches the live tables', async () => {
    assert.deepEqual(await sync.differences(), []);
    assert.equal(await sync.mirror(), 0, 'running again records nothing');
    const latestOf = (rows, key) => new Set(rows.map((r) => r[key])).size;
    assert.equal(latestOf(await ActionPriceVersion.findAll(), 'actionKey'), await CreditAction.count());
    assert.equal(latestOf(await PlanVersion.findAll(), 'planId'), await Plan.count());
    assert.equal(latestOf(await PackVersion.findAll(), 'packId'), await CreditPack.count());
    assert.equal((await resolver.creditPolicies()).topupValidDays, env.payments.topupValidDays);
  });

  test('a change adds a version, keeps the old price for the time it applied, and is audited', async () => {
    const between = new Date();
    await new Promise((r) => setTimeout(r, 1100));
    const auditBefore = await AdminAuditLog.count();
    await cost(14);
    assert.equal((await resolver.actionPrice(ACTION)).credits, 14);
    assert.equal((await resolver.actionPrice(ACTION, { at: between })).credits, 10, 'history keeps the price that applied then');
    assert.equal(await AdminAuditLog.count(), auditBefore + 1);
    const entry = await AdminAuditLog.findOne({ order: [['id', 'DESC']] });
    assert.deepEqual([entry.action, entry.actorLabel, entry.previousValue.credits, entry.newValue.credits], ['pricing.version_added', 'system:mirror', 10, 14]);
  });

  test('the same values in another key order are not a change (MySQL reorders JSON keys)', async () => {
    const last = await CreditPolicyVersion.findOne({ order: [['id', 'DESC']] });
    const reordered = Object.fromEntries(Object.entries(last.policies).reverse());
    await CreditPolicyVersion.create({ policies: reordered, effectiveFrom: new Date(Math.floor(Date.now() / 1000) * 1000), source: 'mirror' });
    assert.deepEqual(await sync.differences(), []);
  });

  test('versions, snapshots and the audit log cannot be edited or deleted', async () => {
    for (const Model of [ActionPriceVersion, AdminAuditLog]) {
      const row = await Model.findOne();
      await assert.rejects(async () => row.destroy(), /append-only/);
      await assert.rejects(async () => { row.changed('createdAt', true); await row.save(); }, /append-only/);
      await assert.rejects(async () => Model.destroy({ where: { id: row.id } }), /append-only/);
    }
    await assert.rejects(async () => ActionPriceVersion.update({ credits: 1 }, { where: { actionKey: ACTION } }), /append-only/);
  });
});

describe('prepaid price protection', () => {
  test('the lower of the price at purchase and the current price: 10 -> 30 pays 10, -> 5 pays 5, then 8 pays 8', async () => {
    const ws = await workspace();
    const paymentId = await buy(ws);
    const [term] = await terms(ws);
    assert.deepEqual([term.paymentId, term.source, term.months, term.monthlyCredits, term.actionCosts[ACTION].credits], [paymentId, 'purchase', 1, 300, 10]);
    await cost(30);
    assert.deepEqual([(await priceFor(ws)).credits, (await priceFor(ws)).source], [10, 'term']);
    await cost(5);
    assert.deepEqual([(await priceFor(ws)).credits, (await priceFor(ws)).source], [5, 'current']);
    await cost(8);
    assert.equal((await priceFor(ws)).credits, 8);
  });

  test('protection ends with the term, and a business with no paid term pays the current price', async () => {
    const ws = await workspace();
    await cost(30);
    assert.equal((await priceFor(ws)).credits, 30, 'trial');
    await cost(10);
    await buy(ws);
    await cost(30);
    assert.equal((await priceFor(ws)).credits, 10);
    assert.equal((await priceFor(ws, new Date(Date.now() + 40 * DAY))).credits, 30);
  });

  test('a price changed just before checkout is what the snapshot shows, even if nothing had recorded it yet', async () => {
    const ws = await workspace();
    await setPrice(ACTION, 25); // changed directly in the database; nothing has recorded it
    await buy(ws);
    assert.equal((await terms(ws))[0].actionCosts[ACTION].credits, 25);
  });

  test('what was bought is recorded even if the plan version it was shown from is gone', async () => {
    const ws = await workspace();
    const c = await checkout(ws, 'starter');
    const payment = await h.models.BillingPayment.findByPk(c.paymentId);
    await payment.update({ planTerms: { ...payment.planTerms, planVersionId: 999999999 } });
    await pay(ws, c);
    const [term] = await terms(ws);
    assert.deepEqual([term.planVersionId, term.monthlyCredits, term.actionCosts[ACTION].credits], [null, payment.planTerms.monthlyCredits, 10]);
  });

  test('an early renewal gets its own terms from the day the first one ends', async () => {
    const ws = await workspace();
    await buy(ws);
    await cost(20);
    await buy(ws);
    const [first, second] = await terms(ws);
    assert.equal(second.startsAt.getTime(), first.endsAt.getTime());
    assert.equal(second.endsAt.getTime(), (await BillingSubscription.findByPk(ws.org)).paidThrough.getTime());
    await cost(30);
    assert.equal((await priceFor(ws)).credits, 10, 'the running term');
    assert.equal((await priceFor(ws, new Date(first.endsAt.getTime() + DAY))).credits, 20, 'the renewal');
  });

  test('switching plan gives up the old term, also after the new one ends', async () => {
    const ws = await workspace();
    await buy(ws, 'starter', 12);
    await cost(30);
    await buy(ws, 'pro', 1);
    assert.equal((await priceFor(ws)).credits, 30, 'the Pro purchase was made at 30');
    assert.equal((await priceFor(ws, new Date(Date.now() + 60 * DAY))).credits, 30, 'the forfeited year of Starter does not come back');
    await cost(40);
    await buy(ws, 'starter', 1);
    const all = await terms(ws);
    assert.ok(all[2].startsAt.getTime() < Date.now() + 1000, 'back on Starter, the new term starts now, not after the forfeited one');
    assert.equal((await priceFor(ws)).credits, 40);
  });

  test('a refund ends the protection', async () => {
    const ws = await workspace();
    const paymentId = await buy(ws);
    await cost(30);
    assert.equal(await billing.refund(paymentId), true);
    assert.equal((await priceFor(ws)).credits, 30);
  });

  test('refunding only the renewal leaves the term before it, and nothing of its own', async () => {
    const ws = await workspace();
    await buy(ws);
    await cost(20);
    const renewal = await buy(ws);
    await billing.refund(renewal);
    await cost(30);
    assert.equal((await priceFor(ws)).credits, 10, 'the first purchase was not refunded: it goes on as it was bought');
    assert.equal((await priceFor(ws, new Date(Date.now() + 40 * DAY))).credits, 30);
  });

  test('if the charging unit changes, the term keeps what was bought', async () => {
    const ws = await workspace();
    await buy(ws);
    await new Promise((r) => setTimeout(r, 1100));
    await ActionPriceVersion.create({ actionKey: ACTION, credits: 6, unit: 'per_picture', label: 'Carousel', isActive: true, effectiveFrom: new Date(Math.floor(Date.now() / 1000) * 1000), source: 'mirror' }); // not 'admin': that would mark the action as managed in the panel
    const mine = await priceFor(ws);
    assert.deepEqual([mine.credits, mine.unit, mine.source], [10, 'per_request', 'term']);
    const other = await priceFor(await workspace());
    assert.deepEqual([other.credits, other.unit], [6, 'per_picture']);
  });
});

describe('comparing what is charged with the recorded versions', () => {
  test('a paid term is charged the protected price; only a difference from the recorded versions is logged, and only when comparison is on', async () => {
    const ws = await workspace();
    await buy(ws);
    await cost(30);
    const charge = async () => (await credits.reserve({ organizationId: ws.org, actionKey: ACTION, amount: await credits.priceFor(ws.org, ACTION) })).hold.amount;
    assert.equal(await charge(), 10);
    env.pricing.shadow = true;
    assert.equal(await charge(), 10);
    assert.equal(await PricingShadowDiff.count({ where: { organizationId: ws.org } }), 0, 'charged and recorded agree');
    await h.models.CreditAction.update({ credits: 7 }, { where: { actionKey: ACTION } }); // changed directly; nothing has recorded it yet
    assert.equal(await charge(), 7);
    const [diff] = await PricingShadowDiff.findAll({ where: { organizationId: ws.org } });
    assert.deepEqual([diff.actionKey, diff.currentCredits, diff.resolvedCredits, diff.explanation], [ACTION, 7, 10, 'version_out_of_date']);
  });

  test('a failure in the comparison or in the snapshot never stops a charge or a purchase; the snapshot is picked up later', async () => {
    const ws = await workspace();
    stub(console, 'error', () => {});
    stub(sync, 'captureForPayment', async () => { throw new Error('boom'); });
    stub(sync, 'writeAtDelivery', async () => { throw new Error('boom'); });
    stub(sync, 'mirror', async () => { throw new Error('boom'); });
    await buy(ws);
    assert.equal((await BillingSubscription.findByPk(ws.org)).status, 'active');
    assert.equal((await credits.balance(ws.org)).balance, 300);
    assert.equal((await terms(ws)).length, 0);
    env.pricing.shadow = true;
    stub(resolver, 'actionPrice', async () => { throw new Error('boom'); });
    assert.equal((await credits.reserve({ organizationId: ws.org, actionKey: ACTION, amount: 10 })).hold.amount, 10);
    while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; }
    await sync.captureTerms();
    assert.deepEqual((await terms(ws)).map((t) => t.source), ['purchase']);
  });
});

describe('subscriptions that were already running, and the check command', () => {
  test('a subscription with no recorded purchase terms gets today\'s, once', async () => {
    const ws = await workspace();
    await BillingSubscription.create({ organizationId: ws.org, planId: (await planBySlug('starter')).id, status: 'active', paidThrough: new Date(Date.now() + 20 * DAY) });
    await sync.captureTerms();
    await sync.captureTerms();
    const all = await terms(ws);
    assert.deepEqual([all.length, all[0].source, all[0].actionCosts[ACTION].credits], [1, 'backfill', 10]);
    await cost(30);
    assert.equal((await priceFor(ws)).credits, 10);
  });

  test('npm run pricing:check records what is missing and then reports no differences', () => {
    const run = (...args) => execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'scripts', 'pricing-check.js'), ...args], { env: process.env, encoding: 'utf8', cwd: path.join(__dirname, '..', '..') });
    let out;
    try { out = run('--sync'); } catch (err) { out = err.stdout; } // subscriptions other test files left behind may be unexplained
    assert.match(out, /Configuration: no differences\./);
    assert.match(out, /Paid subscriptions: \d+/);
  });
});
