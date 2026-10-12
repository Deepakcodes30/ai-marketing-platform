const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const email = require('../../src/services/email.service');
const fake = require('../../src/services/payments/fake.provider');
const razorpay = require('../../src/services/payments/razorpay.provider');
const recon = require('../../src/services/billingReconcile.service');
const { runBillingAudit } = require('../../src/services/billingAudit.scheduler');
const { BillingPayment, BillingCreditNote, Plan } = h.models;
const axios = require('axios');

let api; const saved = [];
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  stub(email, 'sendEmail', async () => ({ success: true }));
  fake.remote = [];
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } fake.remote = []; });

const RUN = h.unique();
const workspace = async () => {
  const trial = await Plan.findOne({ where: { slug: 'trial' } });
  const ws = await h.makeWorkspace({ plan_id: trial.id });
  const call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  assert.equal((await call('PUT', '/profile', { body: { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: `b-${h.unique()}@example.com`, gstin: '' } })).status, 200);
  return { ...ws, call };
};
// a checkout that was started but NOT paid through our own confirm (the browser closed)
const started = async (ws, body = { kind: 'topup', item: 'pack_100' }) => {
  const c = (await ws.call('POST', '/checkout', { body })).json.data;
  return { c, payment: await BillingPayment.findOne({ where: { providerOrderId: c.checkout.orderId } }) };
};
const paidThrough = async (ws) => {
  const { c, payment } = await started(ws);
  const paymentId = `rc${h.unique()}${RUN}`;
  assert.equal((await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } })).json.data.status, 'paid');
  return { c, paymentId, payment: await BillingPayment.findByPk(payment.id) };
};
const remote = (payment, over = {}) => ({ providerPaymentId: `pay_r${h.unique()}${RUN}`, orderId: payment.providerOrderId, amountPaise: payment.totalPaise, status: 'captured', refundedPaise: 0, ...over });
const ours = (r, payment) => r.findings.filter((f) => f.paymentId === payment.id);

describe('reconciliation with the provider', () => {
  test('when both sides agree there is nothing to report', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws);
    fake.remote = [remote(payment)];
    const r = await recon.reconcile({ days: 2 });
    assert.deepEqual(ours(r, payment), []);
  });
  test('money the provider took that we never delivered is an error, and --apply delivers it once', async () => {
    const ws = await workspace(); const { payment } = await started(ws);
    fake.remote = [remote(payment, { providerPaymentId: `pay_late${h.unique()}${RUN}` })];
    const r1 = await recon.reconcile({ days: 2 });
    assert.equal(ours(r1, payment)[0].code, 'taken_not_delivered'); assert.equal(r1.ok, false);
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'created', 'a plain check changes nothing');
    const r2 = await recon.reconcile({ days: 2, apply: true });
    assert.equal(ours(r2, payment)[0].repaired, true);
    const after1 = await BillingPayment.findByPk(payment.id);
    assert.equal(after1.status, 'paid'); assert.ok(after1.fulfilledAt);
    assert.equal((await recon.reconcile({ days: 2, apply: true })).findings.filter((f) => f.paymentId === payment.id).length, 0, 'repeating finds nothing more');
    assert.equal(await h.models.BillingInvoice.count({ where: { paymentId: payment.id } }), 1);
  });
  test('an amount that does not match is reported and never repaired', async () => {
    const ws = await workspace(); const { payment } = await started(ws);
    fake.remote = [remote(payment, { amountPaise: payment.totalPaise - 1 })];
    const r = await recon.reconcile({ days: 2, apply: true });
    assert.equal(ours(r, payment)[0].code, 'amount_differs');
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'created');
  });
  test('paid here but not on the provider is an error', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws);
    fake.remote = [];
    assert.equal(ours(await recon.reconcile({ days: 2 }), payment)[0].code, 'paid_not_at_provider');
  });
  test('payments for orders we do not know, and payments that moved no money, are handled sensibly', async () => {
    fake.remote = [{ providerPaymentId: 'pay_x1', orderId: 'order_unknown', amountPaise: 500, status: 'captured', refundedPaise: 0 }, { providerPaymentId: 'pay_x2', orderId: 'order_unknown2', amountPaise: 500, status: 'failed', refundedPaise: 0 }];
    const r = await recon.reconcile({ days: 2 });
    assert.ok(r.findings.some((f) => f.code === 'unknown_at_provider' && f.providerPaymentId === 'pay_x1' && f.severity === 'warn'));
    assert.ok(!r.findings.some((f) => f.providerPaymentId === 'pay_x2'));
  });
  test('a refund the provider made that we missed is found, and --apply records it with its credit note', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws);
    fake.remote = [remote(payment, { status: 'refunded', refundedPaise: payment.totalPaise })];
    const r = await recon.reconcile({ days: 2 });
    assert.equal(ours(r, payment)[0].code, 'refund_not_recorded');
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'paid');
    await recon.reconcile({ days: 2, apply: true });
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'refunded');
    assert.equal(await BillingCreditNote.count({ where: { paymentId: payment.id } }), 1);
    await recon.reconcile({ days: 2, apply: true });
    assert.equal(await BillingCreditNote.count({ where: { paymentId: payment.id } }), 1, 'once only');
    assert.deepEqual(ours(await recon.reconcile({ days: 2 }), payment), []);
  });
  test('a partial refund is recorded as a partial note, and a second partial adds only the difference', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws);
    fake.remote = [remote(payment, { status: 'captured', refundedPaise: 1000 })];
    await recon.reconcile({ days: 2, apply: true });
    assert.equal((await BillingCreditNote.findAll({ where: { paymentId: payment.id } })).map((n) => n.totalPaise).join(), '1000');
    fake.remote = [remote(payment, { status: 'captured', refundedPaise: 1800 })];
    await recon.reconcile({ days: 2, apply: true });
    assert.equal((await BillingCreditNote.findAll({ where: { paymentId: payment.id }, order: [['id', 'ASC']] })).map((n) => n.totalPaise).join(), '1000,800');
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'paid');
  });
  test('the window is limited to 31 days', async () => {
    const r = await recon.reconcile({ days: 9999 });
    assert.ok((r.window.to - r.window.from) / 864e5 <= 31.01);
  });
});

describe('capped reads never pretend to be complete', () => {
  afterEach(() => { fake.pageLimit = Infinity; });
  test('a day with more payments than one read allows is split into smaller slices and still fully covered', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws);
    const base = Date.now() - 6 * 3600000;
    fake.remote = [remote(payment, { capturedAt: new Date(base) }), remote({ providerOrderId: 'o_a', totalPaise: 1 }, { capturedAt: new Date(base + 3600000 * 2) }), remote({ providerOrderId: 'o_b', totalPaise: 1 }, { capturedAt: new Date(base + 3600000 * 4) })];
    fake.pageLimit = 2;
    const r = await recon.reconcile({ days: 1 });
    assert.equal(r.complete, true); assert.ok(r.slices > 1); assert.equal(r.providerPayments, 3);
    assert.deepEqual(ours(r, payment), []);
  });
  test('when even the smallest slice is too big the result says INCOMPLETE, fails, and makes no "missing at provider" claim for that period', async () => {
    const ws = await workspace(); const { payment } = await paidThrough(ws); // paid just now, but the provider list for this period cannot be read in full
    const at = new Date(Date.now() - 600000);
    fake.remote = [1, 2, 3].map((i) => remote({ providerOrderId: `o_${i}`, totalPaise: 1 }, { capturedAt: at }));
    fake.pageLimit = 2;
    const r = await recon.reconcile({ days: 1 });
    assert.equal(r.complete, false); assert.equal(r.ok, false);
    assert.ok(r.findings.some((f) => f.code === 'window_incomplete'));
    assert.ok(!ours(r, payment).some((f) => f.code === 'paid_not_at_provider'));
  });
  test('asking for more than 31 days is reported, not silently shortened', async () => {
    const r = await recon.reconcile({ days: 90 });
    assert.ok(r.findings.some((f) => f.code === 'window_clamped'));
  });
});

describe('the Razorpay side', () => {
  test('read-only calls are retried on a temporary error; a too-big window is flagged for splitting', async () => {
    stub(env.payments, 'razorpayKeyId', 'rzp_test_x'); stub(env.payments, 'razorpayKeySecret', 'sec');
    let n = 0;
    stub(axios, 'get', async () => { n += 1; if (n === 1) { const e = new Error('x'); e.response = { status: 503 }; throw e; } return { data: { items: [] } }; });
    assert.deepEqual(await razorpay.listPayments({ from: new Date(0), to: new Date() }), []); assert.equal(n, 2);
    stub(axios, 'get', async () => ({ data: { items: Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, amount: 1, status: 'captured' })) } }));
    await assert.rejects(() => razorpay.listPayments({ from: new Date(0), to: new Date() }), (e) => e.code === 'WINDOW_TRUNCATED');
  });
  test('it reads pages until one is short, maps fields, and never leaks provider errors', async () => {
    stub(env.payments, 'razorpayKeyId', 'rzp_test_x'); stub(env.payments, 'razorpayKeySecret', 'sec');
    const pages = [Array.from({ length: 100 }, (_, i) => ({ id: `pay_${i}`, order_id: `o${i}`, amount: 100, status: 'captured', amount_refunded: 0 })), [{ id: 'pay_last', order_id: null, amount: 5, status: 'refunded', amount_refunded: 5 }]];
    let calls = [];
    stub(axios, 'get', async (url, opts) => { calls.push(opts.params.skip); return { data: { items: pages[calls.length - 1] } }; });
    const out = await razorpay.listPayments({ from: new Date(0), to: new Date() });
    assert.equal(out.length, 101); assert.deepEqual(calls, [0, 100]);
    assert.deepEqual(out[100], { providerPaymentId: 'pay_last', orderId: null, amountPaise: 5, status: 'refunded', refundedPaise: 5 });
    stub(axios, 'get', async () => { const e = new Error('SECRET DETAIL'); e.response = { status: 401, data: { error: 'SECRET DETAIL' } }; throw e; });
    await assert.rejects(() => razorpay.listPayments({ from: new Date(0), to: new Date() }), (e) => e.statusCode === 502 && !/SECRET/.test(e.message));
    stub(env.payments, 'razorpayKeySecret', '');
    await assert.rejects(() => razorpay.listPayments({ from: new Date(0), to: new Date() }), (e) => e.statusCode === 503);
  });
  test('the daily job reconciles only for the real provider and only logs', async () => {
    const lines = []; const orig = console.error; console.error = (x) => lines.push(String(x));
    try { await runBillingAudit(); } finally { console.error = orig; }
    assert.ok(!lines.some((l) => /billing_reconcile/.test(l)), 'not run for the fake provider');
  });
});
