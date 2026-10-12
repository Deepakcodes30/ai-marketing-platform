const h = require('../helpers/db');
const crypto = require('crypto');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const tax = require('../../src/services/tax.service');
const { start } = require('../helpers/http');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const fake = require('../../src/services/payments/fake.provider');
const razorpay = require('../../src/services/payments/razorpay.provider');
const { BillingPayment, BillingInvoice, BillingSubscription, BillingWebhookEvent, Organization, Plan, CreditLot } = h.models;

let api; const saved = [];
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } billing.clock.now = () => new Date(); credits.clock.now = () => new Date(); });

const trial = () => Plan.findOne({ where: { slug: 'trial' } });
const workspace = async (stateCode = '27') => {
  const t = await trial();
  const ws = await h.makeWorkspace({ plan_id: t.id });
  const profile = { legalName: 'Buyer Co', stateCode, address: '12 MG Road, Pune', email: 'owner@example.com', gstin: stateCode === '27' ? '27BBBBB1111B1Z5' : '' };
  return { ...ws, profile, call: (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o }) };
};
const withProfile = async (ws) => { const r = await ws.call('PUT', '/profile', { body: ws.profile }); assert.equal(r.status, 200, JSON.stringify(r.json)); return ws; };
const buy = async (ws, body) => { const r = await ws.call('POST', '/checkout', { body }); assert.equal(r.status, 201, JSON.stringify(r.json)); return r.json.data; };
const RUN = h.unique(); // payment ids are unique per provider, and the test database keeps rows between runs
const payFor = (c, pid = `pay_${h.unique()}`) => { const paymentId = pid.endsWith(RUN) ? pid : pid + RUN; return { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) }; };
const confirm = (ws, c, pid) => ws.call('POST', '/confirm', { body: payFor(c, pid) });
const hook = (event) => { const raw = JSON.stringify(event); return api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } }); };
const captured = (c, paymentId, extra = {}) => ({ id: `evt_${h.unique()}`, type: 'payment.captured', orderId: c.checkout.orderId, paymentId: paymentId + RUN, amountPaise: c.amounts.totalPaise, ...extra });
const bal = async (org) => (await credits.balance(org)).balance;
const fy = () => tax.financialYear(new Date());

describe('GST maths', () => {
  const base = { sellerStateCode: '27', ratePercent: 18 };
  test('same state: CGST + SGST halves; other state: IGST; always adds up exactly', () => {
    assert.deepEqual(tax.computeGst({ subtotalPaise: 99900, buyerStateCode: '27', ...base }), { subtotalPaise: 99900, cgstPaise: 8991, sgstPaise: 8991, igstPaise: 0, taxPaise: 17982, totalPaise: 117882, intraState: true, ratePercent: 18 });
    const inter = tax.computeGst({ subtotalPaise: 99900, buyerStateCode: '29', ...base });
    assert.deepEqual([inter.cgstPaise, inter.sgstPaise, inter.igstPaise, inter.totalPaise], [0, 0, 17982, 117882]);
  });
  test('odd amounts never lose or invent a paisa', () => {
    for (const amt of [1, 7, 333, 12345, 99901, 1000001]) {
      const r = tax.computeGst({ subtotalPaise: amt, buyerStateCode: '27', ...base });
      assert.equal(r.cgstPaise + r.sgstPaise, r.taxPaise);
      assert.equal(r.subtotalPaise + r.taxPaise, r.totalPaise);
      assert.ok(Math.abs(r.cgstPaise - r.sgstPaise) <= 1);
    }
  });
  test('rejects nonsense amounts and state codes', () => {
    for (const bad of [0, -5, 1.5, '100', NaN]) assert.throws(() => tax.computeGst({ subtotalPaise: bad, buyerStateCode: '27', ...base }), { code: 'VALIDATION_ERROR' });
    assert.throws(() => tax.computeGst({ subtotalPaise: 100, buyerStateCode: '00', ...base }), { code: 'VALIDATION_ERROR' });
  });
  test('GSTIN must be well formed and match the state', () => {
    assert.equal(tax.validateGstin('27bbbbb1111b1z5', '27'), '27BBBBB1111B1Z5');
    assert.equal(tax.validateGstin('', '27'), null);
    assert.throws(() => tax.validateGstin('NOTAGSTIN12345X', '27'), { code: 'VALIDATION_ERROR' });
    assert.throws(() => tax.validateGstin('29BBBBB1111B1Z5', '27'), { code: 'VALIDATION_ERROR' });
  });
  test('the Indian financial year turns over on 1 April IST', () => {
    assert.equal(tax.financialYear(new Date('2027-03-31T10:00:00Z')), '26-27');
    assert.equal(tax.financialYear(new Date('2027-03-31T19:00:00Z')), '27-28', '00:30 IST on 1 April already belongs to the new year');
    assert.equal(tax.financialYear(new Date('2026-10-12T00:00:00Z')), '26-27');
  });
});

describe('checkout', () => {
  test('needs billing details, an owner, a configured seller and an open provider', async () => {
    const ws = await workspace();
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter' } })).json.error.code, 'BILLING_PROFILE_REQUIRED');
    await withProfile(ws);
    const editor = await ws.withRole('editor');
    assert.equal((await ws.call('POST', '/checkout', { token: editor.token, body: { kind: 'plan', item: 'starter' } })).status, 403);
    assert.equal((await ws.call('PUT', '/profile', { token: editor.token, body: ws.profile })).status, 403);
    env.seller.gstin = '';
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter' } })).json.error.code, 'SELLER_NOT_CONFIGURED');
    env.seller.gstin = '27AAAAA0000A1Z5'; env.payments.provider = 'none';
    assert.equal((await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter' } })).json.error.code, 'PAYMENTS_NOT_CONFIGURED');
  });
  test('the price is computed on the server: plan x months + GST, split by state; the client cannot name a price', async () => {
    const intra = await withProfile(await workspace('27'));
    const c = await buy(intra, { kind: 'plan', item: 'starter', months: 3 });
    assert.deepEqual(c.amounts, { subtotalPaise: 299700, cgstPaise: 26973, sgstPaise: 26973, igstPaise: 0, totalPaise: 353646, currency: 'INR' });
    const inter = await withProfile(await workspace('29'));
    const d = await buy(inter, { kind: 'topup', item: 'pack_100' });
    assert.deepEqual([d.amounts.subtotalPaise, d.amounts.igstPaise, d.amounts.cgstPaise, d.amounts.totalPaise], [39900, 7182, 0, 47082]);
    const r = await intra.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter', amountPaise: 1, totalPaise: 1 } });
    assert.equal(r.json.data.amounts.totalPaise, 117882, 'a client-supplied amount is ignored; the server price is used');
  });
  test('unavailable things are refused: the trial (not for sale), unknown plans / packs, odd term lengths', async () => {
    const ws = await withProfile(await workspace());
    for (const [body, status] of [[{ kind: 'plan', item: 'trial' }, 404], [{ kind: 'plan', item: 'nope' }, 404], [{ kind: 'topup', item: 'nope' }, 404], [{ kind: 'plan', item: 'pro', months: 2 }, 422], [{ kind: 'plan', item: 'pro', months: 0 }, 422], [{ kind: 'gift', item: 'x' }, 422]]) {
      assert.equal((await ws.call('POST', '/checkout', { body })).status, status, JSON.stringify(body));
    }
  });
  test('the fake provider is refused in production', () => {
    const was = env.nodeEnv; env.nodeEnv = 'production';
    try { assert.throws(() => require('../../src/services/payments').get('fake'), { code: 'PAYMENTS_NOT_CONFIGURED' }); } finally { env.nodeEnv = was; }
  });
});

describe('paying for a plan', () => {
  test('a confirmed payment starts the term, switches the plan, grants its credits, and issues a numbered GST invoice', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter', months: 1 });
    const r = await confirm(ws, c);
    assert.deepEqual(r.json.data, { status: 'paid' });
    const sub = await BillingSubscription.findByPk(ws.org);
    assert.equal(sub.status, 'active');
    assert.ok(Math.abs(sub.paidThrough - (Date.now() + 30 * 86400000)) < 2 * 86400000);
    assert.equal((await Organization.findByPk(ws.org)).planId, (await Plan.findOne({ where: { slug: 'starter' } })).id);
    assert.equal(await bal(ws.org), 300, 'the trial credits are replaced by the Starter plan credits');
    const list = (await ws.call('GET', '/invoices')).json.data.invoices;
    assert.equal(list.length, 1);
    assert.match(list[0].number, new RegExp(`^INV/${fy()}/\\d{6}$`));
    assert.ok(list[0].number.length <= 16, 'GST allows at most 16 characters');
    const doc = (await ws.call('GET', `/invoices/${list[0].id}`)).json.data.invoice;
    assert.equal(doc.seller.gstin, '27AAAAA0000A1Z5');
    assert.equal(doc.buyer.gstin, '27BBBBB1111B1Z5');
    assert.deepEqual([doc.line.taxableValuePaise, doc.tax.cgstPaise, doc.tax.sgstPaise, doc.tax.igstPaise, doc.totalPaise], [99900, 8991, 8991, 0, 117882]);
    assert.equal(doc.line.sac, '998314');
    assert.equal(doc.placeOfSupply, '27');
  });
  test('confirming again, or the provider webhook arriving too, changes nothing: one invoice, one set of credits', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    await confirm(ws, c, 'pay_A');
    await confirm(ws, c, 'pay_A');
    const w = await hook(captured(c, 'pay_A'));
    assert.equal(w.status, 200);
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 1);
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org, source: 'plan', granted: 300 } }), 1);
    assert.equal(await bal(ws.org), 300);
    const sub = await BillingSubscription.findByPk(ws.org);
    assert.ok(sub.paidThrough < new Date(Date.now() + 32 * 86400000), 'the term was added once');
  });
  test('confirm + webhook + duplicate webhook at the same instant: still exactly one of everything', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'pro' });
    const ev = captured(c, 'pay_RACE');
    await Promise.all([confirm(ws, c, 'pay_RACE'), hook(ev), hook(ev), hook({ ...ev, id: `evt_${h.unique()}` })]);
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 1);
    assert.equal(await bal(ws.org), 1000);
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org, source: 'plan', granted: 1000 } }), 1);
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'paid');
  });
  test('a wrong signature is refused and nothing is delivered', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    const r = await ws.call('POST', '/confirm', { body: { ...payFor(c, 'pay_X'), signature: 'f'.repeat(64) } });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'INVALID_SIGNATURE');
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'created');
    assert.equal(await bal(ws.org), 100, 'still the trial credits');
  });
  test('a signature made for a different order cannot be used on this one', async () => {
    const [a, b] = [await withProfile(await workspace()), await withProfile(await workspace())];
    const ca = await buy(a, { kind: 'plan', item: 'starter' }); const cb = await buy(b, { kind: 'plan', item: 'starter' });
    const sigForA = payFor(ca, 'pay_1');
    const r = await b.call('POST', '/confirm', { body: { ...sigForA, orderId: cb.checkout.orderId } });
    assert.equal(r.status, 400);
  });
  test('paying a different amount than was ordered is NOT delivered (flagged as a mismatch)', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'pro' });
    await hook(captured(c, 'pay_SHORT', { amountPaise: 100 }));
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'mismatch');
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 0);
    assert.equal(await BillingSubscription.count({ where: { organizationId: ws.org } }), 0);
    assert.equal(await bal(ws.org), 100);
  });
  test('a failed payment event marks only an unpaid checkout failed; it cannot undo a paid one', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    await hook({ id: `evt_${h.unique()}`, type: 'payment.failed', orderId: c.checkout.orderId, paymentId: 'pay_F' });
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'failed');
    await confirm(ws, c, 'pay_F2'); // the customer retried and paid
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'paid');
    await hook({ id: `evt_${h.unique()}`, type: 'payment.failed', orderId: c.checkout.orderId, paymentId: 'pay_F3' });
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'paid');
  });
  test('if delivering the credits fails, the webhook fails (so the provider retries) and the retry finishes the job exactly once', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    let fails = 1; const real = credits.syncPlanCredits;
    stub(credits, 'syncPlanCredits', async (...a) => { if (fails-- > 0) throw new Error('db blip'); return real(...a); });
    const ev = captured(c, 'pay_RETRY');
    const origErr = console.error; console.error = () => {};
    let first; try { first = await hook(ev); } finally { console.error = origErr; }
    assert.equal(first.status, 500);
    assert.equal((await BillingWebhookEvent.findOne({ where: { eventId: ev.id } })).outcome, 'failed');
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).fulfilledAt, null);
    assert.equal((await hook(ev)).status, 200, 'the same event id is processed again because it failed before');
    assert.equal(await bal(ws.org), 300);
    assert.ok((await BillingPayment.findOne({ where: { organizationId: ws.org } })).fulfilledAt);
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 1);
    assert.equal((await hook(ev)).status, 200);
    assert.equal(await bal(ws.org), 300);
  });
});

describe('terms, upgrades and lapse', () => {
  test('renewing the same plan adds to the end of the current term; an upgrade starts now and swaps the plan credits', async () => {
    const ws = await withProfile(await workspace());
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'starter', months: 1 }), 'p1');
    const first = (await BillingSubscription.findByPk(ws.org)).paidThrough;
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'starter', months: 1 }), 'p2');
    const second = (await BillingSubscription.findByPk(ws.org)).paidThrough;
    assert.ok(second - first > 27 * 86400000 && second - first < 32 * 86400000, 'one more month on top of the existing term');
    const cr = (await credits.balance(ws.org));
    assert.equal(cr.balance, 300, 'renewing does not stack another 300 on top this month');
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'pro', months: 1, acknowledgeForfeit: true }), 'p3');
    const b = await credits.balance(ws.org);
    assert.equal(b.plan.slug, 'pro');
    assert.equal(b.balance, 1000, 'Starter credits removed, Pro credits granted');
    assert.equal(b.lots.filter((l) => l.source === 'plan').length, 1);
  });
  test('credits already spent stay spent when upgrading (no free refill beyond the new plan)', async () => {
    const ws = await withProfile(await workspace());
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'starter' }), 'q1');
    const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'x', amount: 100 }); await credits.commit(hold.id);
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'pro', acknowledgeForfeit: true }), 'q2');
    assert.equal(await bal(ws.org), 1000);
  });
  test('when a term ends the business drops to the trial plan: features stay, plan credits stop, top-ups survive', async () => {
    const ws = await withProfile(await workspace());
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'starter' }), 'l1');
    await confirm(ws, await buy(ws, { kind: 'topup', item: 'pack_100' }), 'l2');
    assert.equal(await bal(ws.org), 400);
    await Organization.update({ createdAt: new Date(Date.now() - 40 * 86400000) }, { where: { id: ws.org }, silent: true }); // the 14-day trial window is long over
    await BillingSubscription.update({ paidThrough: new Date(Date.now() - 1000) }, { where: { organizationId: ws.org } });
    const r = await billing.sweep();
    assert.ok(r.lapsed >= 1);
    assert.equal((await BillingSubscription.findByPk(ws.org)).status, 'expired');
    const b = await credits.balance(ws.org);
    assert.equal(b.plan.slug, 'trial');
    assert.equal(b.balance, 100, 'only the top-up is left');
    assert.equal((await billing.sweep()).lapsed, 0);
  });
  test('a lapse does not touch a business that has since moved to another plan', async () => {
    const ws = await withProfile(await workspace());
    await confirm(ws, await buy(ws, { kind: 'plan', item: 'starter' }), 'm1');
    const pro = await Plan.findOne({ where: { slug: 'pro' } });
    await Organization.update({ planId: pro.id }, { where: { id: ws.org } });
    await BillingSubscription.update({ paidThrough: new Date(Date.now() - 1000) }, { where: { organizationId: ws.org } });
    await billing.sweep();
    assert.equal((await Organization.findByPk(ws.org)).planId, pro.id);
  });
  test('checkouts nobody finished are closed after a day; a capture that still arrives later is honoured, not lost', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    await BillingPayment.update({ createdAt: new Date(Date.now() - 25 * 3600000) }, { where: { organizationId: ws.org }, silent: true });
    assert.ok((await billing.sweep()).expiredCheckouts >= 1);
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'expired');
    await confirm(ws, c, 'late'); // the provider really captured it: taking the money and giving nothing would be the worse failure
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'paid');
    assert.equal(await BillingInvoice.count({ where: { organizationId: ws.org } }), 1);
  });
});

describe('top-ups and refunds', () => {
  test('a credit pack adds its credits once, expiring after the configured days', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'topup', item: 'pack_500' });
    await Promise.all([confirm(ws, c, 'pt1'), hook(captured(c, 'pt1'))]);
    await confirm(ws, c, 'pt1');
    const lots = await CreditLot.findAll({ where: { organizationId: ws.org, source: 'topup' } });
    assert.equal(lots.length, 1);
    assert.equal(lots[0].granted, 500);
    assert.ok(Math.abs(lots[0].expiresAt - (Date.now() + 365 * 86400000)) < 86400000);
    assert.equal(await bal(ws.org), 600);
  });
  test('a refund takes top-up credits back as far as they are still there; a refunded plan term ends', async () => {
    const ws = await withProfile(await workspace());
    const t = await buy(ws, { kind: 'topup', item: 'pack_100' }); await confirm(ws, t, 'r1');
    const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'x', amount: 70 }); await credits.commit(hold.id);
    await hook({ id: `evt_${h.unique()}`, type: 'payment.refunded', paymentId: 'r1' + RUN });
    assert.equal((await BillingPayment.findOne({ where: { providerPaymentId: 'r1' + RUN } })).status, 'refunded');
    assert.equal(await bal(ws.org), 30, 'only the pack\'s own remaining credits (30) were taken back, not the trial credits that were spent first');
    const lot = await CreditLot.findOne({ where: { organizationId: ws.org, source: 'topup' } });
    assert.equal(lot.remaining, 0);
    const p = await buy(ws, { kind: 'plan', item: 'starter' }); await confirm(ws, p, 'r2');
    await hook({ id: `evt_${h.unique()}`, type: 'payment.refunded', paymentId: 'r2' + RUN });
    assert.equal((await BillingSubscription.findByPk(ws.org)).status, 'expired');
    assert.equal((await credits.balance(ws.org)).plan.slug, 'trial');
  });
});

describe('invoice numbers', () => {
  test('numbers are unique and gap-free even when many businesses pay at the same moment', async () => {
    const wss = await Promise.all(Array.from({ length: 6 }, async () => withProfile(await workspace())));
    const cs = await Promise.all(wss.map((w) => buy(w, { kind: 'topup', item: 'pack_100' })));
    await Promise.all(wss.map((w, i) => confirm(w, cs[i], `par${i}${h.unique()}`)));
    const nums = (await BillingInvoice.findAll({ where: { organizationId: wss.map((w) => w.org) }, attributes: ['number'], raw: true })).map((r) => Number(r.number.split('/')[2])).sort((a, b) => a - b);
    assert.equal(nums.length, 6);
    assert.equal(new Set(nums).size, 6);
    assert.equal(nums[5] - nums[0], 5, 'consecutive');
  });
  test('an invoice is frozen when issued: later changes to the seller or buyer details do not rewrite it', async () => {
    const ws = await withProfile(await workspace());
    await confirm(ws, await buy(ws, { kind: 'topup', item: 'pack_100' }), 'fz');
    env.seller.name = 'Renamed Ltd'; await ws.call('PUT', '/profile', { body: { ...ws.profile, legalName: 'Other Name' } });
    const id = (await ws.call('GET', '/invoices')).json.data.invoices[0].id;
    const doc = (await ws.call('GET', `/invoices/${id}`)).json.data.invoice;
    assert.equal(doc.seller.name, 'Acme Software Pvt Ltd');
    assert.equal(doc.buyer.name, 'Buyer Co');
  });
});

describe('webhook security', () => {
  test('unsigned, wrongly signed, empty and unknown-provider webhooks do nothing', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    const raw = JSON.stringify(captured(c, 'pay_EVIL'));
    for (const headers of [{}, { 'x-fake-signature': 'f'.repeat(64) }, { 'x-fake-signature': '' }]) {
      const r = await api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', ...headers } });
      assert.equal(r.status, 400);
    }
    assert.equal((await api.call('POST', '/billing/webhooks/stripe', { raw, headers: { 'content-type': 'application/json' } })).status, 404);
    assert.equal((await api.call('POST', '/billing/webhooks/fake', { raw: '', headers: { 'content-type': 'application/json' } })).status, 400);
    assert.equal((await BillingPayment.findOne({ where: { organizationId: ws.org } })).status, 'created');
  });
  test('a validly signed event for an order we never made is ignored, not an error', async () => {
    const r = await hook({ id: `evt_${h.unique()}`, type: 'payment.captured', orderId: 'order_unknown', paymentId: 'p', amountPaise: 100 });
    assert.equal(r.status, 200);
  });
  test('a captured event cannot be replayed against another order by changing the order id (the signature covers the body)', async () => {
    const ws = await withProfile(await workspace());
    const c = await buy(ws, { kind: 'plan', item: 'starter' });
    const real = JSON.stringify(captured(c, 'pay_R'));
    const sig = fake.signWebhook(Buffer.from(real));
    const tampered = real.replace('pay_R', 'pay_T');
    const r = await api.call('POST', '/billing/webhooks/fake', { raw: tampered, headers: { 'content-type': 'application/json', 'x-fake-signature': sig } });
    assert.equal(r.status, 400);
  });
});

describe('isolation between businesses', () => {
  test('one business cannot see, confirm or read another\'s billing', async () => {
    const [a, b] = [await withProfile(await workspace()), await withProfile(await workspace())];
    const c = await buy(a, { kind: 'plan', item: 'starter' }); await confirm(a, c, 'iso1');
    const invId = (await a.call('GET', '/invoices')).json.data.invoices[0].id;
    for (const [m, p, body] of [['GET', '', undefined], ['GET', '/invoices', undefined], ['GET', `/invoices/${invId}`, undefined], ['POST', '/checkout', { kind: 'plan', item: 'starter' }], ['PUT', '/profile', a.profile]]) {
      const r = await api.call(m, `/organizations/${a.org}/billing${p}`, { token: b.owner.token, body });
      assert.equal(r.status, 404, `${m} ${p}`);
    }
    const own = await api.call('GET', `/organizations/${b.org}/billing/invoices/${invId}`, { token: b.owner.token });
    assert.equal(own.status, 404, 'an invoice id from another business is not found under your own');
    assert.equal(await bal(b.org), 100);
    assert.equal((await api.call('GET', `/organizations/${a.org}/billing`)).status, 401);
  });
  test('the order of another business cannot be confirmed from yours', async () => {
    const [a, b] = [await withProfile(await workspace()), await withProfile(await workspace())];
    const c = await buy(a, { kind: 'plan', item: 'starter' });
    const r = await b.call('POST', '/confirm', { body: payFor(c, 'x1') });
    assert.equal(r.status, 404);
  });
  test('overview shows the catalogue, the plan and whether payments are open', async () => {
    const ws = await withProfile(await workspace());
    const d = (await ws.call('GET', '')).json.data;
    assert.equal(d.paymentsEnabled, true);
    assert.equal(d.plan.slug, 'trial');
    assert.deepEqual(d.catalog.plans.map((p) => p.slug), ['starter', 'pro', 'agency']);
    assert.equal(d.catalog.gstPercent, 18);
    assert.equal(d.profile.legalName, 'Buyer Co');
  });
});

describe('Razorpay adapter', () => {
  test('checkout and webhook signatures are HMAC-SHA256 and compared safely', () => {
    env.payments.razorpayKeySecret = 'ksecret'; env.payments.razorpayWebhookSecret = 'wsecret';
    const sig = crypto.createHmac('sha256', 'ksecret').update('order_1|pay_1').digest('hex');
    assert.equal(razorpay.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: sig }), true);
    assert.equal(razorpay.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_2', signature: sig }), false);
    assert.equal(razorpay.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: undefined }), false);
    const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9', order_id: 'order_9', amount: 117882 } } } }));
    const ws = crypto.createHmac('sha256', 'wsecret').update(raw).digest('hex');
    assert.deepEqual(razorpay.parseWebhook(raw, { 'x-razorpay-signature': ws, 'x-razorpay-event-id': 'evt_1' }), { id: 'evt_1', type: 'payment.captured', orderId: 'order_9', paymentId: 'pay_9', amountPaise: 117882, refundAmountPaise: null });
    assert.equal(razorpay.parseWebhook(raw, { 'x-razorpay-signature': 'bad' }), null);
    env.payments.razorpayWebhookSecret = '';
    assert.equal(razorpay.parseWebhook(raw, { 'x-razorpay-signature': ws }), null, 'with no secret configured nothing is trusted');
  });
  test('refund events map to a refund; order creation uses the key and hides provider errors', async () => {
    env.payments.razorpayWebhookSecret = 'wsecret';
    const raw = Buffer.from(JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { payment_id: 'pay_7' } } } }));
    const sig = crypto.createHmac('sha256', 'wsecret').update(raw).digest('hex');
    assert.equal(razorpay.parseWebhook(raw, { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'e2' }).type, 'payment.refunded');
    const axios = require('axios');
    env.payments.razorpayKeyId = 'rzp_test_x'; env.payments.razorpayKeySecret = 'ksecret';
    let seen;
    stub(axios, 'post', async (url, body, opts) => { seen = { url, body, auth: opts.auth }; return { data: { id: 'order_real_1' } }; });
    const o = await razorpay.createOrder({ amountPaise: 117882, currency: 'INR', receipt: 'o1-abc', notes: {} });
    assert.equal(o.providerOrderId, 'order_real_1');
    assert.equal(o.checkout.key, 'rzp_test_x');
    assert.ok(!JSON.stringify(o).includes('ksecret'), 'the secret never reaches the browser');
    assert.equal(seen.body.amount, 117882);
    stub(axios, 'post', async () => { const e = new Error('Razorpay says: key rzp_test_x invalid'); e.response = { status: 401 }; throw e; });
    const origErr = console.error; console.error = () => {};
    try { await assert.rejects(() => razorpay.createOrder({ amountPaise: 1, currency: 'INR', receipt: 'r' }), (e) => e.code === 'PAYMENT_PROVIDER_ERROR' && !/rzp_test|Razorpay says/.test(e.message)); } finally { console.error = origErr; }
    env.payments.razorpayKeyId = ''; env.payments.razorpayKeySecret = '';
  });
});
