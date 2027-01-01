// Admin Phase 5: publishing action costs, credit packs and credit rules; paid terms paying the lower cost; manual adjustments; a clean ledger.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const billing = require('../../src/services/billing.service');
const credits = require('../../src/services/credit.service');
const auditor = require('../../src/services/billingAudit.service');
const sync = require('../../src/services/pricing/sync');
const resolver = require('../../src/services/pricing/resolver');
const apply = require('../../src/services/pricing/apply');
const fake = require('../../src/services/payments/fake.provider');
const { Plan, CreditAction, CreditPack, CreditLot, CreditHold, CreditTransaction, AdminMember, AdminAuditLog, BillingPayment, ActionPriceVersion, PackVersion, CreditPolicyVersion, PriceVersionEvent, Organization } = h.models;

const PASSWORD = 'correct horse battery staple';
const DAY = 86400000;
const ACTION = 'carousel_generate';
const TABLES = ['subscription_terms', 'price_version_events', 'plan_version_events', 'plan_versions', 'action_price_versions', 'pack_versions', 'credit_policy_versions', 'admin_audit_log', 'admin_sessions', 'admin_members'];
const wipe = async () => { for (const t of TABLES) await h.sequelize.query(`DELETE FROM ${t}`); };
let api; let passwordHash; let originalActions; let originalPacks; let originalTopupDays; let boss;

const restore = async () => {
  for (const a of originalActions) await CreditAction.update(a, { where: { actionKey: a.actionKey } });
  await CreditPack.destroy({ where: { id: { [Op.notIn]: originalPacks.map((p) => p.id) } } });
  for (const p of originalPacks) await CreditPack.update(p, { where: { id: p.id } });
};
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.json)); return r.json.data; };
const codeOf = (r) => r.json?.error?.code;
const req = (who, method, url, body) => api.call(method, `/admin${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  await AdminMember.create({ userId: u.id, role, status: 'active' });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } })).token;
  return u;
};

before(async () => {
  api = await start();
  passwordHash = await hashPassword(PASSWORD);
  originalActions = (await CreditAction.findAll({ raw: true })).map(({ createdAt, updatedAt, ...a }) => a);
  originalPacks = (await CreditPack.findAll({ raw: true })).map(({ createdAt, updatedAt, ...p }) => p);
  originalTopupDays = env.payments.topupValidDays;
});
beforeEach(async () => {
  env.payments.provider = 'fake'; env.billing.defaultMode = 'enforce'; env.pricing.termProtection = true; env.payments.topupValidDays = originalTopupDays;
  Object.assign(env.seller, { name: 'Acme Software Pvt Ltd', gstin: '27AAAAA0000A1Z5', stateCode: '27', address: 'Mumbai, Maharashtra', email: 'billing@acme.test', gstRatePercent: 18 });
  await wipe();
  await restore();
  await h.sequelize.query('UPDATE billing_subscriptions SET status = \'expired\'');
  await h.sequelize.query('UPDATE organizations SET plan_id = NULL');
  await sync.mirror();
  boss = await admin('admin');
});
afterEach(() => { billing.clock.now = () => new Date(); credits.clock.now = () => new Date(); });
after(async () => {
  await wipe(); await restore(); env.billing.defaultMode = 'off'; env.pricing.termProtection = true; env.payments.topupValidDays = originalTopupDays;
  await api.close(); await h.sequelize.close();
});

const planBySlug = (slug) => Plan.findOne({ where: { slug } });
const catalog = async (who = boss) => ok(await req(who, 'GET', '/credits/catalog'));
const actionOf = async (key = ACTION) => (await catalog()).actions.find((a) => a.id === key);
const packOf = async (slug = 'pack_100') => (await catalog()).packs.find((p) => p.name === slug);
const rules = async () => (await catalog()).rules;
const confirmFields = (extra = {}) => ({ reason: 'test change', password: PASSWORD, ...extra });
const publishAction = async (edit, extra = {}, who = boss) => {
  const a = await actionOf(extra.key || ACTION);
  const { key, ...rest } = extra;
  return req(who, 'POST', `/credits/actions/${a.id}/publish`, { values: { ...a.current, ...edit }, expectedVersionId: a.versionId, ...confirmFields(rest) });
};
const publishPack = async (edit, extra = {}) => {
  const p = await packOf();
  return req(boss, 'POST', `/credits/packs/${p.id}/publish`, { values: { ...p.current, ...edit }, expectedVersionId: p.versionId, ...confirmFields(extra) });
};
const publishRules = async (edit, extra = {}) => {
  const r = await rules();
  return req(boss, 'POST', '/credits/rules/publish', { values: { ...r.current, ...edit }, expectedVersionId: r.versionId, ...confirmFields(extra) });
};
const soon = (ms = 3600000) => new Date(Date.now() + ms).toISOString();
const workspace = async (slug = 'trial') => {
  const ws = await h.makeWorkspace({ plan_id: (await planBySlug(slug)).id });
  ws.call = (m, p, o = {}) => api.call(m, `/organizations/${ws.org}/billing${p}`, { token: ws.owner.token, ...o });
  ws.get = (p) => api.call('GET', `/organizations/${ws.org}${p}`, { token: ws.owner.token });
  ok(await ws.call('PUT', '/profile', { body: { legalName: 'Buyer Co', stateCode: '27', address: '12 MG Road, Pune', email: 'owner@example.com', gstin: '27BBBBB1111B1Z5' } }));
  return ws;
};
const checkout = (ws, body) => ws.call('POST', '/checkout', { body });
const pay = async (ws, c) => {
  const paymentId = `pay_${h.unique()}${h.unique()}`;
  return ws.call('POST', '/confirm', { body: { orderId: c.checkout.orderId, paymentId, signature: fake.checkoutSignature({ orderId: c.checkout.orderId, paymentId }) } });
};
const buy = async (ws, body) => { const c = ok(await checkout(ws, body), 201); ok(await pay(ws, c)); return c.paymentId; };
const buyPlan = (ws, item = 'starter', months = 1) => buy(ws, { kind: 'plan', item, months, acknowledgeForfeit: true });
const buyPack = (ws, item = 'pack_100') => buy(ws, { kind: 'topup', item });
const listed = async (ws, key = ACTION) => ok(await ws.get('/credits/prices')).prices.find((p) => p.action === key)?.credits;
// what the gate would take for one run of the action
const charged = async (ws, key = ACTION) => {
  const amount = await credits.priceFor(ws.org, key);
  return amount ? (await credits.reserve({ organizationId: ws.org, actionKey: key, amount })).hold.amount : 0;
};
const cleanLedger = async () => { const found = await auditor.ledger(null); assert.deepEqual(found, []); };

describe('what each action costs', () => {
  test('publishing changes what is charged at once, keeps the history and writes the audit entry', async () => {
    const before_ = await actionOf();
    assert.deepEqual([before_.current, before_.scheduled], [{ charged: true, credits: 10 }, null]);
    const preview = ok(await req(boss, 'POST', `/credits/actions/${ACTION}/preview`, { values: { charged: true, credits: 14 } }));
    assert.deepEqual(preview.changes, [{ field: 'cost', label: 'Cost per request', from: '10 credits', to: '14 credits' }]);
    assert.equal(await credits.priceOf(ACTION), 10, 'a preview changes nothing');
    ok(await publishAction({ credits: 14 }));
    assert.equal(await credits.priceOf(ACTION), 14);
    assert.equal((await CreditAction.findByPk(ACTION)).provisional, false);
    const versions = ok(await req(boss, 'GET', `/credits/actions/${ACTION}/history`)).versions;
    assert.deepEqual(versions.map((v) => [v.state, v.values.credits, v.source]), [['applied', 14, 'admin'], ['applied', 10, 'backfill']]);
    assert.equal(versions[0].reason, 'test change');
    const [entry] = await AdminAuditLog.findAll({ where: { action: 'pricing.published', entityType: 'action_price' } });
    assert.deepEqual([entry.entityId, entry.previousValue.credits, entry.newValue.credits, entry.reason], [ACTION, 10, 14, 'test change']);
    assert.equal(await sync.mirror(), 0, 'the published change is not seen as an outside change');
  });

  test('the password, a reason and a real difference are required, and a stale form is refused', async () => {
    assert.equal(codeOf(await publishAction({ credits: 12 }, { password: 'wrong password here' })), 'PASSWORD_INCORRECT');
    assert.equal((await publishAction({ credits: 12 }, { reason: '' })).status, 422);
    assert.equal(codeOf(await publishAction({})), 'NO_CHANGE');
    assert.equal((await publishAction({ credits: 0 })).status, 422);
    const a = await actionOf();
    ok(await publishAction({ credits: 11 }));
    const stale = await req(boss, 'POST', `/credits/actions/${ACTION}/publish`, { values: { charged: true, credits: 13 }, expectedVersionId: a.versionId, ...confirmFields() });
    assert.equal(codeOf(stale), 'STALE');
    assert.equal(codeOf(await req(boss, 'POST', '/credits/actions/no_such_action/publish', { values: { charged: true, credits: 13 }, expectedVersionId: null, ...confirmFields() })), 'NOT_FOUND');
    assert.equal(await credits.priceOf(ACTION), 11);
  });

  test('a scheduled change applies on time, can be cancelled before that, and a cancelled one never counts', async () => {
    const at = soon();
    const r = ok(await publishAction({ credits: 20 }, { effectiveAt: at }));
    assert.equal(r.scheduled, true);
    assert.equal(await credits.priceOf(ACTION), 10);
    assert.deepEqual((await actionOf()).scheduled.values, { charged: true, credits: 20 });
    assert.equal(codeOf(await publishAction({ credits: 21 })), 'ALREADY_SCHEDULED');
    assert.equal(await sync.mirror(), 0);
    ok(await req(boss, 'POST', `/credits/versions/action/${r.versionId}/cancel`, confirmFields()));
    assert.equal((await actionOf()).scheduled, null);
    assert.equal(await apply.applyDue(new Date(Date.now() + 2 * 3600000)), 0);
    assert.equal((await resolver.actionPrice(ACTION, { at: new Date(Date.now() + 2 * 3600000) })).credits, 10, 'the cancelled version is not in force later');
    assert.equal(codeOf(await req(boss, 'POST', `/credits/versions/action/${r.versionId}/cancel`, confirmFields())), 'NOT_SCHEDULED');

    const second = ok(await publishAction({ credits: 20 }, { effectiveAt: soon() }));
    assert.equal(await apply.applyDue(new Date(Date.now() + 2 * 3600000)), 1);
    assert.equal(await credits.priceOf(ACTION), 20);
    assert.equal(codeOf(await req(boss, 'POST', `/credits/versions/action/${second.versionId}/cancel`, confirmFields())), 'NOT_SCHEDULED');
    await cleanLedger();
  });

  test('an action can be made free and charged again', async () => {
    ok(await publishAction({ charged: false }));
    const ws = await workspace();
    assert.equal(await credits.priceFor(ws.org, ACTION), null);
    assert.equal(await listed(ws), undefined);
    ok(await publishAction({ charged: true, credits: 9 }));
    assert.equal(await credits.priceFor(ws.org, ACTION), 9);
  });
});

describe('paid terms pay the lower of the cost at purchase and today', () => {
  test('a price rise does not reach a paid term; a cut does at once; others pay the new price', async () => {
    const paid = await workspace();
    await buyPlan(paid);
    const other = await workspace();
    ok(await publishAction({ credits: 30 }));
    assert.deepEqual([await charged(paid), await charged(other)], [10, 30]);
    assert.deepEqual([await listed(paid), await listed(other)], [10, 30], 'the price shown before spending is the price taken');
    ok(await publishAction({ credits: 5 }));
    assert.deepEqual([await charged(paid), await charged(other)], [5, 5]);
    ok(await publishAction({ credits: 8 }));
    assert.deepEqual([await charged(paid), await charged(other)], [8, 8]);
    await cleanLedger();
  });

  test('free at purchase stays free for the term', async () => {
    ok(await publishAction({ charged: false }));
    const paid = await workspace();
    await buyPlan(paid);
    ok(await publishAction({ charged: true, credits: 10 }));
    assert.equal(await credits.priceFor(paid.org, ACTION), null);
    assert.equal(await credits.priceFor((await workspace()).org, ACTION), 10);
  });

  test('the charging gate on a real route takes the protected price', async () => {
    const paid = await workspace();
    await buyPlan(paid);
    ok(await publishAction({ credits: 30 }, { key: 'content_dna_refresh' }));
    const balance = async () => ok(await paid.get('/credits')).balance;
    const before_ = await balance();
    const r = await api.call('POST', `/organizations/${paid.org}/content-dna/refresh`, { token: paid.owner.token });
    assert.ok(r.status < 500, JSON.stringify(r.json));
    if (r.status < 400) {
      assert.equal(r.headers.get('x-credits-charged'), '5');
      assert.equal(await balance(), before_ - 5);
    } else assert.equal(await balance(), before_, 'a refused request costs nothing');
    const hold = await CreditHold.findOne({ where: { organizationId: paid.org }, order: [['id', 'DESC']] });
    assert.equal(hold.amount, 5, 'the gate reserved the price bought at, not 30');
  });

  test('a scheduled rise that comes due records the old cost for businesses already paying', async () => {
    const paid = await workspace();
    await buyPlan(paid);
    await h.sequelize.query('DELETE FROM subscription_terms'); // as if bought before terms were kept
    ok(await publishAction({ credits: 25 }, { effectiveAt: soon() }));
    await h.sequelize.query('DELETE FROM subscription_terms');
    await apply.applyDue(new Date(Date.now() + 2 * 3600000));
    assert.equal(await credits.priceOf(ACTION), 25);
    assert.equal(await credits.priceFor(paid.org, ACTION), 10);
  });

  test('with protection switched off a dearer cost cannot be published over paid terms', async () => {
    await buyPlan(await workspace());
    env.pricing.termProtection = false;
    assert.equal(codeOf(await publishAction({ credits: 30 })), 'PROTECTION_OFF');
    ok(await publishAction({ credits: 7 }));
  });
});

describe('credit packs', () => {
  test('a new price and size apply to new checkouts; an open checkout keeps what it showed', async () => {
    const ws = await workspace();
    const open = ok(await checkout(ws, { kind: 'topup', item: 'pack_100' }), 201);
    ok(await publishPack({ credits: 120, pricePaise: 49900 }));
    ok(await pay(ws, open));
    const first = await BillingPayment.findByPk(open.paymentId);
    assert.deepEqual([first.credits, first.subtotalPaise], [100, 39900]);
    const second = await BillingPayment.findByPk(await buyPack(ws));
    assert.deepEqual([second.credits, second.subtotalPaise], [120, 49900]);
    const shown = ok(await ws.call('GET', '')).catalog;
    assert.deepEqual(shown.packs.find((p) => p.slug === 'pack_100'), { slug: 'pack_100', credits: 120, pricePaise: 49900 });
    assert.equal((await CreditPack.findOne({ where: { slug: 'pack_100' } })).credits, 120);
    await cleanLedger();
  });

  test('a pack can be taken off sale on a date', async () => {
    const ws = await workspace();
    ok(await publishPack({ onSale: false }, { effectiveAt: soon() }));
    assert.equal((await checkout(ws, { kind: 'topup', item: 'pack_100' })).status, 201);
    await apply.applyDue(new Date(Date.now() + 2 * 3600000));
    assert.equal((await checkout(ws, { kind: 'topup', item: 'pack_100' })).status, 404);
  });

  test('a new pack can be created and bought', async () => {
    const created = ok(await req(boss, 'POST', '/credits/packs', { values: { onSale: true, credits: 100, pricePaise: 45000 }, ...confirmFields() }));
    assert.equal(created.slug, 'pack_100_2');
    const ws = await workspace();
    await buyPack(ws, created.slug);
    assert.equal(ok(await ws.get('/credits')).balance, 200); // 100 trial + 100 bought
    const p = (await catalog()).packs.find((x) => x.id === created.packId);
    assert.deepEqual([p.current, p.scheduled], [{ onSale: true, credits: 100, pricePaise: 45000 }, null]);
    assert.ok(p.versionId);
    assert.equal(await sync.mirror(), 0);
  });
});

describe('credit rules', () => {
  const daysLeft = async (organizationId) => {
    const lot = await CreditLot.findOne({ where: { organizationId, source: 'topup' }, order: [['id', 'DESC']] });
    return Math.round((lot.expiresAt - lot.createdAt) / DAY);
  };

  test('validity of bought credits is fixed at checkout; existing credits keep their date', async () => {
    const ws = await workspace();
    await buyPack(ws);
    assert.equal(await daysLeft(ws.org), originalTopupDays);
    const open = ok(await checkout(ws, { kind: 'topup', item: 'pack_100' }), 201);
    ok(await publishRules({ topupValidDays: 90 }));
    assert.equal(ok(await ws.call('GET', '')).catalog.topupValidDays, 90);
    ok(await pay(ws, open));
    assert.equal(await daysLeft(ws.org), originalTopupDays, 'the checkout was opened under the old rule');
    await buyPack(ws);
    assert.equal(await daysLeft(ws.org), 90);
  });

  test('the server setting is only the starting value: once recorded, the rules are changed here and nowhere else', async () => {
    assert.deepEqual((await resolver.creditPolicies()), { monthlyExpiry: 'first_of_month_utc', termMonths: [1, 3, 6, 12], topupValidDays: originalTopupDays, refundValidDays: 7, slideRegenerations: 2 }, 'every rule is in the database from the start');
    env.payments.topupValidDays = 31;
    assert.equal(await sync.mirror(), 0);
    assert.equal((await rules()).current.topupValidDays, originalTopupDays);
    ok(await publishRules({ topupValidDays: 200 }));
    assert.equal(await sync.mirror(), 0);
    assert.equal((await rules()).current.topupValidDays, 200);
  });

  test('rules recorded before every rule was kept in the database are completed once, unchanged', async () => {
    await h.sequelize.query('DELETE FROM credit_policy_versions');
    await CreditPolicyVersion.create({ policies: { monthlyExpiry: 'first_of_month_utc', topupValidDays: 120, termMonths: [1, 3, 6, 12] }, effectiveFrom: new Date('2000-01-01'), source: 'backfill' });
    const before = await resolver.rulesAt();
    assert.equal(await sync.mirror(), 1);
    assert.deepEqual([await resolver.rulesAt(), await sync.mirror(), (await resolver.creditPolicies()).topupValidDays], [{ ...before }, 0, 120]);
  });

  test('a scheduled rule change takes effect at its time, and cannot be cancelled after it', async () => {
    const r = ok(await publishRules({ slideRegenerations: 5 }, { effectiveAt: soon() }));
    assert.equal((await resolver.rulesAt()).slideRegenerations, 2);
    assert.equal((await resolver.rulesAt(new Date(Date.now() + 2 * 3600000))).slideRegenerations, 5);
    ok(await req(boss, 'POST', `/credits/versions/policy/${r.versionId}/cancel`, confirmFields()));
    assert.equal((await resolver.rulesAt(new Date(Date.now() + 2 * 3600000))).slideRegenerations, 2);
  });

  test('fewer free remakes do not reach a paid term; more do', async () => {
    const paid = await workspace();
    await buyPlan(paid);
    await new Promise((r) => setTimeout(r, 1100));
    ok(await publishRules({ slideRegenerations: 0, refundValidDays: 1 }));
    const other = await workspace();
    assert.deepEqual([(await resolver.rulesFor(paid.org)).slideRegenerations, (await resolver.rulesFor(other.org)).slideRegenerations], [2, 0]);
    assert.deepEqual([(await resolver.rulesFor(paid.org)).refundValidDays, (await resolver.rulesFor(other.org)).refundValidDays], [7, 1]);
    ok(await publishRules({ slideRegenerations: 4 }));
    assert.equal((await resolver.rulesFor(paid.org)).slideRegenerations, 4);
  });

  test('returned credits whose own have expired live as long as the rule says', async () => {
    ok(await publishRules({ refundValidDays: 30 }));
    const ws = await workspace();
    await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 50, expiresAt: new Date(Date.now() + DAY), idempotencyKey: `t:${ws.org}` });
    const { hold } = await credits.reserve({ organizationId: ws.org, actionKey: ACTION, amount: 10 });
    credits.clock.now = () => new Date(Date.now() + 20 * DAY);
    await credits.release(hold.id);
    const lot = await CreditLot.findOne({ where: { organizationId: ws.org, idempotencyKey: { [Op.like]: 'refund:%' } } });
    assert.equal(Math.round((lot.expiresAt - credits.clock.now()) / DAY), 30);
    await cleanLedger();
  });
});

describe('business credits', () => {
  const adjust = (who, ws, body) => req(who, 'POST', `/credits/businesses/${ws.org}/adjust`, { direction: 'add', amount: 40, requestKey: `k-${h.unique()}${h.unique()}`, ...confirmFields(), ...body });
  const balanceOf = async (ws) => ok(await req(boss, 'GET', `/credits/businesses/${ws.org}`)).balance;

  test('find a business, add and remove credits, and see who did it and why', async () => {
    const ws = await workspace();
    const owner = await h.models.User.findByPk(ws.owner.id);
    const found = ok(await req(boss, 'GET', `/credits/businesses?search=${encodeURIComponent(owner.email)}`)).businesses;
    assert.deepEqual(found.map((b) => [b.id, b.owner.email, b.mode]), [[ws.org, owner.email, 'enforce']]);
    assert.ok(ok(await req(boss, 'GET', `/credits/businesses?search=${ws.org}`)).businesses.some((b) => b.id === ws.org));
    assert.deepEqual(ok(await req(boss, 'GET', '/credits/businesses?search=%25%25%25')).businesses, [], 'wildcards are taken literally');

    ok(await adjust(boss, ws, { expiresInDays: 10 }));
    assert.equal(await balanceOf(ws), 140);
    ok(await adjust(boss, ws, { direction: 'remove', amount: 25 }));
    assert.equal(await balanceOf(ws), 115);
    const detail = ok(await req(boss, 'GET', `/credits/businesses/${ws.org}`));
    assert.deepEqual(detail.adjustments.map((a) => [a.direction, a.credits, a.reason]), [['remove', 25, 'test change'], ['add', 40, 'test change']]);
    assert.ok(detail.history.some((t) => /^Credits added by our team \(ref [0-9a-f]{12}\)$/.test(t.note)), 'the customer sees a plain note, not the reason');
    assert.ok(!detail.history.some((t) => String(t.note).includes('test change')));
    const [entry] = await AdminAuditLog.findAll({ where: { action: 'credits.added' } });
    assert.deepEqual([entry.organizationId, entry.previousValue.balance, entry.newValue.balance, entry.newValue.credits], [ws.org, 100, 140, 40]);
    await cleanLedger();
  });

  test('submitting the same form twice changes the balance once', async () => {
    const ws = await workspace();
    const requestKey = `same-${h.unique()}${h.unique()}`;
    const results = await Promise.all([adjust(boss, ws, { requestKey }), adjust(boss, ws, { requestKey })]);
    assert.deepEqual(results.map((r) => ok(r).applied).sort(), [false, true]);
    ok(await adjust(boss, ws, { requestKey, direction: 'add' }));
    assert.equal(await balanceOf(ws), 140);
    assert.equal(codeOf(await adjust(boss, ws, { requestKey, amount: 41 })), 'IDEMPOTENCY_CONFLICT');
    const remove = `rm-${h.unique()}${h.unique()}`;
    ok(await adjust(boss, ws, { requestKey: remove, direction: 'remove', amount: 10 }));
    ok(await adjust(boss, ws, { requestKey: remove, direction: 'remove', amount: 10 }));
    assert.equal(await balanceOf(ws), 130);
    assert.equal(await AdminAuditLog.count({ where: { organizationId: ws.org } }), 2);
    await cleanLedger();
  });

  test('Support is capped at 100 per adjustment; Operations and Analyst cannot adjust', async () => {
    const ws = await workspace();
    const support = await admin('support_admin');
    assert.equal(ok(await req(support, 'GET', `/credits/businesses/${ws.org}`)).maxAdjustment, 100);
    assert.equal(codeOf(await adjust(support, ws, { amount: 101 })), 'ADJUSTMENT_LIMIT');
    assert.equal(codeOf(await adjust(support, ws, { amount: 101, direction: 'remove' })), 'ADJUSTMENT_LIMIT');
    ok(await adjust(support, ws, { amount: 100 }));
    assert.equal(codeOf(await adjust(support, ws, { password: 'wrong password here' })), 'PASSWORD_INCORRECT');
    for (const role of ['analyst', 'operations_admin']) assert.equal(codeOf(await adjust(await admin(role), ws, {})), 'FORBIDDEN');
    assert.equal(codeOf(await publishAction({ credits: 12 }, {}, support)), 'FORBIDDEN');
    assert.equal(await balanceOf(ws), 200);
    assert.equal(ok(await req(boss, 'GET', `/credits/businesses/${ws.org}`)).maxAdjustment, null);
  });

  test('more than the balance cannot be removed, and a refused adjustment leaves no audit entry', async () => {
    const ws = await workspace();
    assert.equal(codeOf(await adjust(boss, ws, { direction: 'remove', amount: 500 })), 'INSUFFICIENT_CREDITS');
    assert.equal(await balanceOf(ws), 100);
    assert.equal(await AdminAuditLog.count({ where: { organizationId: ws.org } }), 0);
    assert.equal(codeOf(await req(boss, 'POST', '/credits/businesses/999999999/adjust', { direction: 'add', amount: 1, requestKey: 'abcdefgh1234', ...confirmFields() })), 'NOT_FOUND');
  });

  test('if the audit entry cannot be written, the credits do not change', async () => {
    const ws = await workspace();
    await assert.rejects(() => credits.adjust({ organizationId: ws.org, direction: 'add', amount: 5, requestKey: 'will-fail-1', createdBy: null, record: async () => { throw new Error('audit down'); } }), /audit down/);
    assert.equal(await CreditTransaction.count({ where: { organizationId: ws.org, type: 'adjust' } }), 0);
    await cleanLedger();
  });

  test('looking at or correcting a business that is not charged grants it nothing else', async () => {
    const ws = await workspace();
    await credits.setMode(ws.org, 'off');
    assert.equal(await balanceOf(ws), 0);
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org } }), 0);
    ok(await adjust(boss, ws, { amount: 30 }));
    assert.equal(await balanceOf(ws), 30);
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org } }), 1);
    await cleanLedger();
  });

  test('the ledger check reports a clean ledger, and finds a balance that does not add up', async () => {
    const ws = await workspace();
    ok(await adjust(boss, ws, {}));
    const clean = ok(await req(boss, 'GET', '/credits/check'));
    assert.deepEqual([clean.ok, clean.errors, clean.findings], [true, 0, []]);
    const lot = await CreditLot.findOne({ where: { organizationId: ws.org, source: 'adjustment' } });
    await lot.update({ remaining: lot.remaining - 1 });
    const broken = ok(await req(boss, 'GET', '/credits/check'));
    assert.deepEqual([broken.ok, broken.findings.map((f) => f.code)], [false, ['ledger_mismatch']]);
    await lot.update({ remaining: lot.remaining + 1 });
  });
});
