// Admin Phase 7: looking up people and businesses, free access, and the payment and credit lists. (Suspension: suspension.test.js.)
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const { start } = require('../helpers/http');
const { hashPassword } = require('../../src/utils/password.util');
const credits = require('../../src/services/credit.service');
const { organizationHasFeature } = require('../../src/services/plan.service');
const { AdminMember, AdminAuditLog, Plan, Feature, PlanFeature, Organization, BillingSubscription, BillingPayment, BillingInvoice, BillingAccount, CreditLot } = h.models;

const PASSWORD = 'correct horse battery staple';
const DAY = 86400000;
let api; let passwordHash; let boss; let ws;
const ok = (r, s = 200) => { assert.equal(r.status, s, JSON.stringify(r.json)); return r.json.data; };
const answer = (r) => [r.status, r.json?.error?.code];
const req = (who, method, url, body) => api.call(method, `/admin${url}`, { token: who.token, body, headers: { 'X-Admin-Session': who.session } });
const get = async (url, who = boss) => ok(await req(who, 'GET', url));
const admin = async (role) => {
  const u = await h.makeUser({ password_hash: passwordHash, name: 'Admin Person' });
  await AdminMember.create({ userId: u.id, role, status: 'active' });
  u.session = ok(await api.call('POST', '/admin/session', { token: u.token, body: { password: PASSWORD } })).token;
  return u;
};
const sure = (extra) => ({ reason: 'test', password: PASSWORD, ...extra });
const plan = (slug) => Plan.findOne({ where: { slug } });
const give = async (slug, until = null, who = boss) => req(who, 'POST', `/customers/businesses/${ws.org}/free-access`, sure({ planId: (await plan(slug)).id, until }));
const wipe = async () => { for (const t of ['admin_audit_log', 'admin_sessions', 'admin_members']) await h.sequelize.query(`DELETE FROM ${t}`); };

before(async () => { api = await start(); passwordHash = await hashPassword(PASSWORD); });
beforeEach(async () => { await wipe(); env.billing.defaultMode = 'enforce'; boss = await admin('admin'); ws = await h.makeWorkspace({ name: `Shop ${h.unique()}`, plan_id: null }); });
afterEach(() => { credits.clock.now = () => new Date(); });
after(async () => {
  // leave nothing that another file counts
  await h.sequelize.query("DELETE FROM plan_features WHERE feature_id IN (SELECT id FROM features WHERE category = 'test')");
  await h.sequelize.query("DELETE FROM features WHERE category = 'test'");
  await h.sequelize.query("DELETE i FROM billing_invoices i JOIN billing_payments p ON p.id = i.payment_id WHERE p.provider = 'listtest'");
  await h.sequelize.query("DELETE FROM billing_payments WHERE provider = 'listtest'");
  await wipe(); env.billing.defaultMode = 'off'; await api.close(); await h.sequelize.close();
});

describe('finding people and businesses', () => {
  test('by name, email or number, with wildcards taken literally, in pages', async () => {
    const tag = h.unique();
    const ids = [];
    for (let i = 0; i < 27; i += 1) ids.push((await h.makeUser({ name: `Find ${tag}` })).id);
    const first = await get(`/customers/users?search=${tag}`);
    assert.equal(first.items.length, 25);
    const second = await get(`/customers/users?search=${tag}&before=${first.nextBefore}`);
    assert.deepEqual([second.items.length, second.nextBefore], [2, null]);
    assert.deepEqual([...first.items, ...second.items].map((u) => u.id), [...ids].reverse());
    assert.equal((await get(`/customers/users?search=${ids[3]}`)).items.some((u) => u.id === ids[3]), true);
    assert.equal((await get(`/customers/users?search=${encodeURIComponent(`${tag.slice(0, 3)}%${tag.slice(5)}`)}`)).items.length, 0);
    assert.equal((await req(boss, 'GET', '/customers/users?status=gone')).status, 422);
  });

  test('a person shows their businesses and sessions, and never a password hash', async () => {
    const u = await get(`/customers/users/${ws.owner.id}`);
    assert.deepEqual(u.businesses.map((b) => [b.id, b.role, b.status]), [[ws.org, 'owner', 'active']]);
    assert.deepEqual([u.status, u.administrator, u.openSessions], ['active', null, 0]);
    assert.ok(!/hash|secret|token/i.test(JSON.stringify(Object.keys(u))));
    assert.equal((await get(`/customers/users/${boss.id}`)).administrator, 'Admin');
    assert.deepEqual(answer(await req(boss, 'GET', '/customers/users/99999999')), [404, 'NOT_FOUND']);
  });

  test('a business is found through any of its people, and shows what a suspension would touch', async () => {
    const editor = await ws.withRole('editor');
    const email = (await h.models.User.findByPk(editor.id)).email;
    assert.deepEqual((await get(`/customers/businesses?search=${encodeURIComponent(email)}`)).items.map((b) => b.id), [ws.org]);
    await h.row('meta_campaigns', { organization_id: ws.org, status: 'ACTIVE' });
    await h.row('meta_campaigns', { organization_id: ws.org, status: 'PAUSED' });
    const b = await get(`/customers/businesses/${ws.org}`);
    assert.deepEqual([b.liveCampaigns, b.scheduledPosts, b.members.length, b.plan, b.freeAccess, b.credits], [1, 0, 2, null, null, 0]);
    const operations = await admin('operations_admin');
    assert.equal((await get(`/customers/businesses/${ws.org}`, operations)).credits, null, 'a role that may not see credits is not shown them');
    assert.deepEqual((await get(`/customers/businesses/${ws.org}`, await admin('analyst'))).freePlans, []);
  });
});

describe('free access', () => {
  const featureOf = async (slug) => {
    const p = await plan(slug);
    const key = `test_${h.unique()}`;
    const feature = await Feature.create({ key, name: key, category: 'test' });
    await PlanFeature.create({ planId: p.id, featureId: feature.id });
    return key;
  };

  test('gives the plan’s credits and its features, until the day it ends', async () => {
    const key = await featureOf('pro');
    assert.equal(await organizationHasFeature(ws.org, key), false);
    const until = new Date(Date.now() + 40 * DAY);
    ok(await give('pro', until.toISOString()));
    assert.equal(await organizationHasFeature(ws.org, key), true);
    const pro = await plan('pro');
    assert.equal((await credits.balance(ws.org)).balance, pro.monthlyCredits);
    const shown = (await get(`/customers/businesses/${ws.org}`)).freeAccess;
    assert.equal(shown.plan, pro.name);
    const entry = await AdminAuditLog.findOne({ where: { action: 'customers.free_access_given' } });
    assert.deepEqual([entry.organizationId, entry.reason, entry.newValue.plan, entry.previousValue], [ws.org, 'test', 'pro', null]);
    assert.equal((await BillingAccount.findByPk(ws.org)).compNote, null, 'the customer can see this note, so the reason is not put there');
    credits.clock.now = () => new Date(until.getTime() + 1000);
    assert.equal(await organizationHasFeature(ws.org, key), false);
  });

  test('can be extended without a second month of credits, and ended once', async () => {
    ok(await give('pro', new Date(Date.now() + 5 * DAY).toISOString()));
    ok(await give('pro', new Date(Date.now() + 90 * DAY).toISOString()));
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org, source: 'comp' } }), 1);
    const end = () => req(boss, 'POST', `/customers/businesses/${ws.org}/free-access/end`, sure());
    ok(await end());
    assert.deepEqual(answer(await end()), [409, 'NO_FREE_ACCESS']);
    assert.equal((await get(`/customers/businesses/${ws.org}`)).freeAccess, null);
    assert.equal(await AdminAuditLog.count({ where: { action: 'customers.free_access_ended' } }), 1);
  });

  test('never replaces a plan during its paid term', async () => {
    const starter = await plan('starter');
    ok(await give('pro'));
    assert.equal((await credits.planOf(ws.org)).slug, 'pro');
    await BillingSubscription.create({ organizationId: ws.org, planId: starter.id, status: 'active', paidThrough: new Date(Date.now() + 30 * DAY) }); // they buy Starter
    await Organization.update({ planId: starter.id }, { where: { id: ws.org } });
    assert.equal((await credits.planOf(ws.org)).slug, 'starter');
    const b = await credits.balance(ws.org);
    assert.ok(b.lots.some((l) => l.source === 'plan' && l.granted === starter.monthlyCredits), 'what they paid for is given');
    assert.deepEqual(answer(await give('agency')), [409, 'PAID_TERM']);
    credits.clock.now = () => new Date(Date.now() + 31 * DAY);
    assert.equal((await credits.planOf(ws.org)).slug, 'pro', 'after the paid term the free access counts again');
  });

  test('needs the right role, a monthly plan and a sensible end', async () => {
    assert.equal((await give('pro', null, await admin('support_admin'))).status, 403);
    assert.equal((await give('trial')).status, 422);
    assert.equal((await give('pro', new Date(Date.now() - DAY).toISOString())).status, 422);
    assert.equal((await give('pro', new Date(Date.now() + 3000 * DAY).toISOString())).status, 422);
    assert.deepEqual(answer(await req(boss, 'POST', `/customers/businesses/${ws.org}/free-access`, { planId: 1, until: null, reason: 'test', password: 'no' })), [403, 'PASSWORD_INCORRECT']);
    assert.equal(await CreditLot.count({ where: { organizationId: ws.org } }), 0);
  });
});

describe('payments and credit movements', () => {
  const pay = (extra) => BillingPayment.create({ organizationId: ws.org, provider: 'listtest', providerOrderId: `o${h.unique()}`, providerPaymentId: `p${h.unique()}`, kind: 'plan', item: 'starter', months: 1, subtotalPaise: 100000, totalPaise: 118000, status: 'paid', paidAt: new Date(), buyer: {}, ...extra });
  const name = async () => encodeURIComponent((await Organization.findByPk(ws.org)).name);

  test('payments are found by business, invoice or provider id; abandoned checkouts only when asked for', async () => {
    const paid = await pay(); await pay({ status: 'created', paidAt: null });
    const number = `LT${h.unique()}`;
    await BillingInvoice.create({ organizationId: ws.org, paymentId: paid.id, number, issuedAt: new Date(), totalPaise: 118000, document: {} });
    for (const q of [await name(), number, paid.providerPaymentId]) assert.deepEqual((await get(`/transactions/payments?search=${q}`)).items.map((p) => [p.id, p.invoice, p.totalPaise]), [[Number(paid.id), number, 118000]], q);
    assert.equal((await get(`/transactions/payments?search=${await name()}&status=created`)).items.length, 1);
    assert.equal((await req(await admin('support_admin'), 'GET', '/transactions/payments')).status, 403);
  });

  test('credit movements can be narrowed to one business and one kind, and are read in pages', async () => {
    for (let i = 0; i < 52; i += 1) await credits.grant({ organizationId: ws.org, source: 'topup', amount: 1, idempotencyKey: `t${h.unique()}` });
    const q = `search=${await name()}&type=grant`;
    const one = await get(`/transactions/credits?${q}`);
    const two = await get(`/transactions/credits?${q}&before=${one.nextBefore}`);
    assert.deepEqual([one.items.length, two.items.length, two.nextBefore], [50, 2, null]);
    assert.equal((await get(`/transactions/credits?search=${await name()}&type=spend`)).items.length, 0);
  });

  test('the audit log can be narrowed to an area and a business', async () => {
    ok(await give('pro'));
    await AdminAuditLog.create({ actorLabel: 'x', action: 'pricing.published', entityType: 'plan', entityId: '1' });
    assert.deepEqual((await get('/audit-log?area=customers')).entries.map((e) => e.action), ['customers.free_access_given']);
    assert.deepEqual((await get(`/audit-log?organizationId=${ws.org}`)).entries.length, 1);
    assert.equal((await req(boss, 'GET', '/audit-log?area=secret')).status, 422);
  });
});
