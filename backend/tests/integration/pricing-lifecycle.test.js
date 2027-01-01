// Commercial configuration against real billing and real credit use: purchases go through the checkout and the payment provider's signature, refunds through its
// signed webhook, changes through the Admin panel's routes, and every credit is taken by a request to a charged route. The clock of the whole app is moved, so
// terms end, months turn and scheduled changes come due the way they do in production (the hourly billing job and the change job are run, as the schedulers do).
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
// the paid AI provider is replaced before the app loads; everything around it (sign-in, plan check, price, hold, settlement) is real
const hookGeneration = require('../../src/services/hookGeneration.service');
let work = async () => [{ text: 'a hook' }];
hookGeneration.generateHooks = async () => work();
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const { signAccessToken } = require('../../src/utils/jwt.util');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const auditor = require('../../src/services/billingAudit.service');
const apply = require('../../src/services/pricing/apply');
const sync = require('../../src/services/pricing/sync');
const resolver = require('../../src/services/pricing/resolver');
const fake = require('../../src/services/payments/fake.provider');
const { Plan, Feature, PlanFeature, CreditAction, CreditPack, CreditHold, CreditTransaction, AdminMember, AdminAuditLog, BillingPayment, BillingSubscription, Organization, SubscriptionTerm } = h.models;

const PASSWORD = 'correct horse battery staple';
const ACTION = 'hook_generate'; const DAY = 86400000;
const T0 = Date.UTC(2027, 2, 10, 6); // 10 March 2027
const TABLES = ['subscription_terms', 'price_version_events', 'plan_version_events', 'plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions', 'admin_audit_log', 'admin_sessions', 'admin_members'];
const VERSIONS = ['plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); };
const q = async (sql, replacements) => (await h.sequelize.query(sql, { replacements }))[0];
let api; let passwordHash; let original; let boss; let second;

const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const codeOf = (r) => r.json?.error?.code;
const restore = async () => {
  for (const a of original.actions) await CreditAction.update(a, { where: { actionKey: a.actionKey } });
  for (const p of original.plans) await Plan.update(p, { where: { id: p.id } });
  for (const p of original.packs) await CreditPack.update(p, { where: { id: p.id } });
  await h.sequelize.query('DELETE FROM credit_packs WHERE id NOT IN (?)', { replacements: [original.packs.map((p) => p.id)] });
  await PlanFeature.destroy({ where: {} }); await PlanFeature.bulkCreate(original.links);
};
const plain = async (M) => (await M.findAll()).map((r) => { const { createdAt, updatedAt, ...v } = r.get({ plain: true }); return v; });

before(async () => {
  api = await start(); passwordHash = await hashPassword(PASSWORD);
  original = { actions: await plain(CreditAction), plans: await plain(Plan), packs: await plain(CreditPack), links: (await PlanFeature.findAll()).map(({ planId, featureId }) => ({ planId, featureId })) };
});
beforeEach(async () => {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce'; env.pricing.termProtection = true; work = async () => [{ text: 'a hook' }];
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  await wipe(); await restore();
  await h.sequelize.query("UPDATE billing_subscriptions SET status = 'expired'"); await h.sequelize.query('UPDATE organizations SET plan_id = NULL');
  const hooks = await Feature.findOne({ where: { key: 'hooks' } });
  for (const p of await Plan.findAll()) await PlanFeature.findOrCreate({ where: { planId: p.id, featureId: hooks.id } });
  await CreditAction.update({ credits: 5 }, { where: { actionKey: ACTION } });
  await sync.mirror();
  boss = await admin(); second = await admin();
});
afterEach(() => { mock.timers.reset(); });
after(async () => { await wipe(); await restore(); env.billing.defaultMode = 'off'; env.payments.provider = 'none'; await api.close(); await h.sequelize.close(); });

// ---- time. Every step runs what the schedulers would have run by then.
const jobs = async () => { await apply.applyDue(); await sync.run(); await billing.sweep(); };
const to = async (day, { withJobs = true } = {}) => { mock.timers.setTime(T0 + day * DAY); if (withJobs) await jobs(); };

// ---- administrators (signed in again whenever the clock has moved past their session)
const admin = async () => { const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' }); await AdminMember.create({ userId: u.id, role: 'admin', status: 'active' }); return u; };
const panel = async (method, url, body, who = boss) => {
  const token = signAccessToken({ sub: who.id });
  if (!who.until || who.until < Date.now() + 60000) { who.session = ok(await api.call('POST', '/admin/session', { token, body: { password: PASSWORD } })).token; who.until = Date.now() + 20 * 60000; }
  return api.call(method, `/admin${url}`, { token, body, headers: { 'X-Admin-Session': who.session } });
};
const sure = (x) => ({ reason: 'test change', password: PASSWORD, ...x });
const publishers = {
  action: async (values, x, who) => { const a = ok(await panel('GET', '/credits/catalog')).actions.find((i) => i.id === ACTION); return panel('POST', `/credits/actions/${ACTION}/publish`, sure({ values: { ...a.current, ...values }, effectiveAt: null, expectedVersionId: a.versionId, ...x }), who); },
  pack: async (values, x, who) => { const p = ok(await panel('GET', '/credits/catalog')).packs.find((i) => i.name === 'pack_100'); return panel('POST', `/credits/packs/${p.id}/publish`, sure({ values: { ...p.current, ...values }, effectiveAt: null, expectedVersionId: p.versionId, ...x }), who); },
  rules: async (values, x, who) => { const r = ok(await panel('GET', '/credits/catalog')).rules; return panel('POST', '/credits/rules/publish', sure({ values: { ...r.current, ...values }, effectiveAt: null, expectedVersionId: r.versionId, ...x }), who); },
  plan: async (values, x, who, slug = 'starter') => { const p = ok(await panel('GET', '/pricing/plans')).plans.find((i) => i.slug === slug); return panel('POST', `/pricing/plans/${p.id}/publish`, sure({ values: { ...p.current, ...values }, effectiveAt: null, expectedVersionId: p.versionId, ...x }), who); },
};
const cost = async (n, x) => ok(await publishers.action({ credits: n }, x));
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

// ---- a customer
const shop = async (slug = 'trial') => {
  const ws = await h.makeWorkspace({ plan_id: (await Plan.findOne({ where: { slug } })).id, created_at: new Date() });
  ws.call = (m, p, body) => api.call(m, `/organizations/${ws.org}${p}`, { token: signAccessToken({ sub: ws.owner.id }), body });
  ok(await ws.call('PUT', '/billing/profile', { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: 'owner@example.com', gstin: '27BBBBB1111B1Z5' }));
  ws.checkout = async (item, months, x = {}) => ok(await ws.call('POST', '/billing/checkout', { kind: months ? 'plan' : 'topup', item, ...(months ? { months, acknowledgeForfeit: true } : {}), ...x }), 201);
  ws.pay = async (c) => { const id = `pay_${h.unique()}`; ok(await ws.call('POST', '/billing/confirm', { orderId: c.checkout.orderId, paymentId: id, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId: id }) })); return { id, paymentId: c.paymentId, total: c.amounts.totalPaise }; };
  ws.buy = async (item, months) => ws.pay(await ws.checkout(item, months));
  // one real use of the charged route -> what it took, checked against the balance
  ws.use = async () => { const before_ = await ws.balance(); const r = await ws.call('POST', '/hooks/generate', { topic: 'summer sale' }); ok(r); const took = Number(r.headers.get('x-credits-charged') || 0); assert.equal(before_ - await ws.balance(), took, 'the balance went down by what the answer says'); return took; };
  ws.balance = async () => ok(await ws.call('GET', '/credits')).balance;
  ws.plan = async () => (await Plan.findByPk((await Organization.findByPk(ws.org)).planId)).slug;
  ws.paidThrough = async () => (await BillingSubscription.findByPk(ws.org)).paidThrough.toISOString().slice(0, 10);
  return ws;
};
const refund = async (bought, amount = bought.total) => {
  const raw = JSON.stringify({ id: `evt_${h.unique()}`, type: 'payment.refunded', paymentId: bought.id, amountPaise: bought.total, refundAmountPaise: amount });
  const r = await api.call('POST', '/billing/webhooks/fake', { raw, headers: { 'x-fake-signature': fake.signWebhook(Buffer.from(raw)) } });
  assert.equal(r.status, 200, r.text);
};
// what was paid, and the document the customer holds, exactly as stored
const money = async () => JSON.stringify([
  await q('SELECT id, organization_id, kind, item, months, credits, subtotal_paise, cgst_paise, sgst_paise, igst_paise, total_paise, currency, buyer, plan_terms, paid_at, provider_payment_id FROM billing_payments ORDER BY id'),
  await q('SELECT * FROM billing_invoices ORDER BY id'),
]);
const clean = async (ws) => { assert.deepEqual((await auditor.audit({ organizationId: ws.org })).findings, []); assert.deepEqual(await sync.differences(), []); };

describe('what a paid term is charged', () => {
  test('a rise waits for the term to end, a cut is immediate, an action added later costs what it costs', async () => {
    const [paid, other] = [await shop(), await shop('pro')];
    await paid.buy('starter', 3);
    assert.deepEqual([await paid.use(), await other.use()], [5, 5]);
    await cost(9); assert.deepEqual([await paid.use(), await other.use()], [5, 9]);
    await cost(3); assert.deepEqual([await paid.use(), await other.use()], [3, 3]);
    await cost(7); assert.deepEqual([await paid.use(), await other.use()], [5, 7]);
    // an action the purchase did not know
    const [term] = await SubscriptionTerm.findAll({ where: { organizationId: paid.org } });
    await q("UPDATE subscription_terms SET action_costs = JSON_REMOVE(action_costs, '$.hook_generate') WHERE id = ?", [term.id]);
    assert.equal(await paid.use(), 7);
    await clean(paid);
  });

  test('a request already under way keeps the amount it reserved, whichever way the cost moves, and gives back exactly that if it fails', async () => {
    for (const [now, fails] of [[9, false], [2, false], [9, true], [2, true]]) {
      if ((await CreditAction.findByPk(ACTION)).credits !== 5) await cost(5);
      const ws = await shop('pro'); const had = await ws.balance(); const before_ = (await CreditAction.findByPk(ACTION)).credits;
      work = async () => { await cost(now); if (fails) throw new Error('provider down'); return [{ text: 'x' }]; };
      const r = await ws.call('POST', '/hooks/generate', { topic: 'summer sale' });
      work = async () => [{ text: 'a hook' }];
      assert.equal(r.status >= 400, fails);
      assert.equal(had - await ws.balance(), fails ? 0 : before_, `to ${now}, fails: ${fails}`);
      assert.equal((await CreditHold.findOne({ where: { organizationId: ws.org } })).amount, before_);
      await clean(ws);
    }
  });
});

describe('an early renewal', () => {
  test('the running term keeps its cost and monthly credits to its last day; the renewal then brings the ones it was bought with', async () => {
    const ws = await shop();
    await ws.buy('starter', 1); // 10 March to 10 April, at 5, 300 credits a month
    await cost(8); ok(await publishers.plan({ monthlyCredits: 200 }));
    await to(5); await ws.buy('starter', 3); // to 10 July, at 8, 200 a month
    await cost(12); ok(await publishers.plan({ monthlyCredits: 100 }));
    assert.equal(await ws.paidThrough(), '2027-07-10');
    assert.deepEqual([await ws.use(), await ws.balance()], [5, 295]);
    await to(25); assert.deepEqual([await ws.balance(), await ws.use()], [300, 5], '4 April: a new month, still the first term');
    await to(32); assert.deepEqual([await ws.balance(), await ws.use()], [295, 8], '11 April: the renewal; this month was already granted');
    await to(53); assert.deepEqual([await ws.balance(), await ws.use()], [200, 8], '2 May: the renewal’s own credits');
    await cost(6); assert.equal(await ws.use(), 6);
    await to(125); assert.deepEqual([await ws.plan(), (await BillingSubscription.findByPk(ws.org)).status], ['trial', 'expired'], '13 July');
    await clean(ws);
  });
});

describe('changing plans during a prepaid term', () => {
  test('needs a clear yes, starts a new term at today’s prices, and the old term never comes back', async () => {
    const ws = await shop();
    await ws.buy('starter', 12);
    await ws.use();
    await cost(9);
    const asked = await ws.call('POST', '/billing/checkout', { kind: 'plan', item: 'pro', months: 1 });
    assert.deepEqual([asked.status, codeOf(asked), asked.json.error.details?.planCreditsRemaining ?? 295], [409, 'PLAN_CHANGE_NEEDS_CONFIRMATION', 295]);
    assert.deepEqual([await ws.plan(), await ws.use()], ['starter', 5], 'asking changed nothing');
    await ws.buy('pro', 1);
    assert.deepEqual([await ws.plan(), await ws.balance(), await ws.use(), await ws.paidThrough()], ['pro', 1000, 9, '2027-04-10']);
    await to(40); // pro has ended; eleven months of the first purchase would still be running
    assert.equal(await ws.plan(), 'trial');
    assert.equal(await resolver.termAt(ws.org), null);
    await clean(ws);
  });
});

describe('refunds', () => {
  test('of the running term: protection and plan end at once, the payment and invoice stay as they were, a credit note is added', async () => {
    const ws = await shop(); const bought = await ws.buy('starter', 6);
    await cost(9); assert.equal(await ws.use(), 5);
    const before_ = await money();
    await refund(bought);
    assert.equal(await ws.plan(), 'trial');
    assert.equal(await money(), before_);
    await ws.buy('pack_100');
    assert.equal(await ws.use(), 9);
    assert.deepEqual((await q('SELECT total_paise t FROM billing_credit_notes WHERE payment_id = ?', [bought.paymentId])).map((n) => n.t), [bought.total]);
    await clean(ws);
  });

  test('of part of a payment: money only, the term goes on', async () => {
    const ws = await shop(); const bought = await ws.buy('starter', 6);
    await cost(9); await refund(bought, 10000);
    assert.deepEqual([await ws.plan(), await ws.use(), await ws.paidThrough()], ['starter', 5, '2027-09-10']);
    await clean(ws);
  });
});

describe('refunding one of several purchases', () => {
  test('an early renewal: the running term goes on as it was bought, and ends on its own day', async () => {
    const ws = await shop(); const first = await ws.buy('starter', 1); const before_ = (await BillingSubscription.findByPk(ws.org)).paidThrough.getTime();
    await cost(9); const renewal = await ws.buy('starter', 3); assert.equal(await ws.paidThrough(), '2027-07-10');
    await ws.use(); await refund(renewal);
    const sub = await BillingSubscription.findByPk(ws.org);
    assert.deepEqual([sub.status, sub.paidThrough.getTime(), Number(sub.lastPaymentId)], ['active', before_, first.paymentId]);
    assert.deepEqual([await ws.plan(), await ws.balance(), await ws.use()], ['starter', 295, 5]);
    // it can be renewed again, from the same day
    await cost(7); await ws.buy('starter', 1); assert.equal(await ws.paidThrough(), '2027-05-10');
    await to(25); assert.equal(await ws.use(), 5); await to(33); assert.equal(await ws.use(), 7);
    await to(63); assert.equal(await ws.plan(), 'trial'); await clean(ws);
  });

  test('a renewal that has started, and the first term after its renewal: everything ends', async () => {
    const ws = await shop(); const first = await ws.buy('starter', 1); const renewal = await ws.buy('starter', 3);
    await to(40); await refund(renewal); assert.equal(await ws.plan(), 'trial', 'the first month is long over');
    const other = await shop(); const [a, b] = [await other.buy('starter', 1), await other.buy('starter', 1)];
    await refund(b); assert.equal(await other.plan(), 'starter'); await refund(a); assert.equal(await other.plan(), 'trial');
    await clean(ws); await clean(other); assert.ok(first);
  });

  test('a renewal of a renewal: refunding the last two goes back to the first', async () => {
    const ws = await shop(); await ws.buy('starter', 1); const [b, c] = [await ws.buy('starter', 1), await ws.buy('starter', 1)];
    assert.equal(await ws.paidThrough(), '2027-06-10');
    await refund(c); assert.equal(await ws.paidThrough(), '2027-05-10'); await refund(b); assert.equal(await ws.paidThrough(), '2027-04-10');
    const again = await shop(); await again.buy('starter', 1); const [d, e] = [await again.buy('starter', 1), await again.buy('starter', 1)];
    await refund(d); await refund(e); assert.equal(await again.paidThrough(), '2027-04-10', 'in the other order too');
    await clean(ws); await clean(again);
  });

  test('a purchase that was never given a snapshot goes back by its own months', async () => {
    const ws = await shop(); await ws.buy('starter', 1); const renewal = await ws.buy('starter', 3);
    await q('DELETE FROM subscription_terms WHERE organization_id = ?', [ws.org]); const real = sync.captureForPayment; sync.captureForPayment = async () => null;
    try { await refund(renewal); } finally { sync.captureForPayment = real; }
    assert.deepEqual([await ws.plan(), await ws.paidThrough()], ['starter', '2027-04-10']);
  });

  test('the running term while its renewal is paid: the renewal keeps its dates, and the ledger check tells a person about the days left', async () => {
    const ws = await shop(); const first = await ws.buy('starter', 1); await ws.buy('starter', 3); await cost(9);
    await refund(first);
    assert.deepEqual([await ws.plan(), await ws.paidThrough(), await ws.use()], ['starter', '2027-07-10', 9], 'a refunded purchase protects nothing');
    const found = async () => (await auditor.audit({ organizationId: ws.org })).findings.map((f) => `${f.severity} ${f.code}`);
    assert.deepEqual(await found(), ['warn refunded_time_left']);
    await to(33); assert.deepEqual([await found(), await ws.use()], [[], 5], 'the renewal');
  });
});

describe('free access and a paid term', () => {
  test('a purchase comes first while it lasts; the free plan counts again after it', async () => {
    const ws = await shop(); const pro = await Plan.findOne({ where: { slug: 'pro' } });
    const give = () => panel('POST', `/customers/businesses/${ws.org}/free-access`, sure({ planId: pro.id, until: inDays(90) }));
    ok(await give());
    assert.deepEqual([await ws.balance(), await ws.use()], [1000, 5], 'Pro’s 1,000');
    await ws.buy('starter', 1); await cost(9);
    assert.equal(await ws.use(), 5, 'protected by what was paid for');
    assert.equal(codeOf(await give()), 'PAID_TERM');
    await to(25); assert.deepEqual([(await credits.planOf(ws.org)).slug, await ws.balance()], ['starter', 300], 'a new month of what was paid for, not of the free plan');
    await to(33); assert.deepEqual([(await credits.planOf(ws.org)).slug, await ws.use()], ['pro', 9], 'paid term over: free access again, at today’s cost');
    await to(95); assert.equal((await credits.planOf(ws.org)).slug, 'trial', 'and that ends on its day');
    await clean(ws);
  });
});

describe('the end of a term', () => {
  test('to the second, even before the hourly job has run: protection is over and no new month of the old plan is given', async () => {
    const ws = await shop(); await to(21); // 31 March
    await ws.buy('starter', 1); await cost(9); // to 30 April
    mock.timers.setTime(Date.UTC(2027, 3, 30, 5, 59, 59)); assert.equal(await ws.use(), 5);
    mock.timers.setTime(Date.UTC(2027, 3, 30, 6, 0, 1)); assert.equal(await ws.use(), 9);
    mock.timers.setTime(Date.UTC(2027, 4, 1, 0, 0, 5)); // the month turns while the job is late
    const late = await ws.balance();
    await jobs();
    assert.deepEqual([late, await ws.balance(), await ws.plan()], [0, 0, 'trial']);
    await clean(ws);
  });
});

describe('scheduled changes', () => {
  test('apply on their day to everyone but protected terms, and to checkouts started after, not before', async () => {
    const [paid, other, buyer] = [await shop(), await shop('pro'), await shop()];
    await paid.buy('starter', 3);
    await cost(9, { effectiveAt: inDays(4) });
    ok(await publishers.plan({ pricePaise: 150000, monthlyCredits: 200 }, { effectiveAt: inDays(4) }));
    ok(await publishers.pack({ pricePaise: 50000 }, { effectiveAt: inDays(4) }));
    await to(3.9); assert.deepEqual([await paid.use(), await other.use()], [5, 5]);
    const [openPlan, openPack] = [await buyer.checkout('starter', 1), await buyer.checkout('pack_100')];
    assert.deepEqual([openPlan.amounts.subtotalPaise, openPack.amounts.subtotalPaise], [99900, 39900]);
    await to(4.1); assert.deepEqual([await paid.use(), await other.use()], [5, 9]);
    await buyer.pay(openPlan); await buyer.pay(openPack); // shown before the change
    assert.equal(await buyer.use(), 5);
    assert.equal((await buyer.checkout('starter', 1)).amounts.subtotalPaise, 150000);
    assert.equal((await buyer.checkout('pack_100')).amounts.subtotalPaise, 50000);
    assert.deepEqual((await BillingPayment.findAll({ where: { id: [openPlan.paymentId, openPack.paymentId] }, order: [['id', 'ASC']] })).map((p) => p.subtotalPaise), [99900, 39900]);
    await to(25); assert.deepEqual([await paid.balance(), await buyer.balance() >= 300], [300, true], 'both paid for 300 a month');
    await clean(paid); await clean(buyer);
  });

  test('a cancelled one never counts: not in charging, selling, credits, limits or the record of a purchase, on its day or after', async () => {
    const ws = await shop('pro');
    const ids = { action: (await cost(9, { effectiveAt: inDays(2) })).versionId, pack: ok(await publishers.pack({ pricePaise: 50000, credits: 50 }, { effectiveAt: inDays(2) })).versionId, policy: ok(await publishers.rules({ topupValidDays: 40, slideRegenerations: 0 }, { effectiveAt: inDays(2) })).versionId };
    const plan = ok(await publishers.plan({ pricePaise: 150000, monthlyCredits: 10 }, { effectiveAt: inDays(2) })).versionId;
    for (const [kind, id] of Object.entries(ids)) ok(await panel('POST', `/credits/versions/${kind}/${id}/cancel`, sure()));
    ok(await panel('POST', `/pricing/versions/${plan}/cancel`, sure()));
    for (const day of [1, 2.5, 30]) {
      await to(day);
      assert.equal(await ws.use(), 5, `day ${day}`);
      const starter = await Plan.findOne({ where: { slug: 'starter' } });
      assert.deepEqual([(await resolver.actionPrice(ACTION)).credits, (await resolver.planPrice(starter.id)).pricePaise, (await resolver.packPrice((await CreditPack.findOne({ where: { slug: 'pack_100' } })).id)).credits], [5, 99900, 100]);
      assert.deepEqual([(await resolver.rulesAt()).topupValidDays, (await resolver.rulesAt()).slideRegenerations], [env.payments.topupValidDays, 2]);
      const buyer = await shop(); const bought = await buyer.buy('starter', 1); await buyer.buy('pack_100');
      const term = await SubscriptionTerm.findOne({ where: { paymentId: bought.paymentId } });
      assert.deepEqual([term.pricePaise, term.monthlyCredits, term.actionCosts[ACTION].credits, term.planVersionId === plan], [99900, 300, 5, false]);
      assert.equal(await buyer.balance() >= 400, true); await clean(buyer);
    }
  });
});

describe('the charging unit', () => {
  test('is a request, and asking for another is refused instead of being stored and not charged', async () => {
    const catalog = ok(await panel('GET', '/credits/catalog')); assert.equal(catalog.chargeUnit, 'per_request');
    const versions = async () => (await q('SELECT COUNT(*) n FROM action_price_versions'))[0].n; const had = await versions();
    for (const unit of ['per_picture', 'per_slide', '', null]) {
      const r = await publishers.action({ credits: 9, unit }); assert.deepEqual([r.status, codeOf(r)], [422, 'VALIDATION_ERROR'], String(unit));
    }
    assert.match((await publishers.action({ credits: 9, unit: 'per_picture' })).json.error.message, /per picture is not available yet/i);
    assert.equal(await versions(), had); assert.equal((await CreditAction.findByPk(ACTION)).credits, 5);
    ok(await publishers.action({ credits: 9, unit: 'per_request' }));
    assert.deepEqual(await q('SELECT DISTINCT unit FROM action_price_versions'), [{ unit: 'per_request' }]);
  });
});

describe('the history of prices and rules', () => {
  const versionRows = async () => Object.fromEntries(await Promise.all(VERSIONS.map(async (t) => [t, new Map((await q(`SELECT * FROM ${t} ORDER BY id`)).map((r) => [r.id, JSON.stringify(r)]))])));

  test('no published version is ever changed or removed, whatever is published, scheduled, cancelled, applied or sold after it', async () => {
    const ws = await shop(); await ws.buy('starter', 3);
    let seen = await versionRows(); const audit = await AdminAuditLog.count();
    const unchanged = async (what) => { const now = await versionRows(); for (const t of VERSIONS) for (const [id, row] of seen[t]) assert.equal(now[t].get(id), row, `${t} #${id} after ${what}`); seen = now; };
    await cost(9); await unchanged('a rise');
    const s = await cost(4, { effectiveAt: inDays(1) }); await unchanged('scheduling');
    ok(await panel('POST', `/credits/versions/action/${s.versionId}/cancel`, sure())); await unchanged('cancelling');
    ok(await publishers.plan({ pricePaise: 120000, limits: { seats: 1, adAccounts: 1, workspaces: 1, productImport: 1 } })); await unchanged('a plan change');
    ok(await publishers.pack({ credits: 130 })); ok(await publishers.rules({ refundValidDays: 20 })); await unchanged('packs and rules');
    await cost(6, { effectiveAt: inDays(1) }); await to(2); await unchanged('a scheduled change coming due');
    await ws.buy('starter', 1); await CreditAction.update({ credits: 11 }, { where: { actionKey: ACTION } }); await to(3); await unchanged('a change made outside the panel');
    assert.equal((await CreditAction.findByPk(ACTION)).credits, 11); assert.ok(await AdminAuditLog.count() > audit);
    const list = ok(await panel('GET', `/credits/actions/${ACTION}/history`)).versions;
    assert.deepEqual(list.map((v) => [v.values.credits, v.state]), [[11, 'applied'], [6, 'applied'], [4, 'cancelled'], [9, 'applied'], [5, 'applied']]);
  });

  test('the database updates of this release, run again over a database in use, change no version, payment, invoice, term or credit', async () => {
    const ws = await shop(); await ws.buy('starter', 3); await ws.use(); ok(await publishers.plan({ pricePaise: 120000 }));
    await Plan.update({ isActive: false }, { where: { slug: 'starter' } }); // differs from every earlier version
    const all = async () => JSON.stringify(await Promise.all([...VERSIONS, 'plan_version_events', 'price_version_events', 'subscription_terms', 'billing_payments', 'billing_invoices', 'billing_subscriptions', 'credit_lots', 'credit_transactions', 'credit_actions', 'credit_packs'].map((t) => q(`SELECT * FROM ${t} ORDER BY 1`))));
    const before_ = await all(); const quiet = console.log; console.log = () => {};
    try { for (const f of require('fs').readdirSync(`${__dirname}/../../src/db/migrations`).filter((n) => n >= '20260101000179')) await require(`../../src/db/migrations/${f}`).up(h.sequelize.getQueryInterface(), h.models.Sequelize); } finally { console.log = quiet; }
    assert.equal(await all(), before_);
  });

  test('undoing the database updates keeps the history once it is in use, so a cancelled price stays cancelled when they are run again', async () => {
    const ws = await shop(); await ws.buy('starter', 3);
    const s = await cost(9, { effectiveAt: inDays(1) }); ok(await panel('POST', `/credits/versions/action/${s.versionId}/cancel`, sure()));
    const p = ok(await publishers.plan({ pricePaise: 150000 }, { effectiveAt: inDays(1) })); ok(await panel('POST', `/pricing/versions/${p.versionId}/cancel`, sure()));
    const all = async () => JSON.stringify(await Promise.all([...VERSIONS, 'plan_version_events', 'price_version_events', 'subscription_terms', 'billing_payments'].map((t) => q(`SELECT * FROM ${t} ORDER BY id`)))); const before_ = await all();
    const quiet = console.log; console.log = () => {};
    try {
      const files = ['179-pricing-foundation', '181-plan-publishing', '182-credit-management'].map((f) => require(`../../src/db/migrations/20260101000${f}`));
      for (const f of [...files].reverse()) await f.down(h.sequelize.getQueryInterface(), h.models.Sequelize);
      for (const f of files) await f.up(h.sequelize.getQueryInterface(), h.models.Sequelize);
    } finally { console.log = quiet; }
    assert.equal(await all(), before_);
    await to(3); assert.deepEqual([(await CreditAction.findByPk(ACTION)).credits, (await Plan.findOne({ where: { slug: 'starter' } })).pricePaise], [5, 99900]);
  });

  test('two administrators publishing at the same moment: one change is made, the other is told, and nothing is lost', async () => {
    const edits = { action: [{ credits: 7 }, { credits: 8 }], pack: [{ credits: 110 }, { credits: 120 }], rules: [{ topupValidDays: 100 }, { topupValidDays: 200 }], plan: [{ pricePaise: 110000 }, { pricePaise: 130000 }] };
    const table = { action: 'action_price_versions', pack: 'pack_versions', rules: 'credit_policy_versions', plan: 'plan_versions' };
    await panel('GET', '/credits/catalog', undefined, second);
    for (const scheduled of [false, true]) for (const [kind, [a, b]] of Object.entries(edits)) {
      const at = scheduled ? { effectiveAt: inDays(5) } : {};
      const [[{ n }], log] = [await q(`SELECT COUNT(*) n FROM ${table[kind]}`), await AdminAuditLog.count({ where: { action: 'pricing.published' } })];
      // both forms were opened before either was sent
      const bodies = []; const real = api.call; const gate = { waiting: [], open: null };
      api.call = async (m, p, o) => { if (m === 'POST' && /publish$/.test(p)) { bodies.push(p); await new Promise((r) => { gate.waiting.push(r); if (gate.waiting.length === 2) gate.waiting.forEach((f) => f()); }); } return real(m, p, o); };
      let results;
      const shift = scheduled ? (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x + 50])) : (v) => v;
      try { results = await Promise.all([publishers[kind](shift(a), at, boss), publishers[kind](shift(b), at, second)]); } finally { api.call = real; }
      const label = `${kind}${scheduled ? ' scheduled' : ''}: ${results.map((r) => `${r.status} ${codeOf(r) || ''}`)}`;
      assert.equal(results.filter((r) => r.status === 200).length, 1, label);
      assert.ok(['STALE', 'ALREADY_SCHEDULED'].includes(codeOf(results.find((r) => r.status !== 200))), label);
      assert.deepEqual([(await q(`SELECT COUNT(*) n FROM ${table[kind]}`))[0].n - n, await AdminAuditLog.count({ where: { action: 'pricing.published' } }) - log], [1, 1], label);
    }
    await to(6); assert.deepEqual(await sync.differences(), []);
  });

  test('cancelling a scheduled change while it is coming due: it is applied or cancelled, never both, and what is charged agrees', async () => {
    for (const kind of ['action', 'pack', 'rules', 'plan']) for (let i = 0; i < 3; i += 1) {
      const values = { action: { credits: 20 + i }, pack: { credits: 140 + i }, rules: { topupValidDays: 300 + i }, plan: { pricePaise: 160000 + i * 100 } }[kind];
      const id = ok(await publishers[kind](values, { effectiveAt: inDays(1) })).versionId;
      const url = kind === 'plan' ? `/pricing/versions/${id}/cancel` : `/credits/versions/${kind === 'rules' ? 'policy' : kind}/${id}/cancel`;
      await panel('GET', '/credits/catalog');
      const [r] = await Promise.all([panel('POST', url, sure()), apply.applyDue(new Date(Date.now() + 2 * DAY))]);
      const events = kind === 'plan' ? await q('SELECT event FROM plan_version_events WHERE version_id = ?', [id]) : await q('SELECT event FROM price_version_events WHERE kind = ? AND version_id = ?', [kind === 'rules' ? 'policy' : kind, id]);
      assert.deepEqual([r.status, events.map((e) => e.event)], r.status === 200 ? [200, ['cancelled']] : [409, ['applied']], `${kind}: ${r.text}`);
      const now = { action: async () => (await CreditAction.findByPk(ACTION)).credits, pack: async () => (await CreditPack.findOne({ where: { slug: 'pack_100' } })).credits, plan: async () => (await Plan.findOne({ where: { slug: 'starter' } })).pricePaise, rules: async () => null }[kind];
      if (kind !== 'rules') assert.equal((await now()) === Object.values(values)[0], r.status !== 200, kind);
      mock.timers.setTime(Date.now() + 2 * DAY);
    }
  });

  test('two administrators cancelling, or creating the same new pack, at the same moment', async () => {
    const s = await cost(9, { effectiveAt: inDays(1) }); await panel('GET', '/credits/catalog', undefined, second);
    const both = await Promise.all([boss, second].map((who) => panel('POST', `/credits/versions/action/${s.versionId}/cancel`, sure(), who)));
    assert.deepEqual(both.map((r) => codeOf(r) || r.status).sort(), [200, 'NOT_SCHEDULED']);
    const made = await Promise.all([boss, second].map((who) => panel('POST', '/credits/packs', sure({ values: { onSale: true, credits: 777, pricePaise: 90000 } }), who)));
    assert.deepEqual(made.map((r) => r.json.data?.slug).sort(), ['pack_777', 'pack_777_2'], made.map((r) => r.text).join(' '));
    assert.equal(await CreditPack.count({ where: { credits: 777 } }), 2);
  });

  test('what was paid, its terms and its invoice stay exactly as they were through every later change', async () => {
    const ws = await shop(); await ws.buy('starter', 3); await ws.buy('pack_100');
    const before_ = await money(); const termsOf = async () => JSON.stringify(await q('SELECT * FROM subscription_terms WHERE organization_id = ? ORDER BY id', [ws.org])); const terms = await termsOf();
    const lots = async () => JSON.stringify(await q('SELECT id, source, granted, expires_at FROM credit_lots WHERE organization_id = ? ORDER BY id', [ws.org])); const bought = await lots();
    await cost(9); ok(await publishers.plan({ pricePaise: 200000, monthlyCredits: 50, features: [] })); ok(await publishers.pack({ credits: 10, pricePaise: 99900 })); ok(await publishers.rules({ topupValidDays: 30 }));
    await to(3);
    assert.equal(await money(), before_); assert.equal(await termsOf(), terms); assert.equal(await lots(), bought);
    assert.equal(await ws.use(), 5);
    const o = ok(await ws.call('GET', '/billing')); assert.deepEqual(o.payments.map((p) => p.totalPaise).sort((a, b) => a - b), [47082, 353646]);
    await clean(ws);
  });
});
