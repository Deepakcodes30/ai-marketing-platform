const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const credits = require('../../src/services/credit.service');
const email = require('../../src/services/email.service');
const fake = require('../../src/services/payments/fake.provider');
const ready = require('../../src/services/billingReadiness.service');
const auditor = require('../../src/services/billingAudit.service');
const { runBillingAudit } = require('../../src/services/billingAudit.scheduler');
const { BillingSubscription, BillingPayment, Plan, CreditLot, CreditHold } = h.models;

let api; const saved = [];
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'off';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  stub(email, 'sendEmail', async () => ({ success: true }));
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } auditor.clock.now = () => new Date(); });

const RUN = h.unique();
const trialWorkspace = async () => {
  const trial = await Plan.findOne({ where: { slug: 'trial' } });
  const ws = await h.makeWorkspace({ plan_id: trial.id });
  const profile = { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: `billing-${h.unique()}@example.com`, gstin: '27BBBBB1111B1Z5' };
  const call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  assert.equal((await call('PUT', '/profile', { body: profile })).status, 200);
  return { ...ws, call };
};
const buy = async (ws, body) => {
  const c = (await ws.call('POST', '/checkout', { body })).json.data;
  const paymentId = `p${h.unique()}${RUN}`;
  const r = await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
  assert.equal(r.status, 200); assert.equal(r.json.data.status, 'paid');
  return c;
};
const codes = (r) => r.findings.map((f) => f.code);

const goodCfg = () => ({
  nodeEnv: 'production', clientUrl: 'https://app.example.com',
  payments: { provider: 'razorpay', razorpayKeyId: 'rzp_live_abc', razorpayKeySecret: 'SECRET_VALUE_1', razorpayWebhookSecret: 'WHSECRET_VALUE_2' },
  seller: { name: 'Acme', gstin: '27AAAAA0000A1Z5', address: 'Mumbai', stateCode: '27', gstRatePercent: 18 },
  email: { provider: 'smtp' }, billing: { defaultMode: 'enforce', systemAiDailyCap: 50 }, encryptionKey: 'ab'.repeat(32),
});
const levels = (items, id) => items.filter((i) => i.id === id).map((i) => i.level);

describe('configuration readiness', () => {
  test('a complete production setup has no failures', () => {
    const items = ready.configFindings(goodCfg());
    assert.deepEqual(items.filter((i) => i.level === 'fail'), []);
    assert.deepEqual(items.filter((i) => i.level === 'warn'), []);
  });
  test('each unsafe setting is a failure in production', () => {
    const c = goodCfg(); c.payments.provider = 'fake';
    assert.deepEqual(levels(ready.configFindings(c), 'provider'), ['fail']);
    const c2 = goodCfg(); c2.payments.razorpayWebhookSecret = '';
    assert.deepEqual(levels(ready.configFindings(c2), 'webhook-secret'), ['fail']);
    const c3 = goodCfg(); c3.payments.razorpayKeyId = 'rzp_test_abc';
    assert.deepEqual(levels(ready.configFindings(c3), 'razorpay-live'), ['fail']);
    const c4 = goodCfg(); c4.email.provider = 'console';
    assert.deepEqual(levels(ready.configFindings(c4), 'email'), ['fail']);
    const c5 = goodCfg(); c5.clientUrl = 'http://app.example.com';
    assert.deepEqual(levels(ready.configFindings(c5), 'client-url'), ['fail']);
    const c6 = goodCfg(); c6.seller.gstin = '29AAAAA0000A1Z5';
    assert.deepEqual(levels(ready.configFindings(c6), 'seller'), ['fail'], 'GSTIN state must match the state code');
    const c7 = goodCfg(); c7.seller.address = '';
    assert.deepEqual(levels(ready.configFindings(c7), 'seller'), ['fail']);
  });
  test('outside production the same things are only warnings, and closed checkout is a warning not a failure', () => {
    const c = goodCfg(); c.nodeEnv = 'development'; c.email.provider = 'console'; c.payments.provider = 'none'; c.seller.name = '';
    const items = ready.configFindings(c);
    assert.deepEqual(items.filter((i) => i.level === 'fail'), []);
    assert.ok(levels(items, 'provider').includes('warn') && levels(items, 'email').includes('warn') && levels(items, 'seller').includes('warn'));
  });
  test('no secret value ever appears in a finding', () => {
    const text = JSON.stringify([...ready.configFindings(goodCfg()), ...ready.configFindings({ ...goodCfg(), payments: { ...goodCfg().payments, razorpayKeyId: 'rzp_test_LEAKME', razorpayWebhookSecret: '' } })]);
    for (const s of ['SECRET_VALUE_1', 'WHSECRET_VALUE_2', 'LEAKME']) assert.ok(!text.includes(s), s);
  });
  test('the real preflight reads the database too and reports a consistent verdict', async () => {
    const r = await ready.preflight(goodCfg());
    assert.equal(r.ok, r.failures === 0);
    assert.ok(r.items.some((i) => i.id === 'trial') && r.items.some((i) => i.id === 'plan-prices'));
    assert.equal(r.items.filter((i) => i.level === 'fail').length, r.failures);
  });
});

describe('rollout: nobody is locked out by accident', () => {
  test('a business that is not measuring yet is not ready, and is told what to do', async () => {
    const ws = await trialWorkspace();
    const r = await ready.enforceReadiness(ws.org);
    assert.equal(r.ready, false); assert.match(r.reasons[0], /shadow/);
    assert.equal((await ready.switchMode(ws.org, 'enforce')).changed, false);
    assert.equal(await credits.getMode(ws.org), 'off');
  });
  test('once in shadow it has its plan credits and can be switched to enforce', async () => {
    const ws = await trialWorkspace();
    assert.deepEqual(await ready.switchMode(ws.org, 'shadow'), { changed: true, mode: 'shadow', forced: false, overridden: [] });
    const r = await ready.enforceReadiness(ws.org);
    assert.equal(r.ready, true, JSON.stringify(r)); assert.ok(r.balance > 0);
    assert.deepEqual(await ready.switchMode(ws.org, 'enforce'), { changed: true, mode: 'enforce', forced: false, overridden: [] });
    assert.equal(await credits.getMode(ws.org), 'enforce');
  });
  test('a business with no plan would have no credits: refused, unless forced', async () => {
    const ws = await h.makeWorkspace({ plan_id: null });
    await h.sequelize.query('UPDATE organizations SET plan_id = NULL WHERE id = ?', { replacements: [ws.org] });
    await credits.setMode(ws.org, 'shadow');
    const r = await ready.enforceReadiness(ws.org);
    assert.equal(r.ready, false); assert.ok(r.reasons.some((x) => /no plan/.test(x)), JSON.stringify(r));
    const blocked = await ready.switchMode(ws.org, 'enforce');
    assert.equal(blocked.changed, false); assert.equal(await credits.getMode(ws.org), 'shadow');
    assert.equal((await ready.switchMode(ws.org, 'enforce', { force: true })).changed, true);
  });
  test('a free (comped) business is ready, and going back to off or shadow is never blocked', async () => {
    const ws = await h.makeWorkspace({});
    await credits.setMode(ws.org, 'shadow'); await credits.setComp(ws.org, { planSlug: 'pro', note: 'partner' });
    assert.equal((await ready.enforceReadiness(ws.org)).ready, true);
    await ready.switchMode(ws.org, 'enforce');
    assert.equal((await ready.switchMode(ws.org, 'off')).changed, true);
  });
  test('an unknown business is not ready; status counts add up to the number of businesses', async () => {
    assert.equal((await ready.enforceReadiness(999999999)).ready, false);
    const s = await ready.rolloutStatus();
    assert.equal(s.byMode.off + s.byMode.shadow + s.byMode.enforce, s.totalBusinesses);
    assert.ok(s.explicit.every((e) => ['off', 'shadow', 'enforce'].includes(e.mode)));
  });
});

describe('audit: finds real problems, stays quiet otherwise, changes nothing', () => {
  test('a business that bought a plan and spent credits audits clean', async () => {
    const ws = await trialWorkspace();
    await credits.setMode(ws.org, 'enforce');
    await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    await buy(ws, { kind: 'topup', item: (await ws.call('GET', '')).json.data.catalog.packs[0].slug });
    const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'hook_generate', amount: 2, userId: ws.owner.id });
    await credits.commit(hold.id);
    const r = await auditor.audit({ organizationId: ws.org });
    assert.deepEqual(r.findings, [], JSON.stringify(r.findings));
    assert.equal(r.ok, true);
  });
  test('credits that the history cannot explain are flagged with the business named', async () => {
    const ws = await trialWorkspace(); await credits.setMode(ws.org, 'enforce'); await credits.balance(ws.org);
    const lot = await CreditLot.findOne({ where: { organizationId: ws.org } });
    await lot.update({ remaining: lot.remaining + 5 });
    const r = await auditor.audit({ organizationId: ws.org });
    assert.ok(codes(r).includes('ledger_mismatch') && r.ok === false);
    assert.equal(r.findings.find((f) => f.code === 'ledger_mismatch').organizationId, ws.org);
    await lot.update({ remaining: -1 });
    assert.ok(codes(await auditor.audit({ organizationId: ws.org })).includes('lot_out_of_range'));
    await lot.update({ remaining: lot.granted + 1 });
    assert.ok(codes(await auditor.audit({ organizationId: ws.org })).includes('lot_out_of_range'));
  });
  test('a reservation left open far past the sweeper limit is flagged', async () => {
    const ws = await trialWorkspace(); await credits.setMode(ws.org, 'enforce');
    const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'hook_generate', amount: 1, userId: ws.owner.id });
    assert.deepEqual(codes(await auditor.audit({ organizationId: ws.org })).filter((c) => c === 'stuck_hold'), []);
    await h.sequelize.query('UPDATE credit_holds SET created_at = DATE_SUB(created_at, INTERVAL 5 HOUR) WHERE id = ?', { replacements: [hold.id] }); // relative, so the connection time zone does not matter
    assert.ok(codes(await auditor.audit({ organizationId: ws.org })).includes('stuck_hold'));
    await credits.release(hold.id);
  });
  test('a payment that was paid but never delivered is an error; a recent one is not yet', async () => {
    const ws = await trialWorkspace();
    await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    const p = await BillingPayment.findOne({ where: { organizationId: ws.org, status: 'paid' } });
    const was = { fulfilledAt: p.fulfilledAt, paidAt: p.paidAt };
    await p.update({ fulfilledAt: null, paidAt: new Date() });
    assert.ok(!codes(await auditor.audit({ organizationId: ws.org })).includes('paid_not_delivered'), 'give delivery an hour before alarming');
    await p.update({ paidAt: new Date(Date.now() - 2 * 3600000) });
    const f = (await auditor.audit({ organizationId: ws.org })).findings.find((x) => x.code === 'paid_not_delivered');
    assert.ok(f && f.paymentId === p.id);
    await p.update(was);
    await p.update({ status: 'mismatch' });
    assert.ok(codes(await auditor.audit({ organizationId: ws.org })).includes('amount_mismatch'));
    await p.update({ status: 'paid' });
  });
  test('a paid term that should have lapsed is flagged', async () => {
    const ws = await trialWorkspace();
    await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    const sub = await BillingSubscription.findByPk(ws.org);
    const was = sub.paidThrough;
    await sub.update({ paidThrough: new Date(Date.now() - 5 * 3600000) });
    assert.ok(codes(await auditor.audit({ organizationId: ws.org })).includes('term_not_lapsed'));
    await sub.update({ paidThrough: was });
  });
  test('invoice numbering: real purchases leave no gap or repeat', async () => {
    const ws = await trialWorkspace();
    await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    const bad = (await auditor.invoiceNumbers());
    assert.deepEqual(bad, [], JSON.stringify(bad));
  });
  test('a gap or repeat in invoice numbers is caught', async () => {
    const ws = await trialWorkspace();
    await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    const { InvoiceCounter } = h.models;
    const fy = (await InvoiceCounter.findAll({ order: [['financialYear', 'DESC']] }))[0];
    const was = fy.lastSeq;
    await fy.update({ lastSeq: was + 3 });
    assert.ok((await auditor.invoiceNumbers()).some((f) => f.code === 'invoice_gap'));
    await fy.update({ lastSeq: was });
    assert.deepEqual(await auditor.invoiceNumbers(), []);
  });
  test('auditing changes nothing', async () => {
    const ws = await trialWorkspace(); await credits.setMode(ws.org, 'enforce'); await credits.balance(ws.org);
    const snap = async () => JSON.stringify([await h.sequelize.query('SELECT COUNT(*) c, COALESCE(SUM(remaining),0) s FROM credit_lots WHERE organization_id = ?', { replacements: [ws.org], type: 'SELECT' }), await h.sequelize.query('SELECT COUNT(*) c FROM credit_transactions WHERE organization_id = ?', { replacements: [ws.org], type: 'SELECT' })]);
    const before = await snap(); await auditor.audit({ organizationId: ws.org }); await auditor.audit();
    assert.equal(await snap(), before);
  });
  test('the daily job logs only problems, never throws, and never prints amounts or names', async () => {
    const lines = []; const orig = console.error; console.error = (x) => lines.push(String(x));
    try { await runBillingAudit(); } finally { console.error = orig; }
    for (const l of lines) { const j = JSON.parse(l); assert.ok(['billing_audit', 'billing_audit_failed'].includes(j.event)); assert.ok(!/@|legalName|gstin/i.test(l)); }
  });
  test('the admin command file is valid and exposes the new commands', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../scripts/billing-admin.js'), 'utf8');
    for (const c of ['preflight', 'audit', 'rollout-status', 'enforce-ready', 'rollout']) assert.match(src, new RegExp(`case '${c}'`));
    require('child_process').execFileSync(process.execPath, ['--check', require('path').join(__dirname, '../../scripts/billing-admin.js')]);
  });
});
