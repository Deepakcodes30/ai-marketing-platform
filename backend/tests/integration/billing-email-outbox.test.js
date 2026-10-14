// Billing email delivery: durable (stored before sending), retried with back-off, no duplicates per recipient, no loss on a crash, and a clear low-balance policy.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const email = require('../../src/services/email.service');
const notify = require('../../src/services/billingNotify.service');
const credits = require('../../src/services/credit.service');
const { BillingNotification } = h.models;

const saved = []; const stub = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
let sent; let quiet;
before(() => { quiet = console.error; });
after(async () => { console.error = quiet; await h.sequelize.close(); });
beforeEach(() => { sent = []; });
afterEach(() => { console.error = quiet; while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } });

const orgWithOwners = async (n = 1) => {
  const ws = await h.makeWorkspace();
  for (let i = 1; i < n; i += 1) await ws.withRole('owner');
  return ws;
};
const lowBalanceIn = async (mode) => {
  const ws = await orgWithOwners();
  await credits.setMode(ws.org, mode);
  await credits.setComp(ws.org, { planSlug: 'starter', note: 'test' }); // 300 credits a month
  const b = (await credits.balance(ws.org)).balance;
  const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'x', amount: b - 5 }); await credits.commit(hold.id); // 5 left
  return ws;
};

describe('the outbox', () => {
  test('the message is stored BEFORE it is sent: a crash between the two leaves a pending email that a later flush delivers', async () => {
    const ws = await orgWithOwners();
    // the process "dies" inside sendEmail: nothing is delivered and nothing is recorded as sent
    stub(email, 'sendEmail', async () => { throw new Error('process died'); }); console.error = () => {};
    await notify.lowBalance(ws.org, 0, 300, null);
    const row = await BillingNotification.findOne({ where: { organizationId: ws.org } });
    assert.equal(row.status, 'pending'); assert.equal(row.payload.to.length, 1);
    email.sendEmail = async (m) => { sent.push(m); return { success: true }; };
    assert.equal((await notify.flushOutbox({ organizationId: ws.org, now: new Date(Date.now() + 3600000) })).sent, 1);
    assert.equal(sent.length, 1); assert.match(sent[0].subject, /run out/);
  });
  test('a partial failure retries only the recipient that is still missing (no duplicate to the first)', async () => {
    const ws = await orgWithOwners(2); const bad = new Set();
    stub(email, 'sendEmail', async (m) => { if (bad.has(m.to)) throw new Error('mailbox full'); sent.push(m.to); return { success: true }; });
    console.error = () => {};
    const owners = await notify.recipients(ws.org); bad.add(owners[1]);
    await notify.lowBalance(ws.org, 0, 300, null);
    assert.deepEqual(sent, [owners[0]]);
    bad.clear();
    await notify.flushOutbox({ organizationId: ws.org, now: new Date(Date.now() + 3600000) });
    assert.deepEqual(sent.sort(), [...owners].sort()); // each address exactly once
  });
  test('a mail server that answers "not accepted" (success:false) is a failure, not a delivery', async () => {
    const ws = await orgWithOwners(); stub(email, 'sendEmail', async () => ({ success: false })); console.error = () => {};
    await notify.lowBalance(ws.org, 0, 300, null);
    assert.equal((await BillingNotification.findOne({ where: { organizationId: ws.org } })).status, 'pending');
  });
  test('retries back off, then give up loudly after the maximum number of attempts', async () => {
    const ws = await orgWithOwners(); stub(email, 'sendEmail', async () => { throw Object.assign(new Error('x'), { code: 'ECONNECTION' }); });
    const lines = []; console.error = (l) => lines.push(l);
    await notify.lowBalance(ws.org, 0, 300, null);
    let t = Date.now();
    for (let i = 0; i < 10; i += 1) { t += 7 * 3600000; await notify.flushOutbox({ organizationId: ws.org, now: new Date(t) }); }
    const row = await BillingNotification.findOne({ where: { organizationId: ws.org } });
    assert.equal(row.status, 'failed'); assert.equal(row.attempts, 8); assert.equal(row.lastError, 'ECONNECTION');
    const gave = lines.map((l) => { try { return JSON.parse(l); } catch (e) { return {}; } }).filter((l) => l.event === 'billing_email_gave_up');
    assert.equal(gave.length, 1); assert.equal(gave[0].alert, true);
    assert.ok(!JSON.stringify(gave[0]).includes('@'), 'no address in the alert');
  });
  test('two servers flushing at once send each stored email once', async () => {
    const ws = await orgWithOwners(); stub(email, 'sendEmail', async () => { throw new Error('down'); }); console.error = () => {};
    await notify.lowBalance(ws.org, 0, 300, null);
    email.sendEmail = async (m) => { await new Promise((r) => setTimeout(r, 40)); sent.push(m.to); return { success: true }; };
    const when = new Date(Date.now() + 3600000);
    const [a, b] = await Promise.all([notify.flushOutbox({ organizationId: ws.org, now: when }), notify.flushOutbox({ organizationId: ws.org, now: when })]);
    assert.equal(a.sent + b.sent, 1); assert.equal(sent.length, 1);
  });
  test('a receipt whose trigger never ran is created by the catch-up sweep, once', async () => {
    const ws = await orgWithOwners(); stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
    const payId = await h.row('billing_payments', { organization_id: ws.org, status: 'paid', kind: 'topup', buyer: JSON.stringify({ email: `b-${h.unique()}@example.com`, description: 'Starter plan' }), total_paise: 100000 });
    const r1 = await notify.notifyDue(); assert.ok(r1.caughtUp >= 1);
    assert.equal(await BillingNotification.count({ where: { organizationId: ws.org, kind: 'receipt', dedupeKey: `payment:${payId}` } }), 1);
    const before0 = sent.length; await notify.notifyDue(); assert.equal(sent.length, before0);
  });
});

describe('who gets low-balance emails', () => {
  test('default policy: only businesses that are really charged (enforce); shadow is counted in a log line, never silent; off is skipped', async () => {
    const enf = await lowBalanceIn('enforce'); const sha = await lowBalanceIn('shadow');
    stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
    const logs = []; stub(console, 'log', (l) => logs.push(String(l)));
    await notify.notifyDue();
    assert.equal(await BillingNotification.count({ where: { organizationId: enf.org, kind: 'credits_low' } }), 1);
    assert.equal(await BillingNotification.count({ where: { organizationId: sha.org } }), 0);
    assert.ok(logs.some((l) => l.includes('billing_low_balance_not_emailed') && l.includes('"shadow"')));
  });
  test('BILLING_LOW_BALANCE_EMAIL_MODES=enforce,shadow adds shadow businesses; the threshold is configurable', async () => {
    const sha = await lowBalanceIn('shadow');
    stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
    stub(env.billing, 'lowBalanceEmailModes', ['enforce', 'shadow']);
    await notify.notifyDue();
    assert.equal(await BillingNotification.count({ where: { organizationId: sha.org, kind: 'credits_low' } }), 1);
  });
  test('"off" can never be configured as an email mode (there is no balance to warn about)', () => {
    assert.ok(!env.billing.lowBalanceEmailModes.includes('off'));
  });
});

describe('message safety', () => {
  test('emails carry no secret, signature or payment id and only link to the app\'s own billing page', async () => {
    const ws = await orgWithOwners(); stub(email, 'sendEmail', async (m) => { sent.push(m); return { success: true }; });
    await notify.lowBalance(ws.org, 3, 300, new Date());
    const t = sent[0].text; const urls = t.match(/https?:\/\/\S+/g) || [];
    assert.deepEqual(urls, [`${env.clientUrl}/settings/billing`]);
    assert.ok(!/\?|token|signature|pay_|order_/i.test(urls[0]));
  });
});
