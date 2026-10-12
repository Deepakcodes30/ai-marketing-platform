const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const email = require('../../src/services/email.service');
const auditor = require('../../src/services/billingAudit.service');
const fake = require('../../src/services/payments/fake.provider');
const razorpay = require('../../src/services/payments/razorpay.provider');
const { BillingPayment, BillingInvoice, BillingCreditNote, BillingWebhookEvent, CreditLot, Plan } = h.models;

let api; const saved = []; let sent;
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  sent = []; stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } });

const RUN = h.unique();
const workspace = async (stateCode = '27') => {
  const trial = await Plan.findOne({ where: { slug: 'trial' } });
  const ws = await h.makeWorkspace({ plan_id: trial.id });
  const profile = { legalName: 'Buyer <b>Co</b>', stateCode, address: '12 MG Road, Pune', email: `b-${h.unique()}@example.com`, gstin: stateCode === '27' ? '27BBBBB1111B1Z5' : '' };
  const call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  assert.equal((await call('PUT', '/profile', { body: profile })).status, 200);
  return { ...ws, call };
};
const pay = async (ws, body) => {
  const c = (await ws.call('POST', '/checkout', { body })).json.data;
  const paymentId = `q${h.unique()}${RUN}`;
  const r = await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
  assert.equal(r.json.data.status, 'paid');
  return { c, paymentId, payment: await BillingPayment.findOne({ where: { providerPaymentId: paymentId } }) };
};
const hook = (event) => { const raw = JSON.stringify(event); return api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } }); };
const refundEvent = (paymentId, extra = {}) => ({ id: `evt_${h.unique()}`, type: 'payment.refunded', paymentId, ...extra });
const noteOf = (payment) => BillingCreditNote.findOne({ where: { paymentId: payment.id } });

describe('a full refund issues a credit note', () => {
  test('it mirrors the invoice, in its own numbered series, and links back to it', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'plan', item: 'starter', months: 1 });
    const inv = await BillingInvoice.findOne({ where: { paymentId: payment.id } });
    assert.equal((await hook(refundEvent(paymentId))).status, 200);
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'refunded');
    const n = await noteOf(payment);
    assert.match(n.number, /^CN\/\d\d-\d\d\/\d{6}$/); assert.ok(n.number.length <= 16);
    assert.equal(n.invoiceId, inv.id); assert.equal(n.totalPaise, inv.totalPaise);
    const d = n.document;
    assert.equal(d.type, 'credit_note'); assert.equal(d.against.number, inv.number);
    assert.deepEqual(d.tax, inv.document.tax); assert.deepEqual(d.line, inv.document.line); assert.equal(d.totalPaise, inv.document.totalPaise);
    assert.equal(d.tax.cgstPaise + d.tax.sgstPaise + d.tax.igstPaise + d.line.taxableValuePaise, d.totalPaise);
  });
  test('inter-state sales get an IGST credit note; credit-pack refunds get one too', async () => {
    const ws = await workspace('29');
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    await hook(refundEvent(paymentId));
    const d = (await noteOf(payment)).document;
    assert.equal(d.tax.intraState, false); assert.ok(d.tax.igstPaise > 0 && d.tax.cgstPaise === 0);
  });
  test('the same refund notification twice (or another for the same payment) makes exactly one credit note', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    const e = refundEvent(paymentId);
    await hook(e); await hook(e); await hook(refundEvent(paymentId));
    assert.equal(await BillingCreditNote.count({ where: { paymentId: payment.id } }), 1);
  });
  test('refunds arriving at the same moment still make one note each, with no gap', async () => {
    const ws = await workspace();
    const ps = []; for (let i = 0; i < 4; i += 1) ps.push(await pay(ws, { kind: 'topup', item: 'pack_100' }));
    await Promise.all(ps.flatMap((p) => [hook(refundEvent(p.paymentId)), hook(refundEvent(p.paymentId))]));
    for (const p of ps) assert.equal(await BillingCreditNote.count({ where: { paymentId: p.payment.id } }), 1);
    const nums = (await BillingCreditNote.findAll({ where: { paymentId: ps.map((p) => p.payment.id) } })).map((n) => Number(n.number.split('/')[2])).sort((a, b) => a - b);
    assert.equal(new Set(nums).size, 4); assert.equal(nums[3] - nums[0], 3, 'consecutive numbers');
    assert.deepEqual(await auditor.invoiceNumbers(), [], 'the audit sees no gap in either series');
  });
  test('the refund email goes out once', async () => {
    const ws = await workspace();
    const { paymentId } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    sent.length = 0;
    await hook(refundEvent(paymentId));
    const first = sent.filter((m) => /credit note/i.test(m.subject));
    assert.ok(first.length >= 1, 'the owner is told');
    await hook(refundEvent(paymentId)); await hook(refundEvent(paymentId));
    assert.equal(sent.filter((m) => /credit note/i.test(m.subject)).length, first.length, 'repeats send nothing more');
    assert.match(first[0].text, /CN\//); assert.ok(!/signature|secret/i.test(first[0].text));
  });
});

describe('partial refunds', () => {
  const sum = (notes, k) => notes.reduce((n, x) => n + (k === 'taxable' ? x.document.line.taxableValuePaise : k === 'total' ? x.totalPaise : x.document.tax[k]), 0);
  test('a refund of part of a payment gets its own credit note and changes nothing else; a person is told to look', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    const before = (await credits.balance(ws.org)).balance;
    const e = refundEvent(paymentId, { refundAmountPaise: 11800 });
    assert.equal((await hook(e)).status, 200);
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'paid');
    const n = await noteOf(payment);
    assert.equal(n.totalPaise, 11800);
    assert.equal(n.document.partial, true); assert.match(n.document.reason, /Part of the payment/);
    assert.equal(n.document.line.taxableValuePaise + n.document.tax.cgstPaise + n.document.tax.sgstPaise + n.document.tax.igstPaise, 11800, 'parts add up to the refund');
    assert.equal((await credits.balance(ws.org)).balance, before, 'credits are not touched');
    assert.equal((await BillingWebhookEvent.findOne({ where: { eventId: e.id } })).outcome, 'review');
    assert.ok((await auditor.webhooks()).some((f) => f.code === 'refund_needs_review'));
    assert.equal((await auditor.audit({ organizationId: ws.org })).ok, true, 'a partial note is not an audit error');
  });
  test('refunds in parts add up exactly; the one that completes the refund ends the term and takes credits back', async () => {
    const ws = await workspace('29');
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    const total = payment.totalPaise;
    const first = Math.floor(total / 3); const second = Math.floor(total / 3);
    await hook(refundEvent(paymentId, { refundAmountPaise: first }));
    await hook(refundEvent(paymentId, { refundAmountPaise: second }));
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'paid');
    await hook(refundEvent(paymentId, { refundAmountPaise: total - first - second }));
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'refunded');
    const notes = await BillingCreditNote.findAll({ where: { paymentId: payment.id }, order: [['id', 'ASC']] });
    assert.equal(notes.length, 3);
    const inv = (await BillingInvoice.findOne({ where: { paymentId: payment.id } })).document;
    assert.equal(sum(notes, 'total'), inv.totalPaise);
    assert.equal(sum(notes, 'taxable'), inv.line.taxableValuePaise); assert.equal(sum(notes, 'igstPaise'), inv.tax.igstPaise);
    assert.equal(sum(notes, 'cgstPaise'), 0);
    assert.equal(notes[2].document.partial, true, 'the last one is a part of the whole too');
    assert.equal((await CreditLot.findOne({ where: { organizationId: ws.org, source: 'topup' } })).remaining, 0, 'pack credits taken back when fully refunded');
    assert.deepEqual(await auditor.invoiceNumbers(), []);
  });
  test('a refund bigger than what is left is refused, not guessed at', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    const e = refundEvent(paymentId, { refundAmountPaise: payment.totalPaise + 100 });
    assert.equal((await hook(e)).status, 200);
    assert.equal(await BillingCreditNote.count({ where: { paymentId: payment.id } }), 0);
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'paid');
    assert.equal((await BillingWebhookEvent.findOne({ where: { eventId: e.id } })).outcome, 'review');
  });
  test('the same partial notification, even sent at the same moment, issues one note', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    const e = refundEvent(paymentId, { refundAmountPaise: 5900 });
    await Promise.all([hook(e), hook(e), hook(e)]);
    await hook(e);
    assert.equal(await BillingCreditNote.count({ where: { paymentId: payment.id } }), 1);
  });
  test('a refund of exactly the full amount is a full refund', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    await hook(refundEvent(paymentId, { refundAmountPaise: payment.totalPaise }));
    assert.equal((await BillingPayment.findByPk(payment.id)).status, 'refunded');
    const n = await noteOf(payment); assert.equal(n.document.partial, false);
  });
  test('Razorpay refund notifications carry the refunded amount', () => {
    const raw = Buffer.from(JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { payment_id: 'pay_7', amount: 5000 } } } }));
    const sig = require('crypto').createHmac('sha256', 'whs').update(raw).digest('hex');
    stub(env.payments, 'razorpayWebhookSecret', 'whs');
    const ev = razorpay.parseWebhook(raw, { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'e9' });
    assert.equal(ev.type, 'payment.refunded'); assert.equal(ev.refundAmountPaise, 5000);
  });
});

describe('reading credit notes', () => {
  test('the billing overview points at it; list, HTML and PDF work; HTML is escaped and sandboxed', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'plan', item: 'starter', months: 1 });
    await hook(refundEvent(paymentId));
    const n = await noteOf(payment);
    const ov = (await ws.call('GET', '')).json.data.payments.find((p) => p.id === payment.id);
    assert.equal(ov.creditNoteId, n.id); assert.equal(ov.creditNoteNumber, n.number); assert.equal(ov.status, 'refunded');
    const list = (await ws.call('GET', '/credit-notes')).json.data.creditNotes;
    assert.equal(list.length, 1); assert.equal(list[0].number, n.number);
    const page = await ws.call('GET', `/credit-notes/${n.id}/html`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /sandbox/); assert.equal(page.headers.get('cache-control'), 'private, no-store');
    assert.match(page.text, /Credit note/); assert.match(page.text, new RegExp(n.document.against.number.replace(/\//g, '\\/')));
    assert.ok(!page.text.includes('<b>Co</b>') && page.text.includes('&lt;b&gt;Co&lt;/b&gt;'), 'buyer name is escaped');
    const pdf = await fetch(`${api.base}/api/v1/organizations/${ws.org}/billing/credit-notes/${n.id}/pdf`, { headers: { Authorization: `Bearer ${ws.owner.token}` } });
    assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(pdf.headers.get('content-disposition'), /^attachment; filename="CN-\d\d-\d\d-\d{6}\.pdf"$/);
    assert.equal(Buffer.from(await pdf.arrayBuffer()).slice(0, 5).toString(), '%PDF-');
  });
  test('only the owning business can read it; junk ids and signed-out requests are refused', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const { paymentId, payment } = await pay(a, { kind: 'topup', item: 'pack_100' });
    await hook(refundEvent(paymentId));
    const n = await noteOf(payment);
    const other = (f) => api.call('GET', `/organizations/${a.org}/billing/credit-notes/${n.id}/${f}`, { token: b.owner.token });
    assert.equal((await other('pdf')).status, 404, 'not a member: not found, existence is not revealed');
    assert.equal((await api.call('GET', `/organizations/${b.org}/billing/credit-notes/${n.id}/pdf`, { token: b.owner.token })).status, 404, 'a note id from another business is not found');
    assert.equal((await a.call('GET', '/credit-notes/abc/pdf')).status, 404);
    assert.equal((await a.call('GET', '/credit-notes/999999999/html')).status, 404);
    assert.equal((await api.call('GET', `/organizations/${a.org}/billing/credit-notes`)).status, 401);
    assert.equal((await b.call('GET', '/credit-notes')).json.data.creditNotes.length, 0);
  });
});

describe('refunds from before credit notes existed', () => {
  test('backfill issues the missing note once, in order, and leaves existing ones alone', async () => {
    const ws = await workspace();
    const a = await pay(ws, { kind: 'topup', item: 'pack_100' }); const b = await pay(ws, { kind: 'topup', item: 'pack_100' });
    // simulate an old refund: refunded, with no credit note
    await BillingPayment.update({ status: 'refunded' }, { where: { id: [a.payment.id, b.payment.id] } });
    assert.equal(await noteOf(a.payment), null);
    const r1 = await billing.backfillCreditNotes();
    assert.ok(r1.issued >= 2);
    const na = await noteOf(a.payment); const nb = await noteOf(b.payment);
    assert.equal(Number(nb.number.split('/')[2]), Number(na.number.split('/')[2]) + 1, 'oldest refund gets the earlier number');
    assert.equal((await billing.backfillCreditNotes()).issued, 0, 'repeating changes nothing');
    assert.equal((await auditor.audit({ organizationId: ws.org })).ok, true);
  });
});

describe('audit knows about credit notes', () => {
  test('a refunded payment without a credit note is an error (and the audit is otherwise clean)', async () => {
    const ws = await workspace();
    const { paymentId, payment } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    await hook(refundEvent(paymentId));
    assert.deepEqual((await auditor.audit({ organizationId: ws.org })).findings.filter((f) => f.code !== 'lot_out_of_range'), []);
    const row = (await noteOf(payment)).toJSON();
    await BillingCreditNote.destroy({ where: { id: row.id } });
    try { assert.ok((await auditor.audit({ organizationId: ws.org })).findings.some((f) => f.code === 'no_credit_note' && f.paymentId === payment.id)); }
    finally { await BillingCreditNote.create(row); }
    assert.equal((await auditor.audit({ organizationId: ws.org })).ok, true);
  });
  test('a gap in the credit note series is caught', async () => {
    const { CreditNoteCounter } = h.models;
    const ws = await workspace();
    const { paymentId } = await pay(ws, { kind: 'topup', item: 'pack_100' });
    await hook(refundEvent(paymentId));
    const c = (await CreditNoteCounter.findAll({ order: [['financialYear', 'DESC']] }))[0];
    const was = c.lastSeq;
    await c.update({ lastSeq: was + 2 });
    try { assert.ok((await auditor.invoiceNumbers()).some((f) => f.code === 'credit_note_gap')); }
    finally { await c.update({ lastSeq: was }); }
    assert.deepEqual(await auditor.invoiceNumbers(), []);
  });
});
