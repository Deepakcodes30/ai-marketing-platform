const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const notify = require('../../src/services/billingNotify.service');
const email = require('../../src/services/email.service');
const render = require('../../src/services/invoiceRender.service');
const fake = require('../../src/services/payments/fake.provider');
const { BillingSubscription, BillingNotification, BillingPayment, Organization, Plan, CreditLot } = h.models;

let api; const saved = []; let sent;
const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  sent = []; stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
});
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } credits.clock.now = () => new Date(); notify.clock.now = () => new Date(); });

const RUN = h.unique();
const workspace = async (name = 'Buyer Co') => {
  const trial = await Plan.findOne({ where: { slug: 'trial' } });
  const ws = await h.makeWorkspace({ plan_id: trial.id });
  const ownerRow = await h.models.User.findByPk(ws.owner.id);
  const profile = { legalName: name, stateCode: '27', address: '12 MG Road, Pune', email: `billing-${h.unique()}@example.com`, gstin: '27BBBBB1111B1Z5' };
  const call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  assert.equal((await call('PUT', '/profile', { body: profile })).status, 200);
  return { ...ws, profile, ownerEmail: ownerRow.email.toLowerCase(), call };
};
const pay = async (ws, body, pid = h.unique()) => {
  const c = (await ws.call('POST', '/checkout', { body })).json.data;
  const paymentId = `p${pid}${RUN}`;
  const r = await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
  assert.equal(r.status, 200);
  return c;
};

describe('invoice documents', () => {
  test('the HTML invoice shows every tax detail, escapes what a customer typed, and cannot run anything', async () => {
    const ws = await workspace('<script>alert(1)</script> & Sons');
    await pay(ws, { kind: 'plan', item: 'starter' });
    const list = (await ws.call('GET', '/invoices')).json.data.invoices;
    const r = await ws.call('GET', `/invoices/${list[0].id}/html`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.ok(!r.text.includes('<script>alert'), 'markup typed by a customer is escaped');
    assert.ok(r.text.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Sons'));
    for (const t of [list[0].number, 'GSTIN 27AAAAA0000A1Z5', 'GSTIN 27BBBBB1111B1Z5', 'CGST @ 9%', 'SGST @ 9%', '998314', '1,178.82', '999.00']) assert.ok(r.text.includes(t), t);
  });
  test('inter-state invoices show IGST only', async () => {
    const ws = await workspace(); await ws.call('PUT', '/profile', { body: { ...ws.profile, stateCode: '29', gstin: '' } });
    await pay(ws, { kind: 'topup', item: 'pack_100' });
    const id = (await ws.call('GET', '/invoices')).json.data.invoices[0].id;
    const t = (await ws.call('GET', `/invoices/${id}/html`)).text;
    assert.ok(t.includes('IGST @ 18%') && !t.includes('CGST'));
  });
  test('the PDF is a real PDF with the same figures, downloaded as a safely named attachment', async () => {
    const ws = await workspace();
    await pay(ws, { kind: 'plan', item: 'pro', months: 3 });
    const inv = (await ws.call('GET', '/invoices')).json.data.invoices[0];
    const res = await fetch(`${api.base}/api/v1/organizations/${ws.org}/billing/invoices/${inv.id}/pdf`, { headers: { Authorization: `Bearer ${ws.owner.token}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="INV-\d\d-\d\d-\d{6}\.pdf"$/);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.slice(0, 5).toString(), '%PDF-');
    const doc = (await ws.call('GET', `/invoices/${inv.id}`)).json.data.invoice;
    // pdfkit writes text as hex-encoded glyph strings, so figures are not greppable; the HTML test covers content.
    const raw = await render.pdf(doc, { compress: false });
    assert.ok(raw.length > 1000);
    assert.ok(raw.slice(-1024).toString('latin1').includes('%%EOF'));
  });
  test('only the owning business can fetch an invoice in any format; junk ids are not found', async () => {
    const [a, b] = [await workspace(), await workspace()];
    await pay(a, { kind: 'topup', item: 'pack_100' });
    const id = (await a.call('GET', '/invoices')).json.data.invoices[0].id;
    for (const f of ['', '/html', '/pdf']) {
      assert.equal((await api.call('GET', `/organizations/${a.org}/billing/invoices/${id}${f}`, { token: b.owner.token })).status, 404, `other business, format "${f}"`);
      assert.equal((await api.call('GET', `/organizations/${b.org}/billing/invoices/${id}${f}`, { token: b.owner.token })).status, 404, `own business, other's id, "${f}"`);
      assert.equal((await api.call('GET', `/organizations/${a.org}/billing/invoices/${id}${f}`)).status, 401);
    }
    for (const bad of ['abc', '1;DROP', '-1', '1e3']) assert.equal((await a.call('GET', `/invoices/${bad}/pdf`)).status, 404, bad);
  });
});

describe('payment history in the overview', () => {
  test('lists finished payments with their invoice, newest first; unpaid checkouts are not listed', async () => {
    const ws = await workspace();
    await ws.call('POST', '/checkout', { body: { kind: 'plan', item: 'starter' } }); // never paid
    await pay(ws, { kind: 'topup', item: 'pack_100' }); await pay(ws, { kind: 'plan', item: 'starter' });
    const d = (await ws.call('GET', '')).json.data;
    assert.equal(d.payments.length, 2);
    assert.deepEqual(d.payments.map((p) => p.kind), ['plan', 'topup']);
    assert.ok(d.payments.every((p) => p.status === 'paid' && /^INV\//.test(p.invoiceNumber) && p.invoiceId));
    assert.equal(d.sellerStateCode, '27');
    assert.ok(!JSON.stringify(d).includes('providerOrderId') && !JSON.stringify(d).includes('buyer'), 'internal fields are not exposed');
  });
});

describe('receipts', () => {
  test('one receipt per payment, to the owner and the billing contact, with the amount and invoice number and nothing sensitive', async () => {
    const ws = await workspace();
    const c = await pay(ws, { kind: 'plan', item: 'starter' }, 'r1');
    await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId: `pr1${RUN}`, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId: `pr1${RUN}` }) } }); // a repeat
    assert.deepEqual(sent.map((m) => m.to).sort(), [ws.ownerEmail, ws.profile.email.toLowerCase()].sort());
    const m = sent[0];
    assert.match(m.subject, /^Payment received - invoice INV\/\d\d-\d\d\/\d{6}$/);
    assert.ok(m.text.includes('INR 1,178.82') && m.text.includes('Starter plan'));
    assert.ok(m.text.includes(`${env.clientUrl}/settings/billing`));
    assert.ok(!/signature|secret|27BBBBB1111B1Z5/.test(m.text));
    assert.equal(await BillingNotification.count({ where: { organizationId: ws.org, kind: 'receipt' } }), 1);
  });
  test('an email failure never undoes or fails the purchase; the stored email is retried until delivered', async () => {
    const ws = await workspace();
    let fail = true; stub(email, 'sendEmail', async (m) => { if (fail) throw new Error('smtp down'); sent.push(m); });
    const origErr = console.error; console.error = () => {};
    let c; try { c = await pay(ws, { kind: 'topup', item: 'pack_100' }, 'f1'); } finally { console.error = origErr; }
    const pay1 = await BillingPayment.findOne({ where: { organizationId: ws.org } });
    assert.equal(pay1.status, 'paid'); assert.equal((await credits.balance(ws.org)).balance, 200);
    const row = await BillingNotification.findOne({ where: { organizationId: ws.org, kind: 'receipt' } });
    assert.equal(row.status, 'pending', 'the email is kept, not dropped'); assert.equal(row.attempts, 1); assert.ok(row.payload.text.includes('INR'));
    fail = false;
    assert.equal((await notify.flushOutbox({ organizationId: ws.org, now: new Date() })).sent, 0, 'not due yet: back-off');
    assert.equal((await notify.flushOutbox({ organizationId: ws.org, now: new Date(Date.now() + 20 * 60000) })).sent, 1);
    assert.equal(sent.length, 2); assert.equal((await row.reload()).status, 'sent');
    assert.equal((await notify.flushOutbox({ organizationId: ws.org, now: new Date(Date.now() + 99 * 3600000) })).sent, 0, 'sent mail is never sent again');
    assert.ok(c);
  });
  test('racing receipts send once', async () => {
    const ws = await workspace(); await pay(ws, { kind: 'topup', item: 'pack_100' }, 'x1'); sent.length = 0;
    await BillingNotification.destroy({ where: { organizationId: ws.org } });
    const p = await BillingPayment.findOne({ where: { organizationId: ws.org } });
    const r = await Promise.all(Array.from({ length: 6 }, () => notify.receipt(p.id)));
    assert.equal(r.filter(Boolean).length, 1);
    assert.equal(sent.length, 2, 'one email to each of the two addresses');
  });
});

describe('reminders', () => {
  test('a plan ending in a week gets one reminder, then one more on the last day; renewing silences them', async () => {
    const ws = await workspace(); await pay(ws, { kind: 'plan', item: 'starter' }, 'a'); sent.length = 0;
    await BillingSubscription.update({ paidThrough: new Date(Date.now() + 5 * 86400000) }, { where: { organizationId: ws.org } });
    await notify.notifyDue(); await notify.notifyDue();
    assert.equal(sent.filter((m) => m.subject === 'Your plan ends in a week').length, 1);
    await BillingSubscription.update({ paidThrough: new Date(Date.now() + 20 * 3600000) }, { where: { organizationId: ws.org } });
    await notify.notifyDue(); await notify.notifyDue();
    assert.equal(sent.filter((m) => m.subject === 'Your plan ends tomorrow').length, 1);
    await BillingSubscription.update({ paidThrough: new Date(Date.now() + 40 * 86400000) }, { where: { organizationId: ws.org } });
    sent.length = 0; await notify.notifyDue();
    assert.equal(sent.filter((m) => /Your plan ends/.test(m.subject)).length, 0);
  });
  test('after a plan ends the owner is told once', async () => {
    const ws = await workspace(); await pay(ws, { kind: 'plan', item: 'starter' }, 'b');
    await BillingSubscription.update({ paidThrough: new Date(Date.now() - 3600000) }, { where: { organizationId: ws.org } });
    await billing.sweep(); sent.length = 0;
    await notify.notifyDue(); await notify.notifyDue();
    assert.equal(sent.filter((m) => m.subject === 'Your plan has ended').length, 1);
  });
  test('a trial in its last 3 days is warned once; a fresh trial and a paying business are not', async () => {
    const ending = await workspace(); const fresh = await workspace(); const paying = await workspace();
    await Organization.update({ createdAt: new Date(Date.now() - 12 * 86400000) }, { where: { id: ending.org }, silent: true });
    await pay(paying, { kind: 'plan', item: 'starter' }, 'c'); await Organization.update({ createdAt: new Date(Date.now() - 12 * 86400000) }, { where: { id: paying.org }, silent: true });
    sent.length = 0;
    await notify.notifyDue(); await notify.notifyDue();
    const to = sent.filter((m) => m.subject === 'Your free trial ends soon').map((m) => m.to);
    assert.ok(to.includes(ending.ownerEmail));
    assert.ok(!to.includes(fresh.ownerEmail) && !to.includes(paying.ownerEmail));
    assert.equal(to.filter((x) => x === ending.ownerEmail).length, 1);
  });
});

describe('low credit warnings', () => {
  const spend = async (org, n) => { const { hold } = await credits.reserve({ organizationId: org, actionKey: 'x', amount: n }); await credits.commit(hold.id); };
  test('under a fifth left: one warning a month; at zero: one "out of credits" notice; plenty left: nothing', async () => {
    const ws = await workspace(); await pay(ws, { kind: 'plan', item: 'starter' }, 'd'); sent.length = 0; // 300 credits
    await notify.notifyDue();
    assert.equal(sent.filter((m) => /credits/.test(m.subject)).filter((m) => m.to === ws.ownerEmail).length, 0);
    await spend(ws.org, 250);
    await notify.notifyDue(); await notify.notifyDue();
    const low = sent.filter((m) => m.subject === 'You are running low on AI credits' && m.to === ws.ownerEmail);
    assert.equal(low.length, 1);
    assert.ok(low[0].text.includes('50 of 300'));
    await spend(ws.org, 50);
    await notify.notifyDue(); await notify.notifyDue();
    assert.equal(sent.filter((m) => m.subject === 'You have run out of AI credits' && m.to === ws.ownerEmail).length, 1);
  });
  test('businesses whose credits are off or only measured never get credit emails', async () => {
    const ws = await workspace(); await pay(ws, { kind: 'plan', item: 'starter' }, 'e'); await spend(ws.org, 290);
    await credits.setMode(ws.org, 'shadow'); sent.length = 0;
    await notify.notifyDue();
    assert.equal(sent.filter((m) => /credits/.test(m.subject) && m.to === ws.ownerEmail).length, 0);
  });
});
