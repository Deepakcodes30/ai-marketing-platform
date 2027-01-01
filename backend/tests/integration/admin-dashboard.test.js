// Admin Phase 8: the Overview figures by role, what needs attention, the Checks page, confirming prices, and one journey through every part of the panel.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const totp = require('../../src/utils/totp.util');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const auditor = require('../../src/services/billingAudit.service');
const readiness = require('../../src/services/billingReadiness.service');
const sync = require('../../src/services/pricing/sync');
const fake = require('../../src/services/payments/fake.provider');
const roles = require('../../src/config/adminRoles');
const { AdminMember, AdminAuditLog, Plan, CreditAction, CreditPack, AiUsageEvent, Organization, BillingSubscription } = h.models;

const PASSWORD = 'correct horse battery staple';
const DAY = 86400000;
const TABLES = ['subscription_terms', 'price_version_events', 'plan_version_events', 'plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions', 'provider_rate_versions', 'fx_rate_versions', 'ai_usage_events', 'scheduler_leases', 'admin_audit_log', 'admin_sessions', 'admin_members'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); };
let api; let passwordHash; let boss; let originalActions; let originalPlans;
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const answer = (r) => [r.status, r.json?.error?.code];
const req = (who, method, url, body) => api.call(method, `/admin${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
const get = async (url, who = boss) => ok(await req(who, 'GET', url));
const post = async (url, body, who = boss) => ok(await req(who, 'POST', url, { reason: 'test', password: PASSWORD, ...body }));
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  const secret = roles.MFA_ROLES.includes(role) ? totp.generateSecret() : null;
  await AdminMember.create({ userId: u.id, role, status: 'active', totpSecret: secret && encrypt(secret), totpEnabledAt: secret ? new Date() : null });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD, ...(secret ? { code: totp.codeAt(secret) } : {}) } })).token;
  return u;
};
const restore = async () => {
  for (const a of originalActions) await CreditAction.update(a, { where: { actionKey: a.actionKey } });
  for (const p of originalPlans) await Plan.update(p, { where: { id: p.id } });
};
const attention = async (who) => (await get('/dashboard', who)).attention.map((a) => a.text).join('\n');

before(async () => {
  api = await start(); passwordHash = await hashPassword(PASSWORD);
  originalActions = (await CreditAction.findAll({ raw: true })).map(({ createdAt, updatedAt, ...a }) => a);
  originalPlans = (await Plan.findAll()).map((p) => ({ id: p.id, pricePaise: p.pricePaise, priceMonthly: p.priceMonthly, monthlyCredits: p.monthlyCredits }));
});
beforeEach(async () => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce';
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  await wipe(); await restore(); await sync.mirror(); boss = await admin('super_admin');
});
afterEach(() => { billing.clock.now = () => new Date(); credits.clock.now = () => new Date(); });
after(async () => { await wipe(); await restore(); env.billing.defaultMode = 'off'; env.payments.provider = 'none'; await api.close(); await h.sequelize.close(); });

describe('the Overview page', () => {
  test('each role gets the parts it may see and nothing else', async () => {
    const expected = {
      super_admin: ['money', 'customers', 'credits'], admin: ['money', 'customers', 'credits'], finance_admin: ['money', 'customers', 'credits'], analyst: ['money', 'customers', 'credits'],
      support_admin: ['customers', 'credits'], operations_admin: ['customers'],
    };
    for (const role of Object.keys(roles.ROLES)) {
      const d = await get('/dashboard', role === 'super_admin' ? boss : await admin(role));
      assert.deepEqual(['money', 'customers', 'credits'].filter((k) => d[k] !== null), expected[role], role);
      assert.equal(d.attention.some((a) => a.href === '/admin/providers'), ['super_admin', 'admin', 'finance_admin', 'analyst'].includes(role), `${role}: only what it can open`);
    }
    assert.equal((await req(await h.makeUser(), 'GET', '/dashboard')).status, 403);
  });

  test('counts paying, free and ending businesses once each', async () => {
    const before = (await get('/dashboard')).customers;
    const starter = await Plan.findOne({ where: { slug: 'starter' } });
    const [paid, both, free, suspended] = [await h.makeOrg({ name: 'Ending paid' }), await h.makeOrg(), await h.makeOrg({ name: 'Ending free' }), await h.makeOrg()];
    await credits.setComp(both, { planSlug: 'pro' });
    await credits.setComp(free, { planSlug: 'pro', until: new Date(Date.now() + 2 * DAY) });
    for (const [id, days] of [[paid, 3], [both, 60]]) await BillingSubscription.create({ organizationId: id, planId: starter.id, status: 'active', paidThrough: new Date(Date.now() + days * DAY) });
    await Organization.update({ status: 'suspended' }, { where: { id: suspended } });
    const now = (await get('/dashboard')).customers;
    assert.deepEqual(['businesses', 'newBusinesses', 'paying', 'freeAccess', 'suspended'].map((k) => now[k] - before[k]), [4, 4, 2, 1, 1]);
    const mine = now.endingSoon.filter((e) => [paid, both, free].includes(e.organizationId));
    assert.deepEqual(mine.map((e) => [e.name, e.kind]), [['Ending free', 'free'], ['Ending paid', 'paid']]);
    await BillingSubscription.destroy({ where: { organizationId: [paid, both] } });
    await Organization.update({ status: 'active' }, { where: { id: suspended } });
  });

  test('credits used leaves out what a failed action gave back', async () => {
    const org = await h.makeOrg({ plan_id: null });
    await credits.grant({ organizationId: org, source: 'topup', amount: 100, idempotencyKey: `d${h.unique()}` });
    const before = (await get('/dashboard')).credits;
    const take = (amount) => credits.reserve({ organizationId: org, actionKey: 'carousel_generate', amount }).then((r) => r.hold.id);
    await credits.commit(await take(10)); await credits.release(await take(40), 'failed');
    const now = (await get('/dashboard')).credits;
    assert.equal(now.used - before.used, 10);
    assert.ok(now.top.some((t) => t.action === 'Generate a carousel'));
  });

  test('says what needs doing, and stops saying it once it is done', async () => {
    await AiUsageEvent.create({ source: 'system', kind: 'text', provider: 'anthropic', model: 'claude-sonnet-5', status: 'ok', inputTokens: 10 });
    await h.sequelize.query("INSERT INTO scheduler_leases (name, holder, token, expires_at, last_started_at, last_finished_at, last_status, runs, created_at, updated_at) VALUES ('billing.sweep', 'x', 1, NOW(), NOW(), NOW(), 'failed', 1, NOW(), NOW())");
    let text = await attention();
    for (const words of [/1 AI model in use has no price/, /no dollar exchange rate/, /prices have not been confirmed/, /1 background job failed or stopped running/]) assert.match(text, words);
    await post('/providers/rates', { provider: 'anthropic', model: 'claude-sonnet-5', currency: 'USD', prices: { inputPerMTok: 3 }, effectiveFrom: '2026-01-01', source: 'price page' });
    await post('/providers/fx', { rate: 88, effectiveFrom: '2026-01-01', source: 'bank' });
    await h.sequelize.query("UPDATE scheduler_leases SET last_status = 'ok'");
    text = await attention();
    for (const words of [/has no price/, /exchange rate/, /background job/]) assert.doesNotMatch(text, words);
    await h.sequelize.query('UPDATE scheduler_leases SET last_finished_at = DATE_SUB(NOW(), INTERVAL 3 DAY), last_started_at = DATE_SUB(NOW(), INTERVAL 3 DAY)');
    assert.match(await attention(), /background job failed or stopped/, 'a job that went quiet is noticed too');
  });
});

describe('the Checks page', () => {
  const seen = (c) => ({ actions: Object.fromEntries(c.unconfirmed.actions.map((a) => [a.key, a.credits])), plans: Object.fromEntries(c.unconfirmed.plans.map((p) => [p.slug, p.pricePaise])) });

  test('confirming prices changes none of them, and only what was seen is confirmed', async () => {
    await CreditAction.update({ provisional: true }, { where: {} });
    const c = await get('/checks');
    assert.equal(c.unconfirmed.actions.length, await CreditAction.count());
    assert.deepEqual(c.unconfirmed.plans.map((p) => p.slug).sort(), ['agency', 'pro', 'starter']);
    const prices = async () => JSON.stringify(await CreditAction.findAll({ attributes: ['actionKey', 'credits'], order: [['actionKey', 'ASC']], raw: true }));
    const before = await prices();
    const wrong = seen(c); wrong.actions.hook_generate += 1;
    assert.deepEqual(answer(await req(boss, 'POST', '/checks/confirm-prices', { ...wrong, reason: 'test', password: PASSWORD })), [409, 'STALE']);
    assert.equal(await CreditAction.count({ where: { provisional: false } }), 0);
    await post('/checks/confirm-prices', seen(c));
    assert.equal(await prices(), before);
    assert.deepEqual((await get('/checks')).unconfirmed, { actions: [], plans: [] });
    assert.equal((await AdminAuditLog.findOne({ where: { action: 'pricing.prices_confirmed' } })).reason, 'test');
    await Plan.update({ pricePaise: 99900, name: 'Starter' }, { where: { slug: 'starter' } });
    assert.deepEqual((await readiness.unconfirmedPrices()).plans, [], 'the confirmed price is remembered');
    assert.deepEqual(answer(await req(await admin('operations_admin'), 'POST', '/checks/confirm-prices', { ...seen(c), reason: 'test', password: PASSWORD })), [403, 'FORBIDDEN']);
  });

  test('shows setup, records, jobs and settings that no longer count, and changes nothing', async () => {
    process.env.TOPUP_VALID_DAYS = '30'; process.env.AI_RATE_CARD_PATH = '/x.json';
    try {
      const log = await AdminAuditLog.count();
      const c = await get('/checks', await admin('operations_admin'));
      assert.ok(c.setup.items.some((i) => i.id === 'migrations' && i.level === 'ok'));
      assert.equal(typeof c.records.ok, 'boolean');
      assert.deepEqual([c.priceDifferences, c.retired.length, c.modes.defaultMode], [0, 2, 'enforce']);
      assert.ok(await AdminAuditLog.count() - log <= 1, 'only the sign-in');
      await CreditAction.update({ credits: 3 }, { where: { actionKey: 'hook_generate' } });
      assert.equal((await get('/checks')).priceDifferences, 1, 'a price changed behind the panel’s back is noticed');
      assert.doesNotMatch(JSON.stringify(c), /password|secret_|rzp_/i);
    } finally { delete process.env.TOPUP_VALID_DAYS; delete process.env.AI_RATE_CARD_PATH; }
  });
});

test('one journey: price, sell, use, raise, refund, suspend, free access; the books balance at the end', async () => {
  await post('/providers/rates', { provider: 'gemini', model: 'm1', currency: 'USD', prices: { inputPerMTok: 1 }, effectiveFrom: '2026-01-01', source: 'price page' });
  await post('/providers/fx', { rate: 100, effectiveFrom: '2026-01-01', source: 'bank' });
  const ws = await h.makeWorkspace({ name: 'Journey Shop', plan_id: (await Plan.findOne({ where: { slug: 'trial' } })).id });
  const call = (m, p, body) => api.call(m, `/organizations/${ws.org}${p}`, { token: ws.owner.token, body });
  const earnedBefore = (await get('/dashboard')).money.current;

  // the administrator changes the plan's price; the customer buys at the new one
  const plans = (await get('/pricing/plans')).plans; const starter = plans.find((p) => p.slug === 'starter');
  await post(`/pricing/plans/${starter.id}/publish`, { values: { ...starter.current, pricePaise: 120000 }, effectiveAt: null, expectedVersionId: starter.versionId });
  ok(await call('PUT', '/billing/profile', { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: 'owner@example.com', gstin: '27BBBBB1111B1Z5' }));
  const c = ok(await call('POST', '/billing/checkout', { kind: 'plan', item: 'starter', months: 3, acknowledgeForfeit: true }), 201);
  assert.equal(c.amounts.subtotalPaise, 360000);
  const paymentId = `pay_${h.unique()}`;
  ok(await call('POST', '/billing/confirm', { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) }));

  // they use it, and it costs us something
  const cost = (await credits.prices(ws.org)).find((p) => p.action === 'carousel_generate').credits;
  const use = async () => { const price = await credits.priceFor(ws.org, 'carousel_generate'); const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: 'carousel_generate', amount: price }); await credits.commit(hold.id); return price; };
  assert.equal(await use(), cost);
  await AiUsageEvent.create({ organizationId: ws.org, source: 'request', route: 'POST /c', requestId: 'j1', actionKey: 'carousel_generate', kind: 'text', provider: 'gemini', model: 'm1', status: 'ok', inputTokens: 500000, outputTokens: 0, createdAt: new Date() });
  const calls = { from: '2026-01-01', scope: 'unknown' };
  await post('/providers/recalculate', { ...calls, priceSet: ok(await req(boss, 'POST', '/providers/recalculate/preview', calls)).priceSet });
  const d = (await get('/dashboard')).money.current;
  assert.deepEqual([d.cost - earnedBefore.cost, Math.round(d.earned - earnedBefore.earned), Math.round(d.received - earnedBefore.received)], [50, 1200, 3600], '₹50 of AI, a third of ₹3,600 earned this month');

  // the price of the action goes up: not for them
  const action = (await get('/credits/catalog')).actions.find((a) => a.id === 'carousel_generate');
  await post('/credits/actions/carousel_generate/publish', { values: { charged: true, credits: cost + 20 }, effectiveAt: null, expectedVersionId: action.versionId });
  assert.equal(await use(), cost);
  await post(`/credits/businesses/${ws.org}/adjust`, { direction: 'add', amount: 25, expiresInDays: 30, requestKey: `key-${h.unique()}` });

  // suspended, restored, refunded, then given free access
  await post(`/customers/businesses/${ws.org}/suspend`, { withBusinesses: false });
  assert.deepEqual(answer(await call('GET', '/billing')), [403, 'BUSINESS_SUSPENDED']);
  await post(`/customers/businesses/${ws.org}/restore`, { withBusinesses: false });
  assert.deepEqual(answer(await req(boss, 'POST', `/customers/businesses/${ws.org}/free-access`, { planId: starter.id, until: null, reason: 'test', password: PASSWORD })), [409, 'PAID_TERM']);
  await billing.refund(c.paymentId);
  assert.equal(await credits.priceFor(ws.org, 'carousel_generate'), cost + 20, 'no paid term, no protection');
  await post(`/customers/businesses/${ws.org}/free-access`, { planId: starter.id, until: null });
  assert.equal((await credits.planOf(ws.org)).slug, 'starter');

  // everything is found again, and adds up
  const list = (await get('/transactions/payments?search=Journey')).items;
  assert.deepEqual([list[0].status, list[0].refundedPaise, !!list[0].invoice, list[0].creditNotes.length], ['refunded', 424800, true, 1]);
  const actions = (await get(`/audit-log?organizationId=${ws.org}`)).entries.map((e) => e.action);
  assert.deepEqual(actions, ['customers.free_access_given', 'customers.business_restored', 'customers.business_suspended', 'credits.added']);
  assert.deepEqual((await auditor.audit({ organizationId: ws.org })).findings, []);
  assert.deepEqual(await sync.differences(), []);
});
