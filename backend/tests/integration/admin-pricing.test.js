// Admin Phase 4: publishing plan changes, and paid terms keeping what they were bought with. Purchases go through the real checkout.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const entitlements = require('../../src/services/entitlements.service');
const planService = require('../../src/services/plan.service');
const priceSync = require('../../src/services/priceSync.service');
const sync = require('../../src/services/pricing/sync');
const resolver = require('../../src/services/pricing/resolver');
const apply = require('../../src/services/pricing/apply');
const fake = require('../../src/services/payments/fake.provider');
const { Plan, Feature, PlanFeature, AdminMember, AdminAuditLog, BillingSubscription, BillingPayment, BillingInvoice, SubscriptionTerm, PlanVersion, PlanVersionEvent, Organization } = h.models;

const PASSWORD = 'correct horse battery staple';
const DAY = 86400000;
const TABLES = ['plan_version_events', 'plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions', 'subscription_terms', 'admin_audit_log', 'admin_sessions', 'admin_members'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); };
let api; let passwordHash; let originalPlans; let originalLinks; let boss;

const restorePlans = async () => {
  for (const p of originalPlans) await Plan.update(p, { where: { id: p.id } });
  await PlanFeature.destroy({ where: {} });
  await PlanFeature.bulkCreate(originalLinks);
};
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.json)); return r.json.data; };
const codeOf = (r) => r.json?.error?.code;
const req = (who, method, url, body) => api.call(method, `/admin${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
// (a fresh administrator per test: failed attempts are counted per person, and several tests make them on purpose)
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  await AdminMember.create({ userId: u.id, role, status: 'active' });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } })).token;
  return u;
};

before(async () => {
  api = await start();
  passwordHash = await hashPassword(PASSWORD);
  originalPlans = (await Plan.findAll({ raw: true })).map(({ createdAt, updatedAt, ...p }) => p);
  originalLinks = (await PlanFeature.findAll({ raw: true })).map(({ planId, featureId }) => ({ planId, featureId }));
});
beforeEach(async () => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce'; env.pricing.termProtection = true;
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  await wipe();
  await restorePlans();
  await h.sequelize.query('UPDATE billing_subscriptions SET status = \'expired\''); // paid businesses of earlier tests do not count in the next one
  await h.sequelize.query('UPDATE organizations SET plan_id = NULL');
  await sync.mirror();
  boss = await admin('admin');
});
afterEach(() => { billing.clock.now = () => new Date(); credits.clock.now = () => new Date(); });
after(async () => {
  await wipe(); await restorePlans(); env.billing.defaultMode = 'off'; env.pricing.termProtection = true;
  await api.close(); await h.sequelize.close();
});

const planBySlug = (slug) => Plan.findOne({ where: { slug } });
const shown = async (slug) => ok(await req(boss, 'GET', '/pricing/plans')).plans.find((p) => p.slug === slug);
// The values the screen would send: what the plan is now, with `edit` applied.
const edited = async (slug, edit) => { const p = await shown(slug); const values = JSON.parse(JSON.stringify(p.current)); edit(values); return { plan: p, values }; };
const publish = async (slug, edit, extra = {}) => {
  const { plan, values } = await edited(slug, edit);
  return req(boss, 'POST', `/pricing/plans/${plan.id}/publish`, { values, expectedVersionId: plan.versionId, reason: 'test change', password: PASSWORD, ...extra });
};
const workspace = async (slug = 'trial') => {
  const ws = await h.makeWorkspace({ plan_id: (await planBySlug(slug)).id });
  ws.call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  ok(await ws.call('PUT', '/profile', { body: { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: 'owner@example.com', gstin: '27BBBBB1111B1Z5' } }));
  return ws;
};
const checkout = (ws, item, months = 1) => ws.call('POST', '/checkout', { body: { kind: 'plan', item, months, acknowledgeForfeit: true } });
const pay = async (ws, c) => {
  const paymentId = `pay_${h.unique()}${h.unique()}`;
  const r = await ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
  assert.deepEqual(r.json.data, { status: 'paid' }, JSON.stringify(r.json));
};
const buy = async (ws, item = 'starter', months = 1) => { const c = ok(await checkout(ws, item, months), 201); await pay(ws, c); return c; };
const terms = (ws) => SubscriptionTerm.findAll({ where: { organizationId: ws.org }, order: [['id', 'ASC']] });
const nextMonth = () => { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 12)); };
const balanceAt = async (ws, at) => { credits.clock.now = () => at; const b = await credits.balance(ws.org); credits.clock.now = () => new Date(); return b; };
// One feature, put on the plan if it is not there (a freshly migrated Starter plan has none).
const featureOn = async (slug) => {
  const plan = await planBySlug(slug);
  const feature = await Feature.findOne({ order: [['id', 'ASC']] });
  await PlanFeature.findOrCreate({ where: { planId: plan.id, featureId: feature.id } });
  await sync.mirror();
  return feature.key;
};
const smaller = (key) => (v) => { v.monthlyCredits = 120; v.limits.seats = 1; v.features = v.features.filter((f) => f !== key); };

describe('who may see and publish', () => {
  test('analyst reads; only Super Admin, Admin and Finance publish', async () => {
    const analyst = await admin('analyst');
    const data = ok(await req(analyst, 'GET', '/pricing/plans'));
    assert.deepEqual(data.plans.map((p) => p.slug), ['trial', 'starter', 'growth', 'pro', 'agency']);
    ok(await req(analyst, 'GET', `/pricing/plans/${data.plans[1].id}/history`));
    for (const [url, body] of [[`/pricing/plans/${data.plans[1].id}/publish`, {}], [`/pricing/plans/${data.plans[1].id}/preview`, {}], ['/pricing/versions/1/cancel', {}]]) {
      for (const who of [analyst, await admin('support_admin'), await admin('operations_admin')]) assert.equal(codeOf(await req(who, 'POST', url, body)), 'FORBIDDEN', url);
    }
  });

  test('the old plan editing routes are gone', async () => {
    const flagged = await h.makeUser({ is_platform_admin: 1 });
    const id = (await planBySlug('starter')).id;
    for (const [method, url] of [['POST', '/plans'], ['PATCH', `/plans/${id}`], ['DELETE', `/plans/${id}`], ['POST', `/plans/${id}/features`], ['DELETE', `/plans/${id}/features/x`]]) {
      assert.equal((await api.call(method, url, { token: flagged.token, body: { name: 'x' } })).status, 404, `${method} ${url}`);
    }
  });
});

describe('preview and publish', () => {
  test('preview shows what differs and writes nothing', async () => {
    const versions = await PlanVersion.count();
    const { plan, values } = await edited('starter', (v) => { v.pricePaise = 129900; v.monthlyCredits = 350; });
    const r = ok(await req(boss, 'POST', `/pricing/plans/${plan.id}/preview`, { values }));
    assert.deepEqual(r.changes.map((c) => [c.field, c.from, c.to]), [['pricePaise', '₹999', '₹1,299'], ['monthlyCredits', '300', '350']]);
    assert.ok(r.warnings.length >= 2);
    assert.deepEqual([await PlanVersion.count(), (await planBySlug('starter')).pricePaise], [versions, 99900]);
  });

  test('publishing now changes the live plan, adds a version and records who and why', async () => {
    const key = await featureOn('starter');
    ok(await publish('starter', (v) => { v.pricePaise = 129900; v.limits.seats = 7; v.features = v.features.filter((f) => f !== key); }));
    const plan = await planBySlug('starter');
    assert.deepEqual([plan.pricePaise, Number(plan.priceMonthly), plan.limits.seats], [129900, 1299, 7]);
    const now = await shown('starter');
    assert.equal(now.current.features.includes(key), false);
    assert.equal(ok(await req(boss, 'GET', '/pricing/plans')).plans.length, 5);
    const entry = await AdminAuditLog.findOne({ where: { action: 'pricing.published' } });
    assert.deepEqual([entry.actorUserId, entry.actorRole, entry.reason, entry.previousValue.pricePaise, entry.newValue.pricePaise], [boss.id, 'admin', 'test change', 99900, 129900]);
    assert.equal(await sync.mirror(), 0, 'the live tables and the versions agree');
    const history = ok(await req(boss, 'GET', `/pricing/plans/${plan.id}/history`)).versions;
    assert.deepEqual([history[0].state, history[0].by !== null, history[0].reason], ['applied', true, 'test change']);
    assert.equal(history[history.length - 1].source, 'backfill');
  });

  test('refused: wrong password, a plan changed since it was opened, no change, and bad values', async () => {
    assert.equal(codeOf(await publish('starter', (v) => { v.pricePaise = 100000; }, { password: 'nope' })), 'PASSWORD_INCORRECT');
    assert.equal(codeOf(await publish('starter', (v) => { v.pricePaise = 100000; }, { expectedVersionId: 999999 })), 'STALE');
    assert.equal(codeOf(await publish('starter', () => {})), 'NO_CHANGE');
    for (const [slug, edit, extra] of [
      ['trial', (v) => { v.onSale = false; }], ['trial', (v) => { v.pricePaise = 5000; }],
      ['starter', (v) => { v.features.push('no_such_feature'); }], ['starter', (v) => { v.terms = [{ months: 1, discountPercent: 0 }, { months: 1, discountPercent: 5 }]; }],
      ['starter', (v) => { v.pricePaise = null; }], ['starter', (v) => { v.monthlyCredits = 0; }], ['starter', (v) => { v.terms = []; }], ['starter', (v) => { v.terms = [{ months: 2, discountPercent: 0 }]; }],
      ['starter', (v) => { v.pricePaise = 100000; }, { effectiveAt: new Date(Date.now() - DAY).toISOString() }], ['starter', (v) => { v.pricePaise = 100000; }, { reason: '' }],
    ]) {
      boss = await admin('admin');
      const r = await publish(slug, edit, extra);
      assert.equal(r.status, 422, `${slug} ${edit} ${JSON.stringify(extra)}: ${JSON.stringify(r.json)}`);
    }
    assert.equal(await AdminAuditLog.count({ where: { action: 'pricing.published' } }), 0);
  });

  test('the price file and the command line leave a published plan alone', async () => {
    ok(await publish('starter', (v) => { v.pricePaise = 129900; }));
    const file = require('../../src/config/creditPrices.json');
    const r = await priceSync.compare(file);
    assert.deepEqual(r.managed, ['starter']);
    assert.equal(r.changes.some((c) => c.table === 'plan' && c.key === 'starter'), false);
    await assert.rejects(() => billing.setPlanPrice('starter', 50000), { code: 'MANAGED_IN_ADMIN' });
    assert.equal((await planBySlug('starter')).pricePaise, 129900);
  });
});

describe('a paid term keeps what was bought', () => {
  test('credits, limits and features stay for the whole term; businesses without one get the change at once', async () => {
    const key = await featureOn('starter');
    const paid = await workspace();
    await buy(paid, 'starter', 3);
    const unpaid = await workspace('starter');
    const preview = await edited('starter', smaller(key));
    const impact = ok(await req(boss, 'POST', `/pricing/plans/${preview.plan.id}/preview`, { values: preview.values })).impact;
    assert.deepEqual([impact.paid, impact.others], [1, 1]);
    ok(await publish('starter', smaller(key)));

    assert.equal((await balanceAt(paid, new Date())).plan.monthlyCredits, 300);
    const later = await balanceAt(paid, nextMonth());
    assert.deepEqual([later.balance, later.plan.limits.seats], [300, preview.plan.current.limits.seats]);
    assert.equal(await entitlements.limitOf(paid.org, 'seats'), preview.plan.current.limits.seats);
    assert.equal(await planService.organizationHasFeature(paid.org, key), true);

    assert.deepEqual([(await balanceAt(unpaid, new Date())).balance, await entitlements.limitOf(unpaid.org, 'seats'), await planService.organizationHasFeature(unpaid.org, key)], [120, 1, false]);
  });

  test('a feature added to the plan reaches paid terms straight away', async () => {
    const ws = await workspace();
    await buy(ws);
    const feature = await Feature.findOne({ order: [['id', 'ASC']] });
    assert.equal(await planService.organizationHasFeature(ws.org, feature.key), false, 'not on the plan');
    ok(await publish('starter', (v) => { v.features = [feature.key]; }));
    assert.equal(await planService.organizationHasFeature(ws.org, feature.key), true);
  });

  test('the new version applies on renewal, from the day the current term ends', async () => {
    const ws = await workspace();
    await buy(ws);
    ok(await publish('starter', (v) => { v.monthlyCredits = 120; }));
    await buy(ws);
    const [first, second] = await terms(ws);
    assert.deepEqual([first.monthlyCredits, second.monthlyCredits], [300, 120]);
    assert.equal((await balanceAt(ws, new Date())).plan.monthlyCredits, 300);
    const after = new Date(first.endsAt.getTime() + 2 * DAY);
    assert.equal((await balanceAt(ws, after)).plan.monthlyCredits, 120);
  });

  test('when the term runs out, the business gets the plan as it is', async () => {
    const ws = await workspace();
    await buy(ws);
    ok(await publish('starter', (v) => { v.limits.seats = 1; }));
    assert.notEqual(await entitlements.limitOf(ws.org, 'seats'), 1);
    const later = new Date(Date.now() + 40 * DAY);
    billing.clock.now = () => later; credits.clock.now = () => later;
    await billing.sweep();
    assert.equal((await Organization.findByPk(ws.org)).planId, (await planBySlug('trial')).id);
  });

  test('a checkout opened before a change is delivered as it was shown', async () => {
    const ws = await workspace();
    const c = ok(await checkout(ws, 'starter'), 201);
    ok(await publish('starter', (v) => { v.monthlyCredits = 120; v.pricePaise = 129900; }));
    await pay(ws, c);
    const [term] = await terms(ws);
    assert.deepEqual([term.monthlyCredits, term.pricePaise], [300, 99900]);
    assert.equal((await balanceAt(ws, new Date())).balance, 300);
    const other = await workspace();
    const next = ok(await checkout(other, 'starter'), 201);
    assert.equal(next.amounts.subtotalPaise, 129900);
  });

  test('a business that was already paying before terms were recorded is covered when the change is published', async () => {
    const ws = await workspace('starter');
    await BillingSubscription.create({ organizationId: ws.org, planId: (await planBySlug('starter')).id, status: 'active', paidThrough: new Date(Date.now() + 20 * DAY) });
    ok(await publish('starter', (v) => { v.limits.seats = 1; v.monthlyCredits = 120; }));
    assert.deepEqual((await terms(ws)).map((t) => [t.source, t.monthlyCredits]), [['backfill', 300]]);
    assert.equal((await balanceAt(ws, new Date())).balance, 300);
  });

  test('a running subscription that renews early before its terms were recorded: old terms until the renewal, then the renewal', async () => {
    const ws = await workspace('starter');
    const ends = new Date(Date.now() + 10 * DAY);
    await BillingSubscription.create({ organizationId: ws.org, planId: (await planBySlug('starter')).id, status: 'active', paidThrough: ends });
    await buy(ws); // the renewal is recorded at delivery, the current period is not yet
    ok(await publish('starter', (v) => { v.monthlyCredits = 120; })); // records today's terms for the current period
    const recorded = await terms(ws);
    assert.deepEqual(recorded.map((t) => t.source), ['purchase', 'backfill']);
    assert.equal(recorded[1].endsAt.getTime(), recorded[0].startsAt.getTime());
    assert.equal((await resolver.termAt(ws.org, new Date())).id, recorded[1].id);
    assert.equal((await resolver.termAt(ws.org, new Date(ends.getTime() + DAY))).id, recorded[0].id);
  });

  test('with protection switched off, publishing what paid businesses rely on is refused', async () => {
    const ws = await workspace();
    await buy(ws);
    env.pricing.termProtection = false;
    assert.equal(codeOf(await publish('starter', (v) => { v.monthlyCredits = 120; })), 'PROTECTION_OFF');
    ok(await publish('starter', (v) => { v.pricePaise = 129900; })); // a price never changes a payment already made
    env.pricing.termProtection = true;
  });
});

describe('scheduled changes', () => {
  const inTwoDays = () => new Date(Date.now() + 2 * DAY).toISOString();

  test('wait for their time, can be cancelled, and only one can wait per plan', async () => {
    const r = ok(await publish('pro', (v) => { v.pricePaise = 349900; }, { effectiveAt: inTwoDays() }));
    assert.equal(r.scheduled, true);
    assert.equal((await planBySlug('pro')).pricePaise, 299900);
    assert.equal(await sync.mirror(), 0, 'the waiting change is not mistaken for an edit of the live table');
    let plan = await shown('pro');
    assert.deepEqual([plan.scheduled.values.pricePaise, plan.scheduled.reason, plan.current.pricePaise], [349900, 'test change', 299900]);
    assert.equal(codeOf(await publish('pro', (v) => { v.pricePaise = 399900; })), 'ALREADY_SCHEDULED');

    ok(await req(boss, 'POST', `/pricing/versions/${r.versionId}/cancel`, { reason: 'changed our mind', password: PASSWORD }));
    assert.equal(await apply.applyDue(new Date(Date.now() + 3 * DAY)), 0);
    plan = await shown('pro');
    assert.deepEqual([plan.scheduled, plan.current.pricePaise], [null, 299900]);
    assert.equal(codeOf(await req(boss, 'POST', `/pricing/versions/${r.versionId}/cancel`, { reason: 'again', password: PASSWORD })), 'NOT_SCHEDULED');
    assert.equal(ok(await req(boss, 'GET', `/pricing/plans/${plan.id}/history`)).versions[0].state, 'cancelled');
    ok(await publish('pro', (v) => { v.pricePaise = 399900; }));
  });

  test('apply at their time, once, with terms recorded first', async () => {
    const ws = await workspace();
    await buy(ws, 'pro');
    await SubscriptionTerm.sequelize.query('DELETE FROM subscription_terms'); // as if the snapshot had been missed
    const r = ok(await publish('pro', (v) => { v.monthlyCredits = 500; v.pricePaise = 349900; }, { effectiveAt: inTwoDays() }));
    await SubscriptionTerm.sequelize.query('DELETE FROM subscription_terms');
    const when = new Date(Date.now() + 3 * DAY);
    const both = await Promise.all([apply.applyDue(when), apply.applyDue(when)]);
    assert.equal(both[0] + both[1], 1);
    assert.deepEqual([(await planBySlug('pro')).monthlyCredits, (await planBySlug('pro')).pricePaise], [500, 349900]);
    assert.equal((await terms(ws))[0].monthlyCredits, 1000);
    assert.equal(await PlanVersionEvent.count({ where: { versionId: r.versionId, event: 'applied' } }), 1);
    assert.equal(await AdminAuditLog.count({ where: { action: 'pricing.plan_applied' } }), 1);
    assert.equal(codeOf(await req(boss, 'POST', `/pricing/versions/${r.versionId}/cancel`, { reason: 'too late', password: PASSWORD })), 'NOT_SCHEDULED');
  });
});

describe('billing terms, discounts and retiring a plan', () => {
  test('nothing changes until a plan is given its own terms', async () => {
    const ws = await workspace();
    const c = ok(await ws.call('GET', ''));
    for (const p of c.catalog.plans) assert.deepEqual(p.terms.map((t) => [t.months, t.discountPercent, t.subtotalPaise]), [1, 3, 6, 12].map((m) => [m, 0, p.pricePaise * m]));
  });

  test('only the offered terms can be bought, at the discounted price, and the invoice says so', async () => {
    ok(await publish('starter', (v) => { v.terms = [{ months: 12, discountPercent: 20 }, { months: 1, discountPercent: 0 }]; }));
    const ws = await workspace();
    const plan = (await billing.catalog()).plans.find((p) => p.slug === 'starter');
    assert.deepEqual(plan.terms, [{ months: 1, discountPercent: 0, subtotalPaise: 99900 }, { months: 12, discountPercent: 20, subtotalPaise: 959040 }]);
    assert.equal((await checkout(ws, 'starter', 3)).status, 422);
    const c = await buy(ws, 'starter', 12);
    assert.equal(c.amounts.subtotalPaise, 959040);
    assert.equal((await BillingInvoice.findOne({ where: { paymentId: c.paymentId } })).document.line.description, 'Starter plan - 12 months (20% off)');
    assert.equal((await BillingPayment.findByPk(c.paymentId)).planTerms.discountPercent, 20);
  });

  test('a plan taken off sale cannot be bought; whoever holds it keeps it', async () => {
    const ws = await workspace();
    await buy(ws, 'pro');
    ok(await publish('pro', (v) => { v.onSale = false; }));
    assert.equal((await billing.catalog()).plans.some((p) => p.slug === 'pro'), false);
    assert.equal((await checkout(await workspace(), 'pro')).status, 404);
    assert.equal((await balanceAt(ws, new Date())).plan.slug, 'pro');
  });
});
