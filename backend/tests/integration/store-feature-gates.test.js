// Who may reach the store routes under which plan. A workspace with only Google Ads must be able to connect and run its store; one that loses its ad features must still see,
// answer privacy requests for, and disconnect a store it already has. Why an order was not sent is shown in the store list.
const h = require('../helpers/db');
const http = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const env = require('../../src/config/env');
const orders = require('../../src/services/storeOrders.service');
const { StoreConnection, Plan, Feature, PlanFeature, Organization } = h.models;

let srv; let ids = {};
before(async () => {
  srv = await http.start();
  env.stores.shopify.clientId = env.stores.shopify.clientId || 'cid'; env.stores.shopify.clientSecret = env.stores.shopify.clientSecret || 'sec';
});
after(async () => { await srv.close(); await h.sequelize.close(); });

// a business on a plan that has exactly these features
const onPlan = async (features) => {
  const plan = await Plan.create({ name: `Gate ${h.unique()}`, slug: `gate-${h.unique()}`.slice(0, 40), billingPeriod: 'monthly', monthlyCredits: 0 });
  for (const key of features) {
    const f = await Feature.findOne({ where: { key } }); assert.ok(f, `feature ${key} exists`);
    await PlanFeature.create({ planId: plan.id, featureId: f.id });
  }
  const ws = await h.makeWorkspace({ plan_id: plan.id });
  return ws;
};
const store = async (ws) => StoreConnection.findByPk(await h.row('store_connections', { organization_id: ws.org, provider: 'shopify', shop_domain: `s${h.unique()}.myshopify.com`, access_token: encrypt('t'), status: 'connected', send_to_meta: 1, send_to_google: 1, connected_by_user_id: ws.owner.id }));
const call = (ws, method, path, body) => srv.call(method, `/organizations/${ws.org}${path}`, { token: ws.owner.token, body });

describe('which plan may do what with a store', () => {
  test('Google Ads only: the stores can be listed and connected, Google settings work, Meta settings are refused with a plan message', async () => {
    const ws = await onPlan(['google_ads']); const s = await store(ws);
    assert.equal((await call(ws, 'GET', '/stores')).status, 200);
    const c = await call(ws, 'GET', '/stores/connect-url?provider=shopify&shop=mystore'); assert.notEqual(c.json?.error?.code, 'FEATURE_NOT_INCLUDED', c.text);
    assert.equal((await call(ws, 'PATCH', `/stores/${s.id}/sending`, { sendToMeta: false })).json.error.code, 'FEATURE_NOT_INCLUDED');
    assert.equal((await call(ws, 'POST', `/stores/${s.id}/meta-setup`, { metaAdAccountId: 1 })).json.error.code, 'FEATURE_NOT_INCLUDED');
    const g = await call(ws, 'PATCH', `/stores/${s.id}/google-sending`, { sendToGoogle: false }); assert.notEqual(g.json?.error?.code, 'FEATURE_NOT_INCLUDED', g.text);
  });

  test('Meta Ads only: connecting works, Google settings are refused with a plan message', async () => {
    const ws = await onPlan(['meta_ads']); const s = await store(ws);
    const c = await call(ws, 'GET', '/stores/connect-url?provider=shopify&shop=mystore'); assert.notEqual(c.json?.error?.code, 'FEATURE_NOT_INCLUDED', c.text);
    assert.equal((await call(ws, 'PATCH', `/stores/${s.id}/google-sending`, { sendToGoogle: false })).json.error.code, 'FEATURE_NOT_INCLUDED');
    assert.equal((await call(ws, 'POST', `/stores/${s.id}/google-setup`, { googleAdAccountId: 1 })).json.error.code, 'FEATURE_NOT_INCLUDED');
    const m = await call(ws, 'PATCH', `/stores/${s.id}/sending`, { sendToMeta: false }); assert.notEqual(m.json?.error?.code, 'FEATURE_NOT_INCLUDED', m.text);
  });

  test('neither ad feature: connecting a new store is refused with a plan message', async () => {
    const ws = await onPlan([]);
    assert.equal((await call(ws, 'GET', '/stores/connect-url?provider=shopify&shop=mystore')).json.error.code, 'FEATURE_NOT_INCLUDED');
  });

  test('neither ad feature, but a store is already connected: it can still be seen, its privacy requests read, and it can be disconnected', async () => {
    const ws = await onPlan([]); const s = await store(ws);
    const l = await call(ws, 'GET', '/stores'); assert.equal(l.status, 200); assert.equal(l.json.data.connections.length, 1);
    assert.equal((await call(ws, 'GET', '/stores/privacy-requests')).status, 200);
    const d = await call(ws, 'DELETE', `/stores/${s.id}`); assert.equal(d.status, 200, d.text);
    assert.equal((await StoreConnection.unscoped().findByPk(s.id)).status, 'revoked');
  });

  test('the checks that were there before are unchanged: a viewer cannot disconnect; a stranger sees nothing', async () => {
    const ws = await onPlan([]); const s = await store(ws); const viewer = await ws.withRole('viewer'); const stranger = (await h.makeWorkspace()).owner;
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/stores/${s.id}`, { token: viewer.token })).status, 403);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/stores`, { token: stranger.token })).status, 404);
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/stores/${s.id}`, { token: stranger.token })).status, 404);
  });
});

describe('why an order was not sent is shown in the store list', () => {
  test('the same reason on many orders is one line with a count; sent orders are not listed', async () => {
    const ws = await onPlan(['meta_ads', 'google_ads']); const conn = await store(ws);
    const order = (i, over = {}) => ({ externalId: `E${h.unique()}${i}`, orderNumber: `#${i}`, placedAt: new Date(), total: 500, currency: 'INR', customer: { email: 'a@example.com' }, ip: '203.0.113.9', userAgent: 'UA', items: [], isTest: false, cancelled: false, ...over });
    for (let i = 0; i < 3; i++) await orders.ingest(await StoreConnection.findByPk(conn.id), order(i)); // no Google click on any of them
    await h.models.StoreOrder.update({ metaStatus: 'sent' }, { where: { storeConnectionId: conn.id, externalOrderId: (await h.models.StoreOrder.findOne({ where: { storeConnectionId: conn.id } })).externalOrderId } });
    const l = (await call(ws, 'GET', '/stores')).json.data;
    const r = l.connections[0].reasons;
    const g = r.find((x) => x.target === 'google' && x.status === 'skipped');
    assert.ok(g, JSON.stringify(r)); assert.equal(g.count, 3); assert.match(g.note, /No Google ad click came with this order/);
    assert.ok(!r.some((x) => x.target === 'meta' && x.status === 'sent'));
    assert.ok(!('storeConnectionId' in g));
  });

  test('a store with nothing wrong has no reasons', async () => {
    const ws = await onPlan(['meta_ads']); await store(ws);
    assert.deepEqual((await call(ws, 'GET', '/stores')).json.data.connections[0].reasons, []);
  });
});
