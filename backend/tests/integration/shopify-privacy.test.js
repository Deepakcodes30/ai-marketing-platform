// Shopify's three mandatory privacy topics, through the real webhook route with real signatures: customers/data_request, customers/redact and shop/redact.
const h = require('../helpers/db');
const http = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const env = require('../../src/config/env');
const email = require('../../src/services/email.service');
const privacy = require('../../src/services/storePrivacy.service');
const orders = require('../../src/services/storeOrders.service');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { hashedUserData } = require('../../src/utils/conversionHash.util');
const { StoreConnection, StoreOrder, StorePrivacyRequest } = h.models;

const SECRET = 'privacy-secret';
let srv; const realEmail = email.sendEmail; const realSecret = { id: env.stores.shopify.clientId, secret: env.stores.shopify.clientSecret }; let sent = [];
before(async () => { srv = await http.start(); env.stores.shopify.clientId = 'cid'; env.stores.shopify.clientSecret = SECRET; });
after(async () => { env.stores.shopify.clientId = realSecret.id; env.stores.shopify.clientSecret = realSecret.secret; await srv.close(); await h.sequelize.close(); });
afterEach(() => { email.sendEmail = realEmail; sent = []; });
const captureEmail = () => { email.sendEmail = async (m) => { sent.push(m); return { success: true }; }; };

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const shopDomain = () => `p${h.unique()}.myshopify.com`;
const sign = (raw) => crypto.createHmac('sha256', SECRET).update(raw).digest('base64');
const webhook = (topic, body, { shop, sig, header } = {}) => {
  const raw = Buffer.from(JSON.stringify(body));
  return srv.call('POST', '/stores/webhooks/shopify', { raw, headers: { 'Content-Type': 'application/json', 'X-Shopify-Hmac-Sha256': sig === undefined ? sign(raw) : sig, 'X-Shopify-Topic': topic, 'X-Shopify-Shop-Domain': header || shop } });
};
const makeStore = async (ws, shop = shopDomain(), vals = {}) => {
  const id = await h.row('store_connections', { organization_id: ws.org, provider: 'shopify', shop_domain: shop, access_token: encrypt('t'), status: 'connected', send_to_meta: 1, send_to_google: 1, connected_by_user_id: ws.owner.id, ...vals });
  return { id, shop };
};
const CUSTOMER = { id: 9001, email: 'Asha.Rao@Example.com', phone: '+919811122233', firstName: 'Asha', lastName: 'Rao', city: 'Pune', state: 'MH', zip: '411001', country: 'IN' };
let n = 0;
const addOrder = async (store, { customer = CUSTOMER, ...over } = {}) => {
  const ext = String(1000 + (++n) + Math.floor(Math.random() * 1e6));
  const o = { externalId: ext, orderNumber: `#${ext.slice(-4)}`, placedAt: new Date(), total: 750, currency: 'INR', customer, ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Test', landingUrl: '/?fbclid=IwAR0abcdefghijklmnop', pageUrl: `https://${store.shop}/`, items: [{ id: '55', quantity: 1, price: 750 }], isTest: false, cancelled: false, ...over };
  const r = await orders.ingest(await StoreConnection.findByPk(store.id), o);
  return { ext, id: r.order.id };
};
const orderRow = async (id) => (await q('SELECT * FROM store_orders WHERE id = ?', [id]))[0];
const sig = (r) => (typeof r.signals === 'string' ? JSON.parse(r.signals) : r.signals) || {};
const requests = (orgId) => StorePrivacyRequest.unscoped().findAll({ where: { organizationId: orgId }, order: [['id', 'ASC']] });

describe('every privacy webhook is checked before anything happens', () => {
  test('a wrong signature, a missing one, or a shop header that disagrees with the body: 401, and nothing is touched', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const o = await addOrder(st); captureEmail();
    const body = { shop_id: 1, shop_domain: st.shop, customer: { id: CUSTOMER.id }, orders_to_redact: [Number(o.ext)] };
    assert.equal((await webhook('customers/redact', body, { shop: st.shop, sig: 'AAAA' })).status, 401);
    assert.equal((await webhook('customers/redact', body, { shop: st.shop, sig: '' })).status, 401);
    const other = shopDomain(); // a captured, validly signed body replayed with another shop's address
    assert.equal((await webhook('shop/redact', { shop_id: 1, shop_domain: st.shop }, { header: other })).status, 401);
    assert.equal((await webhook('shop/redact', { shop_id: 1 }, { shop: st.shop })).status, 401, 'a body that does not name the shop is not trusted');
    assert.notDeepEqual(sig(await orderRow(o.id)), {}); assert.ok(await StoreConnection.findByPk(st.id));
    assert.equal((await requests(ws.org)).length, 0);
  });

  test('a request for a store we do not know is answered 200 with nothing done', async () => {
    const r = await webhook('customers/data_request', { shop_id: 1, shop_domain: shopDomain(), customer: { id: 1 }, orders_requested: [1], data_request: { id: 5 } }, { shop: undefined, header: undefined });
    assert.equal(r.status, 401, 'header must be present and match');
    const shop = shopDomain();
    const ok = await webhook('customers/data_request', { shop_id: 1, shop_domain: shop, customer: { id: 1 }, orders_requested: [1], data_request: { id: 5 } }, { shop });
    assert.equal(ok.status, 200);
  });
});

describe('customers/data_request', () => {
  test('collects what is held for the shopper\'s orders, keeps it for the owner, emails the owners, and puts none of it in the answer', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); captureEmail();
    const mine = await addOrder(st); const mine2 = await addOrder(st); const someoneElse = await addOrder(st, { customer: { id: 5, email: 'other@example.com', firstName: 'Other' } });
    const other = await h.makeWorkspace(); const st2 = await makeStore(other); const theirs = await addOrder(st2, { customer: CUSTOMER }); // same shopper, a different store
    const r = await webhook('customers/data_request', { shop_id: 1, shop_domain: st.shop, orders_requested: [Number(mine.ext)], customer: { id: CUSTOMER.id, email: CUSTOMER.email, phone: CUSTOMER.phone }, data_request: { id: 777 } }, { shop: st.shop });
    assert.equal(r.status, 200); assert.ok(!/Asha|Rao|203\.0\.113|Pune/.test(r.text), 'nothing about the shopper in the answer');
    const [req] = await requests(ws.org);
    assert.equal(req.kind, 'data_request'); assert.equal(req.status, 'open'); assert.equal(req.orderCount, 2, 'the listed order, and the other one with the same scrambled details');
    assert.ok(req.dueAt.getTime() - Date.now() > 29 * 86400000 && req.dueAt.getTime() - Date.now() < 31 * 86400000, 'due in 30 days');
    // the owners are told, with no shopper data in the mail
    assert.equal(sent.length, 1); assert.equal(sent[0].to, ws.owner.email || sent[0].to); assert.match(sent[0].text, /ready to download/); assert.ok(!/Asha|Rao|203\.0\.113/.test(sent[0].text));
    // download: owner only, the data is there and is only what is held
    const url = `/organizations/${ws.org}/stores/privacy-requests`;
    const list = await srv.call('GET', url, { token: ws.owner.token });
    assert.equal(list.status, 200); assert.equal(list.json.data.requests.length, 1); assert.equal(list.json.data.requests[0].hasData, true); assert.ok(!JSON.stringify(list.json).includes('203.0.113'), 'the list never carries the data');
    const dl = await srv.call('GET', `${url}/${req.id}/data`, { token: ws.owner.token });
    assert.equal(dl.status, 200);
    const d = dl.json.data.data; const ids = d.orders.map((x) => x.orderId).sort();
    assert.deepEqual(ids, [mine.ext, mine2.ext].sort()); assert.ok(!ids.includes(someoneElse.ext) && !ids.includes(theirs.ext));
    assert.equal(d.orders[0].held.ipAddress, '203.0.113.7'); assert.equal(d.orders[0].held.scrambledDetails.em, hashedUserData(CUSTOMER).em);
    assert.ok(!JSON.stringify(d).includes('Asha') && !JSON.stringify(d).includes('example.com'), 'nothing is stored readable, so nothing readable is handed over'); assert.match(d.notice, /not stored readable/);
    assert.equal((await StorePrivacyRequest.findByPk(req.id)).status, 'done', 'downloading it completes the request');
  });

  test('the same request delivered twice is one request and one email', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); captureEmail(); const o = await addOrder(st);
    const body = { shop_id: 1, shop_domain: st.shop, orders_requested: [Number(o.ext)], customer: { id: CUSTOMER.id }, data_request: { id: 4242 } };
    assert.equal((await webhook('customers/data_request', body, { shop: st.shop })).status, 200);
    assert.equal((await webhook('customers/data_request', body, { shop: st.shop })).status, 200);
    assert.equal((await requests(ws.org)).length, 1); assert.equal(sent.length, 1);
  });

  test('only the owner can see or download; other workspaces cannot; a missing mailer does not lose the request', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const o = await addOrder(st);
    email.sendEmail = async () => { throw new Error('mail down'); }; console.error = () => {};
    assert.equal((await webhook('customers/data_request', { shop_id: 1, shop_domain: st.shop, orders_requested: [Number(o.ext)], customer: { id: CUSTOMER.id }, data_request: { id: 1 } }, { shop: st.shop })).status, 200);
    const [req] = await requests(ws.org); assert.ok(req, 'recorded even though the email failed');
    const admin = await ws.withRole('admin'); const viewer = await ws.withRole('viewer'); const outsider = await h.makeWorkspace();
    const url = `/organizations/${ws.org}/stores/privacy-requests`;
    assert.equal((await srv.call('GET', url)).status, 401);
    for (const u of [admin, viewer]) { assert.equal((await srv.call('GET', url, { token: u.token })).status, 403); assert.equal((await srv.call('GET', `${url}/${req.id}/data`, { token: u.token })).status, 403); }
    assert.equal((await srv.call('GET', url, { token: outsider.owner.token })).status, 404);
    assert.equal((await srv.call('GET', `/organizations/${outsider.org}/stores/privacy-requests/${req.id}/data`, { token: outsider.owner.token })).status, 404, 'another workspace\'s request id is not found');
  });

  test('the collected data is removed after 30 days, and is gone when the shopper then asks for erasure', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); captureEmail(); const o = await addOrder(st);
    await webhook('customers/data_request', { shop_id: 1, shop_domain: st.shop, orders_requested: [Number(o.ext)], customer: { id: CUSTOMER.id }, data_request: { id: 2 } }, { shop: st.shop });
    const [req] = await requests(ws.org);
    await webhook('customers/redact', { shop_id: 1, shop_domain: st.shop, customer: { id: CUSTOMER.id }, orders_to_redact: [Number(o.ext)] }, { shop: st.shop });
    const gone = await srv.call('GET', `/organizations/${ws.org}/stores/privacy-requests/${req.id}/data`, { token: ws.owner.token });
    assert.equal(gone.status, 410);
    const st2 = await makeStore(ws); const o2 = await addOrder(st2); await webhook('customers/data_request', { shop_id: 1, shop_domain: st2.shop, orders_requested: [Number(o2.ext)], customer: { id: CUSTOMER.id }, data_request: { id: 3 } }, { shop: st2.shop });
    const r2 = (await requests(ws.org)).find((r) => r.storeConnectionId === st2.id);
    await q('UPDATE store_privacy_requests SET created_at = ? WHERE id = ?', [new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 19).replace('T', ' '), r2.id]);
    assert.ok(await privacy.expireResults() >= 1);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/stores/privacy-requests/${r2.id}/data`, { token: ws.owner.token })).status, 410);
  });
});

describe('customers/redact', () => {
  test('erases the shopper\'s personal details on their orders (listed and matching), keeps everyone else\'s, and does not report unsent orders', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    const listed = await addOrder(st); const matching = await addOrder(st); const sentAlready = await addOrder(st); const stranger = await addOrder(st, { customer: { id: 5, email: 'other@example.com' } });
    await StoreOrder.update({ metaStatus: 'sent', googleStatus: 'skipped' }, { where: { id: sentAlready.id } });
    const r = await webhook('customers/redact', { shop_id: 1, shop_domain: st.shop, customer: { id: CUSTOMER.id, email: CUSTOMER.email, phone: CUSTOMER.phone }, orders_to_redact: [Number(listed.ext), Number(sentAlready.ext)] }, { shop: st.shop });
    assert.equal(r.status, 200);
    for (const o of [listed, matching, sentAlready]) assert.deepEqual(sig(await orderRow(o.id)), {}, 'personal details gone');
    assert.notDeepEqual(sig(await orderRow(stranger.id)), {}, 'another shopper is untouched');
    const l = await orderRow(listed.id); assert.equal(l.meta_status, 'skipped'); assert.match(l.meta_note, /asked for their data to be erased/); assert.equal(l.google_status, 'skipped');
    assert.equal((await orderRow(sentAlready.id)).meta_status, 'sent', 'what was already reported stays recorded as reported');
    assert.equal(l.total, '750.00', 'the order itself (amount, date, number) stays'); assert.ok(l.order_number);
    const [req] = await requests(ws.org); assert.equal(req.kind, 'customer_redact'); assert.equal(req.status, 'done'); assert.equal(req.orderCount, 3); assert.match(req.summary, /already been reported/);
  });

  test('delivered twice: one record, the same result, nothing else changes', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const a = await addOrder(st); const bystander = await addOrder(st, { customer: { id: 6, email: 'x@example.com' } });
    const body = { shop_id: 1, shop_domain: st.shop, customer: { id: CUSTOMER.id }, orders_to_redact: [Number(a.ext)] };
    assert.equal((await webhook('customers/redact', body, { shop: st.shop })).status, 200);
    assert.equal((await webhook('customers/redact', body, { shop: st.shop })).status, 200);
    assert.equal((await requests(ws.org)).length, 1); assert.deepEqual(sig(await orderRow(a.id)), {}); assert.notDeepEqual(sig(await orderRow(bystander.id)), {});
  });

  test('a shopper\'s order ids from another store are never touched, even with the same ids', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const other = await h.makeWorkspace(); const st2 = await makeStore(other);
    const mine = await addOrder(st); const sameId = await addOrder(st2, { externalId: mine.ext });
    await webhook('customers/redact', { shop_id: 1, shop_domain: st.shop, customer: { id: 424242 }, orders_to_redact: [Number(mine.ext)] }, { shop: st.shop });
    assert.deepEqual(sig(await orderRow(mine.id)), {}); assert.notDeepEqual(sig(await orderRow(sameId.id)), {}, 'the other store\'s order with the same id is not ours to erase');
  });
});

describe('shop/redact', () => {
  test('deletes the store connection, all its orders and any shopper data collected for it; others are untouched; the record of having done it stays', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws, shopDomain(), { status: 'revoked' }); const keep = await makeStore(ws); captureEmail();
    await StoreConnection.update({ status: 'connected' }, { where: { id: st.id } }); const o1 = await addOrder(st); const o2 = await addOrder(st); const k = await addOrder(keep);
    await webhook('customers/data_request', { shop_id: 1, shop_domain: st.shop, orders_requested: [Number(o1.ext)], customer: { id: CUSTOMER.id }, data_request: { id: 11 } }, { shop: st.shop });
    const r = await webhook('shop/redact', { shop_id: 1, shop_domain: st.shop }, { shop: st.shop });
    assert.equal(r.status, 200);
    assert.equal(await StoreConnection.findByPk(st.id), null);
    assert.equal(Number((await q('SELECT COUNT(*) n FROM store_orders WHERE id IN (?)', [[o1.id, o2.id]]))[0].n), 0, 'its orders are gone');
    assert.ok(await StoreConnection.findByPk(keep.id)); assert.ok(await orderRow(k.id), 'another store of the workspace is untouched');
    const all = await requests(ws.org); const sr = all.find((x) => x.kind === 'shop_redact'); const dr = all.find((x) => x.kind === 'data_request');
    assert.equal(sr.status, 'done'); assert.equal(sr.storeConnectionId, null); assert.match(sr.summary, /Deleted the store connection and 2 orders/); assert.equal(dr.result, null, 'the collected shopper data is gone too');
  });

  test('delivered twice (the second finds nothing): still 200, still one record, and it works when the app was already uninstalled', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws, shopDomain(), { status: 'revoked' }); await StoreOrder.create({ organizationId: ws.org, storeConnectionId: st.id, externalOrderId: '1', total: 1, currency: 'INR', placedAt: new Date(), signals: {}, metaEventId: 'order_1' });
    assert.equal((await webhook('shop/redact', { shop_id: 1, shop_domain: st.shop }, { shop: st.shop })).status, 200);
    assert.equal((await webhook('shop/redact', { shop_id: 1, shop_domain: st.shop }, { shop: st.shop })).status, 200);
    assert.equal((await requests(ws.org)).filter((r) => r.kind === 'shop_redact').length, 1); assert.equal(await StoreConnection.findByPk(st.id), null);
  });
});
