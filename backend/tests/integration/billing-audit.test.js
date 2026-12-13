// Audit fixes: settlement only on provider-verified capture, late captures honoured, crash recovery of undelivered payments.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const billing = require('../../src/services/billing.service');
const email = require('../../src/services/email.service');
const fake = require('../../src/services/payments/fake.provider');
const { BillingPayment, BillingInvoice, BillingSubscription, CreditLot, Plan } = h.models;

let api; const saved = [];
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  stub(email, 'sendEmail', async () => ({ success: true }));
  fake.paymentStatus = {};
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } });

const RUN = h.unique();
const workspace = async () => {
  const trial = await Plan.findOne({ where: { slug: 'trial' } });
  const ws = await h.makeWorkspace({ plan_id: trial.id });
  const call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  assert.equal((await call('PUT', '/profile', { body: { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: `b-${h.unique()}@example.com`, gstin: '27BBBBB1111B1Z5' } })).status, 200);
  return { ...ws, call };
};
const checkout = async (ws, body = { kind: 'plan', item: 'starter', months: 1 }) => (await ws.call('POST', '/checkout', { body })).json.data;
const confirmBody = (c, paymentId) => ({ orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) });
const pid = (t) => `${t}${h.unique()}${RUN}`;
const paymentOf = (ws) => BillingPayment.findOne({ where: { organizationId: ws.org }, order: [['id', 'DESC']] });

describe('a signed browser callback is not proof of payment', () => {
  test('an authorized-but-not-captured payment grants nothing and stays pending', async () => {
    const ws = await workspace(); const c = await checkout(ws); const p = pid('auth');
    fake.paymentStatus[p] = { status: 'authorized' };
    const r = await ws.call('POST', '/confirm', { body: confirmBody(c, p) });
    assert.equal(r.status, 200); assert.equal(r.json.data.status, 'created');
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 0);
    assert.equal(await BillingSubscription.count({ where: { organizationId: ws.org } }), 0);
  });
  test('a payment the provider says belongs to a different order is refused', async () => {
    const ws = await workspace(); const c = await checkout(ws); const p = pid('oth');
    fake.paymentStatus[p] = { orderId: 'order_someone_else' };
    const r = await ws.call('POST', '/confirm', { body: confirmBody(c, p) });
    assert.equal(r.status, 400);
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 0);
  });
  test('a captured amount that differs from the order is a mismatch: nothing granted, evidence kept', async () => {
    const ws = await workspace(); const c = await checkout(ws); const p = pid('amt');
    fake.paymentStatus[p] = { amountPaise: 100 };
    const r = await ws.call('POST', '/confirm', { body: confirmBody(c, p) });
    assert.equal(r.json.data.status, 'mismatch');
    const pay = await paymentOf(ws);
    assert.equal(pay.status, 'mismatch'); assert.equal(pay.providerPaymentId, p);
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 0);
  });
  test('when the provider cannot be reached the checkout stays pending (502), and the webhook can still settle it', async () => {
    const ws = await workspace(); const c = await checkout(ws); const p = pid('down');
    fake.paymentStatus[p] = { throws: true };
    const r = await ws.call('POST', '/confirm', { body: confirmBody(c, p) });
    assert.equal(r.status, 502);
    assert.equal((await paymentOf(ws)).status, 'created');
    const pay = await paymentOf(ws);
    const raw = JSON.stringify({ id: `evt_${h.unique()}`, type: 'payment.captured', orderId: c.checkout.orderId, paymentId: p, amountPaise: pay.totalPaise });
    const w = await api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } });
    assert.equal(w.status, 200);
    assert.equal((await paymentOf(ws)).status, 'paid');
  });
  test('a webhook with the wrong amount is reported as needing review, not "processed"', async () => {
    const ws = await workspace(); const c = await checkout(ws);
    const evId = `evt_${h.unique()}`;
    const raw = JSON.stringify({ id: evId, type: 'payment.captured', orderId: c.checkout.orderId, paymentId: pid('wh'), amountPaise: 5 });
    const w = await api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } });
    assert.equal(w.status, 200);
    assert.equal((await h.models.BillingWebhookEvent.findOne({ where: { eventId: evId } })).outcome, 'review');
    assert.equal((await paymentOf(ws)).status, 'mismatch');
  });
});

describe('a paid payment whose delivery never finished is recovered', () => {
  test('the sweep delivers it once (term, credits, receipt marker) and a second sweep does nothing', async () => {
    const ws = await workspace(); const c = await checkout(ws); const p = pid('crash');
    // simulate a crash right after the settlement commit: do the first half only
    const real = billing.fulfil;
    const pay = await paymentOf(ws);
    await h.sequelize.transaction(async (t) => { await pay.update({ status: 'paid', providerPaymentId: p, paidAt: new Date(Date.now() - 10 * 60000) }, { transaction: t }); });
    assert.equal((await paymentOf(ws)).fulfilledAt, null);
    const r1 = await billing.sweep();
    assert.ok(r1.recovered >= 1);
    const after1 = await paymentOf(ws);
    assert.ok(after1.fulfilledAt);
    assert.equal(await BillingSubscription.count({ where: { organizationId: ws.org } }), 1);
    const lots = await CreditLot.count({ where: { organizationId: ws.org } });
    await billing.sweep();
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org } }), lots);
    assert.equal(typeof real, 'function');
  });
  test('a payment that was only just marked paid is left to the live request', async () => {
    const ws = await workspace(); await checkout(ws);
    const pay = await paymentOf(ws);
    await pay.update({ status: 'paid', providerPaymentId: pid('new'), paidAt: new Date() });
    await billing.sweep();
    assert.equal((await paymentOf(ws)).fulfilledAt, null);
  });
});

describe('preflight fails closed on structure, and overrides leave a trail', () => {
  const ready = require('../../src/services/billingReadiness.service');
  const credits = require('../../src/services/credit.service');
  const { CreditTransaction } = h.models;
  test('migrations and the money-safety unique indexes are checked', async () => {
    const items = await ready.dataFindings();
    assert.equal(items.find((i) => i.id === 'migrations').level, 'ok');
    assert.equal(items.find((i) => i.id === 'unique-indexes').level, 'ok');
  });
  test('placeholder prices block going live with Razorpay, but only warn otherwise', async () => {
    const live = await ready.dataFindings({ payments: { provider: 'razorpay' }, nodeEnv: 'production' });
    const dev = await ready.dataFindings({ payments: { provider: 'none' }, nodeEnv: 'test' });
    const seed = live.find((i) => i.id === 'seed-prices');
    if (seed) { assert.equal(seed.level, 'fail'); assert.equal(dev.find((i) => i.id === 'seed-prices').level, 'warn'); }
  });
  test('production without ENCRYPTION_KEY fails', () => {
    const c = { nodeEnv: 'production', clientUrl: 'https://a.example.com', payments: { provider: 'none' }, seller: {}, email: { provider: 'smtp' }, billing: { defaultMode: 'enforce' } };
    assert.equal(ready.configFindings(c).find((i) => i.id === 'encryption-key').level, 'fail');
  });
  test('a forced switch to enforce is written to the ledger with the actor and the reasons that were overridden', async () => {
    const ws = await h.makeWorkspace({ plan_id: null });
    await h.sequelize.query('UPDATE organizations SET plan_id = NULL WHERE id = ?', { replacements: [ws.org] });
    await credits.setMode(ws.org, 'shadow');
    const r = await ready.switchMode(ws.org, 'enforce', { force: true, actor: 'deepak' });
    assert.equal(r.changed, true); assert.equal(r.forced, true); assert.ok(r.overridden.length > 0);
    const line = await CreditTransaction.findOne({ where: { organizationId: ws.org, amount: 0 }, order: [['id', 'DESC']] });
    assert.match(line.note, /admin\[deepak\].*FORCED/);
  });
});

describe('the same idempotency key cannot mean a different request', () => {
  const credits = require('../../src/services/credit.service');
  test('reserve: same key, different action or amount -> 409; grant: same key, different amount -> 409', async () => {
    const ws = await h.makeWorkspace({ plan_id: (await Plan.findOne({ where: { slug: 'pro' } })).id });
    await credits.setMode(ws.org, 'enforce'); await credits.syncPlanCredits(ws.org);
    const key = `k-${h.unique()}${RUN}`;
    await credits.reserve({ organizationId: ws.org, actionKey: 'a', amount: 3, idempotencyKey: key });
    await assert.rejects(() => credits.reserve({ organizationId: ws.org, actionKey: 'a', amount: 4, idempotencyKey: key }), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
    await assert.rejects(() => credits.reserve({ organizationId: ws.org, actionKey: 'b', amount: 3, idempotencyKey: key }), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
    const gk = `g-${h.unique()}${RUN}`;
    await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 10, idempotencyKey: gk });
    assert.equal((await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 10, idempotencyKey: gk })).created, false);
    await assert.rejects(() => credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 99, idempotencyKey: gk }), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
  });
});

describe('changing plan mid-term is never a silent forfeit', () => {
  const credits = require('../../src/services/credit.service');
  const paid = async (ws, body) => {
    const c = await checkout(ws, body); const p = pid('up');
    assert.equal((await ws.call('POST', '/confirm', { body: confirmBody(c, p) })).json.data.status, 'paid');
  };
  test('buying a different plan while one is paid up needs an acknowledgement that states the exact effect; renewing the same plan does not', async () => {
    const ws = await workspace();
    await paid(ws, { kind: 'plan', item: 'starter', months: 1 });
    const r = await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'pro', months: 1 } });
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'PLAN_CHANGE_NEEDS_CONFIRMATION');
    const d = r.json.error.details;
    assert.equal(d.currentPlan, 'starter'); assert.equal(d.newPlan, 'pro'); assert.ok(d.daysRemaining >= 27); assert.equal(d.planCreditsRemaining, (await credits.balance(ws.org)).balance);
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter', months: 1 } })).status, 201); // same plan: extends, nothing lost
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'topup', item: 'pack_100' } })).status, 201); // a pack never replaces anything
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'pro', months: 1, acknowledgeForfeit: true } })).status, 201);
  });
  test('with no live paid term (first purchase) there is nothing to forfeit', async () => {
    const ws = await workspace();
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'pro', months: 1 } })).status, 201);
  });
});

describe('refunds: out-of-order notifications, crash recovery, and unrecoverable credits', () => {
  const credits = require('../../src/services/credit.service');
  const { BillingWebhookEvent, CreditTransaction } = h.models;
  const sign = (event) => { const raw = JSON.stringify(event); return api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } }); };
  const buyPack = async (ws) => {
    const c = await checkout(ws, { kind: 'topup', item: 'pack_100' }); const p = pid('pk');
    assert.equal((await ws.call('POST', '/confirm', { body: confirmBody(c, p) })).json.data.status, 'paid');
    return { p, payment: await paymentOf(ws) };
  };
  test('a refund heard BEFORE its payment is settled is not dropped: the provider is asked to retry, and the retry then works', async () => {
    const ws = await workspace(); const base = (await credits.balance(ws.org)).balance; const c = await checkout(ws, { kind: 'topup', item: 'pack_100' }); const p = pid('ooo');
    const refundEvt = { id: `evt_${h.unique()}`, type: 'payment.refunded', paymentId: p };
    const early = await sign(refundEvt);
    assert.equal(early.status, 503);
    assert.equal((await BillingWebhookEvent.findOne({ where: { eventId: refundEvt.id } })).outcome, 'failed'); // not "processed": a retry will be accepted
    const pay = await paymentOf(ws);
    assert.equal((await sign({ id: `evt_${h.unique()}`, type: 'payment.captured', orderId: c.checkout.orderId, paymentId: p, amountPaise: pay.totalPaise })).status, 200);
    assert.equal((await sign(refundEvt)).status, 200); // the provider's retry
    assert.equal((await paymentOf(ws)).status, 'refunded');
    assert.equal((await credits.balance(ws.org)).balance, base);
  });
  test('after a crash between "refunded" and the take-back, the sweep takes the credits back once', async () => {
    const ws = await workspace(); const base = (await credits.balance(ws.org)).balance; const { payment } = await buyPack(ws);
    assert.equal((await credits.balance(ws.org)).balance, base + 100);
    await payment.update({ status: 'refunded' }); // committed, then the process died before revoking
    const r = await billing.sweep();
    assert.ok(r.refundsReapplied >= 1);
    assert.equal((await credits.balance(ws.org)).balance, base);
    assert.equal((await billing.sweep()).refundsReapplied, 0);
  });
  test('credits already spent cannot be recovered: the loss is written down once, the balance never goes negative, no negative lot appears', async () => {
    const ws = await workspace(); const { payment } = await buyPack(ws);
    const lot = await h.models.CreditLot.findOne({ where: { organizationId: ws.org, idempotencyKey: `topup:payment:${payment.id}` } });
    const base = (await credits.balance(ws.org)).balance - lot.granted;
    await lot.update({ remaining: lot.granted - 30 }); // 30 of the pack's credits were used
    assert.equal(await credits.revokeLot(ws.org, `topup:payment:${payment.id}`, 'payment refunded'), lot.granted - 30);
    await credits.revokeLot(ws.org, `topup:payment:${payment.id}`, 'payment refunded'); // repeat
    const lines = await CreditTransaction.findAll({ where: { organizationId: ws.org, lotId: lot.id, amount: 0 } });
    assert.equal(lines.length, 1); assert.match(lines[0].note, /30 of \d+ credits were already used/);
    assert.equal((await credits.balance(ws.org)).balance, base);
    assert.equal(await h.models.CreditLot.count({ where: { organizationId: ws.org, remaining: { [require('sequelize').Op.lt]: 0 } } }), 0);
  });
});

describe('the daily cap on automatic AI work is shared, not per process', () => {
  const meter = require('../../src/services/metering/aiMeter.service');
  const { runAs } = require('../../src/utils/requestContext.util');
  const { guardProviderCall } = require('../../src/utils/aiLog.util');
  test('20 simultaneous upkeep calls against a cap of 5 let exactly 5 through, and the count survives a "restart" (nothing is held in memory)', async () => {
    env.billing.systemAiDailyCap = 5; await meter.resetSystemBudget();
    const ws = await h.makeWorkspace({});
    let made = 0;
    const call = () => runAs({ organizationId: ws.org, job: 'learning.refresh' }, () => guardProviderCall({ kind: 'text', provider: 'p', model: 'm', operation: 'o' }, async () => { made += 1; })).then(() => 'ok', (e) => e.code);
    try {
      const out = await Promise.all(Array.from({ length: 20 }, call));
      assert.equal(out.filter((x) => x === 'ok').length, 5); assert.equal(made, 5);
      assert.equal(out.filter((x) => x === 'SYSTEM_AI_CAP').length, 15);
      const [[row]] = await h.sequelize.query('SELECT calls FROM system_ai_daily WHERE organization_id = ? ORDER BY day DESC LIMIT 1', { replacements: [ws.org] });
      assert.equal(row.calls, 5); // the shared row, not a variable in this process
      assert.equal(await call(), 'SYSTEM_AI_CAP');
    } finally { env.billing.systemAiDailyCap = 0; await meter.resetSystemBudget(); }
  });
});

describe('calendar boundaries', () => {
  test('a term of N months never rolls past the end of a short month (month-end, leap year, year end)', () => {
    const at = (s) => new Date(`${s}T10:00:00.000Z`);
    const f = (s, n) => billing.addMonths(at(s), n).toISOString().slice(0, 10);
    assert.equal(f('2026-01-31', 1), '2026-02-28');
    assert.equal(f('2028-01-31', 1), '2028-02-29'); // leap year
    assert.equal(f('2026-08-31', 1), '2026-09-30');
    assert.equal(f('2026-03-31', 12), '2027-03-31');
    assert.equal(f('2026-11-30', 3), '2027-02-28');
    assert.equal(f('2026-12-15', 1), '2027-01-15');
    assert.equal(f('2024-02-29', 12), '2025-02-28');
  });
  test('the financial year (and so the invoice series) turns over at midnight India time on 1 April, not midnight UTC', () => {
    const tax = require('../../src/services/tax.service');
    assert.equal(tax.financialYear(new Date('2027-03-31T18:29:59Z')), '26-27'); // 23:59:59 IST on 31 Mar
    assert.equal(tax.financialYear(new Date('2027-03-31T18:30:00Z')), '27-28'); // 00:00 IST on 1 Apr
  });
});

describe('no free upgrade while money is being taken', () => {
  const ready = require('../../src/services/billingReadiness.service');
  test('production with Razorpay and a default mode other than enforce is a preflight failure', () => {
    const base = { nodeEnv: 'production', clientUrl: 'https://a.example.com', encryptionKey: 'ab'.repeat(32), seller: {}, email: { provider: 'smtp' }, payments: { provider: 'razorpay', razorpayKeyId: 'rzp_live_x', razorpayKeySecret: 's', razorpayWebhookSecret: 'w' } };
    assert.equal(ready.configFindings({ ...base, billing: { defaultMode: 'off', systemAiDailyCap: 5 } }).find((i) => i.id === 'default-mode-open').level, 'fail');
    assert.equal(ready.configFindings({ ...base, billing: { defaultMode: 'enforce', systemAiDailyCap: 5 } }).find((i) => i.id === 'default-mode-open'), undefined);
  });
  test('an owner of a business whose billing is on cannot assign themselves a plan', async () => {
    const ws = await h.makeWorkspace({});
    await require('../../src/services/credit.service').setMode(ws.org, 'shadow');
    const pro = await Plan.findOne({ where: { slug: 'pro' } });
    const r = await api.call('PATCH', `/organizations/${ws.org}/plan`, { token: ws.owner.token, body: { planId: pro.id } });
    assert.equal(r.status, 403); assert.equal(r.json.error.code, 'PLAN_MANAGED_BY_BILLING');
  });
});
