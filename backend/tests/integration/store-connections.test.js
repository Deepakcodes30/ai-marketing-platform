const h = require('../helpers/db');
const { start } = require('../helpers/http');
const fake = require('../helpers/fakeMeta');
const { test, describe, before, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const axios = require('axios');
const env = require('../../src/config/env');
const { encrypt, decrypt } = require('../../src/utils/tokenEncryption.util');
const { signState } = require('../../src/utils/oauthState.util');
const hash = require('../../src/utils/conversionHash.util');
const shopify = require('../../src/services/stores/shopify.provider');
const fakeStore = require('../../src/services/stores/fake.provider');
const stores = require('../../src/services/storeConnections.service');
const conversions = require('../../src/services/metaConversions.service');

let srv; let meta;
before(async () => { srv = await start(); });
afterEach(() => { if (meta) meta.restore(); meta = null; fakeStore.failInstall = false; fakeStore.failWebhooks = false; });
after(async () => { await srv.close(); await h.sequelize.close(); });

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];

// ------------------------------------------------------------- hashing

describe('customer details are tidied the way Meta asks, then hashed', () => {
  test('known values', () => {
    const u = hash.hashedUserData({ email: '  Ravi.K@Example.COM ', phone: '+91 98765-43210', firstName: 'Ravi', lastName: "O'Neil", city: 'New Delhi', state: 'DL', zip: '110 001', country: 'IN', id: 77 });
    assert.equal(u.em, sha('ravi.k@example.com'));
    assert.equal(u.ph, sha('919876543210'));
    assert.equal(u.fn, sha('ravi'));
    assert.equal(u.ln, sha('oneil'));
    assert.equal(u.ct, sha('newdelhi'));
    assert.equal(u.st, sha('dl'));
    assert.equal(u.zp, sha('110001'));
    assert.equal(u.country, sha('in'));
    assert.equal(u.external_id, sha('77'));
  });
  test('US zip keeps 5 digits; a phone with no country code is dropped, not guessed; junk is left out', () => {
    assert.equal(hash.hashedUserData({ zip: '94043-1351', country: 'US' }).zp, sha('94043'));
    assert.equal(hash.hashedUserData({ phone: '98765 43210' }).ph, undefined);
    assert.deepEqual(hash.hashedUserData({ email: 'not-an-email', country: 'India', state: '', firstName: '123' }), {});
    assert.deepEqual(hash.hashedUserData({}), {});
    assert.deepEqual(hash.hashedUserData(), {});
  });
  test('the Meta click id is rebuilt from the page address', () => {
    assert.equal(hash.fbcFromUrl('/?utm=a&fbclid=IwAR0abcdefghijkl', 1700000000000), 'fb.1.1700000000000.IwAR0abcdefghijkl');
    assert.equal(hash.fbcFromUrl('/collections/all', 1), null);
    assert.equal(hash.fbcFromUrl(null, 1), null);
    assert.equal(hash.fbcFromUrl('/?fbclid=<script>', 1), null);
  });
});

// ------------------------------------------------------------- Shopify

describe('Shopify provider', () => {
  const orig = { ...env.stores.shopify };
  before(() => { env.stores.shopify.clientId = 'cid'; env.stores.shopify.clientSecret = 'shhh-secret'; });
  after(() => { Object.assign(env.stores.shopify, orig); });

  test('the shop name is tidied into Shopify\'s own address, and anything else is refused in words', () => {
    for (const [i, o] of Object.entries({ mystore: 'mystore.myshopify.com', ' MyStore.myshopify.com ': 'mystore.myshopify.com', 'https://my-store.myshopify.com/admin/orders?x=1': 'my-store.myshopify.com', 'https://admin.shopify.com/store/cool-shop/orders': 'cool-shop.myshopify.com' })) assert.equal(shopify.normalizeShop(i), o, i);
    for (const bad of ['', 'evil.com', 'mystore.myshopify.com.evil.com', 'my store', 'https://evil.com/?a=.myshopify.com', '-x.myshopify.com', 'a.b.myshopify.com']) assert.throws(() => shopify.normalizeShop(bad), /Shopify address/, bad);
  });

  test('install link carries the app id, permission, return address and state', () => {
    const u = new URL(shopify.buildInstallUrl({ shop: 'mystore.myshopify.com', state: 'S1', redirectUri: 'https://api.example.test/cb' }));
    assert.equal(u.origin + u.pathname, 'https://mystore.myshopify.com/admin/oauth/authorize');
    assert.equal(u.searchParams.get('client_id'), 'cid');
    assert.equal(u.searchParams.get('scope'), 'read_orders');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://api.example.test/cb');
    assert.equal(u.searchParams.get('state'), 'S1');
  });

  const signedQuery = (extra = {}) => {
    const base = { code: 'abc', shop: 'mystore.myshopify.com', state: 'S', timestamp: '1700000000', host: 'YWRtaW4', ...extra };
    const msg = Object.keys(base).sort().map((k) => `${k}=${base[k]}`).join('&');
    return { ...base, hmac: crypto.createHmac('sha256', 'shhh-secret').update(msg).digest('hex') };
  };

  test('the return from Shopify is only believed when its signature checks out', async () => {
    assert.equal(shopify._verifyCallbackSignature(signedQuery()), true);
    assert.equal(shopify._verifyCallbackSignature({ ...signedQuery(), shop: 'other.myshopify.com' }), false);
    assert.equal(shopify._verifyCallbackSignature({ ...signedQuery(), code: 'stolen' }), false);
    const { hmac, ...noSig } = signedQuery();
    assert.equal(shopify._verifyCallbackSignature(noSig), false);
    await assert.rejects(shopify.completeInstall({ query: { ...signedQuery(), code: 'tampered' } }), /could not be verified/);
  });

  test('a good return is traded for access (and the request to Shopify is the documented one)', async () => {
    const orig = axios.post; const calls = [];
    axios.post = async (url, body) => { calls.push({ url, body }); return { data: { access_token: 'shpat_x', scope: 'read_orders', expires_in: 3600, refresh_token: 'shprt_x' } }; };
    try {
      const g = await shopify.completeInstall({ query: signedQuery() });
      assert.equal(g.shopDomain, 'mystore.myshopify.com');
      assert.equal(g.accessToken, 'shpat_x');
      assert.equal(g.refreshToken, 'shprt_x');
      assert.ok(g.expiresAt > new Date());
      assert.equal(calls[0].url, 'https://mystore.myshopify.com/admin/oauth/access_token');
      const f = new URLSearchParams(calls[0].body);
      assert.equal(f.get('client_secret'), 'shhh-secret'); assert.equal(f.get('code'), 'abc'); assert.equal(f.get('expiring'), '1');
    } finally { axios.post = orig; }
    axios.post = async () => { const e = new Error('boom'); e.response = { status: 400, data: {} }; throw e; };
    try { await assert.rejects(shopify.completeInstall({ query: signedQuery() }), /did not accept/); } finally { axios.post = orig; }
  });

  test('webhooks: only Shopify\'s exact bytes are accepted', () => {
    const raw = Buffer.from(JSON.stringify({ id: 99, total_price: '10.00', currency: 'inr', created_at: '2026-12-01T10:00:00Z' }));
    const sig = crypto.createHmac('sha256', 'shhh-secret').update(raw).digest('base64');
    const hd = { 'x-shopify-hmac-sha256': sig, 'x-shopify-topic': 'orders/create', 'x-shopify-shop-domain': 'MyStore.myshopify.com' };
    const ok = shopify.parseWebhook(raw, hd);
    assert.equal(ok.kind, 'order_created'); assert.equal(ok.shopDomain, 'mystore.myshopify.com'); assert.equal(ok.order.externalId, '99'); assert.equal(ok.order.currency, 'INR');
    assert.equal(shopify.parseWebhook(Buffer.from(raw.toString().replace('10.00', '1.00')), hd), null, 'changed body');
    assert.equal(shopify.parseWebhook(raw, { ...hd, 'x-shopify-hmac-sha256': 'AAAA' }), null);
    assert.equal(shopify.parseWebhook(raw, { ...hd, 'x-shopify-hmac-sha256': undefined }), null);
    assert.equal(shopify.parseWebhook(JSON.parse(raw), hd), null, 'a parsed body can never be verified');
    const kind = (topic) => { const r = Buffer.from('{"id":5,"shop_domain":"a.myshopify.com"}'); return shopify.parseWebhook(r, { 'x-shopify-hmac-sha256': crypto.createHmac('sha256', 'shhh-secret').update(r).digest('base64'), 'x-shopify-topic': topic, 'x-shopify-shop-domain': 'a.myshopify.com' }).kind; };
    assert.equal(kind('orders/cancelled'), 'order_cancelled'); assert.equal(kind('app/uninstalled'), 'uninstalled'); assert.equal(kind('shop/redact'), 'shop_erased');
    assert.equal(kind('customers/redact'), 'customer_redact'); assert.equal(kind('customers/data_request'), 'customer_data_request'); assert.equal(kind('products/update'), 'ignored');
  });

  test('an order is read into the common shape', () => {
    const raw = Buffer.from(JSON.stringify({
      id: 450789469, name: '#1001', total_price: '1499.00', currency: 'INR', processed_at: '2026-12-01T10:00:00+05:30', test: false,
      email: 'Ravi@Example.com', phone: null, browser_ip: '203.0.113.9', client_details: { user_agent: 'UA/1' }, landing_site: '/products/bag?fbclid=IwAR0abcdefghij',
      order_status_url: 'https://shop.example.com/1/orders/abc/authenticate?key=k',
      customer: { id: 77, first_name: 'Ravi', last_name: 'K' }, billing_address: { city: 'Pune', province_code: 'MH', zip: '411001', country_code: 'IN', phone: '+919876543210' },
      line_items: [{ product_id: 555, quantity: 2, price: '749.50' }, { product_id: null, quantity: 1, price: '1' }],
    }));
    const r = shopify.parseWebhook(raw, { 'x-shopify-hmac-sha256': crypto.createHmac('sha256', 'shhh-secret').update(raw).digest('base64'), 'x-shopify-topic': 'orders/create', 'x-shopify-shop-domain': 'a.myshopify.com' }).order;
    assert.equal(r.total, 1499); assert.equal(r.orderNumber, '#1001'); assert.equal(r.customer.phone, '+919876543210'); assert.equal(r.customer.state, 'MH');
    assert.equal(r.pageUrl, 'https://shop.example.com/'); assert.equal(r.ip, '203.0.113.9');
    assert.deepEqual(r.items, [{ id: '555', quantity: 2, price: 749.5 }]);
    assert.equal(r.placedAt.toISOString(), '2026-12-01T04:30:00.000Z');
  });

  test('subscribing to orders: success, already-subscribed, and a refusal in plain words', async () => {
    const orig = axios.post; const topics = [];
    axios.post = async (url, body) => { topics.push(body.variables.topic); assert.equal(url, `https://a.myshopify.com/admin/api/${env.stores.shopify.apiVersion}/graphql.json`); return { data: { data: { webhookSubscriptionCreate: { userErrors: [] } } } }; };
    try {
      await shopify.registerWebhooks({ shopDomain: 'a.myshopify.com', accessToken: 't' }, 'https://api.example.test/hook');
      assert.deepEqual(topics, ['ORDERS_CREATE', 'ORDERS_CANCELLED', 'APP_UNINSTALLED']);
      axios.post = async () => ({ data: { data: { webhookSubscriptionCreate: { userErrors: [{ message: 'Address for this topic has already been taken' }] } } } });
      await shopify.registerWebhooks({ shopDomain: 'a.myshopify.com', accessToken: 't' }, 'https://x');
      axios.post = async () => ({ data: { data: { webhookSubscriptionCreate: { userErrors: [{ message: 'This app is not approved to subscribe to webhook topics containing protected customer data.' }] } } } });
      await assert.rejects(shopify.registerWebhooks({ shopDomain: 'a.myshopify.com', accessToken: 't' }, 'https://x'), /receive your orders/);
      axios.post = async () => ({ data: { errors: [{ message: 'Access denied' }] } });
      await assert.rejects(shopify.registerWebhooks({ shopDomain: 'a.myshopify.com', accessToken: 't' }, 'https://x'), /receive your orders/);
    } finally { axios.post = orig; }
  });

  test('not configured: the screen is told, and no link is made', async () => {
    const saved = { ...env.stores.shopify }; env.stores.shopify.clientId = undefined;
    try {
      assert.equal(stores.listProviders().find((p) => p.provider === 'shopify').available, false);
      const ws = await h.makeWorkspace();
      await assert.rejects(stores.buildConnectUrl(ws.org, ws.owner.id, 'shopify', 'a'), /not available yet/);
    } finally { Object.assign(env.stores.shopify, saved); }
  });
});

// ------------------------------------------------------------- connecting

const connectUrl = (ws, token, shop, provider = 'fake') => srv.call('GET', `/organizations/${ws.org}/stores/connect-url?provider=${provider}&shop=${encodeURIComponent(shop)}`, { token });
const stateOf = (url) => new URL(url).searchParams.get('state');

describe('connecting a store', () => {
  test('only people who can edit start a connection', async () => {
    const ws = await h.makeWorkspace();
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor'); const stranger = await h.makeUser();
    assert.equal((await connectUrl(ws, viewer.token, 'a.fake-shop.test')).status, 403);
    assert.equal((await connectUrl(ws, stranger.token, 'a.fake-shop.test')).status, 404);
    assert.equal((await connectUrl(ws, null, 'a.fake-shop.test')).status, 401);
    const ok = await connectUrl(ws, editor.token, 'a.fake-shop.test');
    assert.equal(ok.status, 200); assert.match(ok.json.data.url, /^https:\/\/a\.fake-shop\.test\/install\?state=/);
  });

  test('a store type we do not support, or a mistyped address, is refused in words', async () => {
    const ws = await h.makeWorkspace();
    assert.equal((await connectUrl(ws, ws.owner.token, 'a', 'woocommerce')).status, 404);
    const bad = await connectUrl(ws, ws.owner.token, 'nope.example.com', 'fake');
    assert.equal(bad.status, 422); assert.match(bad.json.error.message, /fake shop address/);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/stores/connect-url?provider=fake`, { token: ws.owner.token })).status, 422);
  });

  test('coming back approved saves the store with its access sealed, and asks for the orders', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    fakeStore.registered.length = 0;
    const state = stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url);
    const r = await stores.handleCallback('fake', { state, shop, sig: 'ok' });
    const [c] = await q('SELECT * FROM store_connections WHERE id = ?', [r.connectionId]);
    assert.equal(c.organization_id, ws.org); assert.equal(c.status, 'connected'); assert.equal(c.send_to_meta, 0, 'reporting starts off'); assert.equal(c.send_to_google, 0); assert.equal(c.meta_consent_at, null); assert.equal(c.connected_by_user_id, ws.owner.id);
    assert.notEqual(c.access_token, 'fake-token'); assert.equal(decrypt(c.access_token), 'fake-token');
    assert.deepEqual(fakeStore.registered.filter((x) => x.shop === shop).map((x) => x.callbackUrl), [`${env.appUrl}/api/v1/stores/webhooks/fake`]);
  });

  test('the browser return goes back to Settings; a failure comes back with a plain message', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    const state = stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url);
    const ok = await fetch(`${srv.base}/api/v1/stores/callback/fake?state=${encodeURIComponent(state)}&shop=${shop}&sig=ok`, { redirect: 'manual' });
    assert.equal(ok.status, 302); assert.equal(ok.headers.get('location'), `${env.clientUrl}/settings/accounts?view=stores&connected=1`);
    const bad = await fetch(`${srv.base}/api/v1/stores/callback/fake?state=garbage&shop=${shop}&sig=ok`, { redirect: 'manual' });
    assert.equal(bad.status, 302); assert.match(decodeURIComponent(bad.headers.get('location')), /error=Invalid or missing state|error=Invalid state/);
    const denied = await fetch(`${srv.base}/api/v1/stores/callback/fake?error=access_denied`, { redirect: 'manual' });
    assert.match(decodeURIComponent(denied.headers.get('location')), /did not approve/);
  });

  test('a connection attempt cannot be replayed, forged, mixed up or outlive the person\'s access', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    const state = stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url);
    await stores.handleCallback('fake', { state, shop, sig: 'ok' });
    await assert.rejects(stores.handleCallback('fake', { state, shop, sig: 'ok' }), /already used|expired|Invalid/i, 'replay');
    // chosen store differs from the approved one
    const s2 = stateOf((await connectUrl(ws, ws.owner.token, `a${h.unique()}.fake-shop.test`)).json.data.url);
    await assert.rejects(stores.handleCallback('fake', { state: s2, shop: `b${h.unique()}.fake-shop.test`, sig: 'ok' }), /different store/);
    // a state made for another store type
    const s3 = await signState({ organizationId: ws.org, userId: ws.owner.id, provider: 'shopify', shop });
    await assert.rejects(stores.handleCallback('fake', { state: s3, shop, sig: 'ok' }), /does not match/);
    // removed since starting
    const editor = await ws.withRole('editor');
    const s4 = stateOf((await connectUrl(ws, editor.token, `c${h.unique()}.fake-shop.test`)).json.data.url);
    await h.sequelize.query('DELETE FROM organization_members WHERE user_id = ?', { replacements: [editor.id] });
    await assert.rejects(stores.handleCallback('fake', { state: s4, shop: `c${h.unique()}.fake-shop.test`, sig: 'ok' }));
  });

  test('a store belongs to one workspace at a time; the same workspace can reconnect', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    const go = async (ws) => stores.handleCallback('fake', { state: stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url), shop, sig: 'ok' });
    const first = await go(a);
    await assert.rejects(go(b), /already connected to another workspace/);
    const again = await go(a);
    assert.equal(again.connectionId, first.connectionId);
    assert.equal((await q('SELECT COUNT(*) n FROM store_connections WHERE shop_domain = ?', [shop]))[0].n, 1);
    await stores.disconnect(a.org, a.owner.id, first.connectionId);
    await go(b); // free again once disconnected
    assert.equal((await q('SELECT organization_id o FROM store_connections WHERE shop_domain = ?', [shop]))[0].o, b.org);
  });

  test('if the store will not send orders, the connection says so and the person is told', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    fakeStore.failWebhooks = true;
    await assert.rejects(stores.handleCallback('fake', { state: stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url), shop, sig: 'ok' }), /receive your orders|could not receive/);
    assert.match((await q('SELECT last_error e FROM store_connections WHERE shop_domain = ?', [shop]))[0].e, /receive your orders|could not receive/);
  });

  test('a failed install check saves nothing', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    const state = stateOf((await connectUrl(ws, ws.owner.token, shop)).json.data.url);
    await assert.rejects(stores.handleCallback('fake', { state, shop, sig: 'forged' }), /could not be verified/);
    assert.equal((await q('SELECT COUNT(*) n FROM store_connections WHERE shop_domain = ?', [shop]))[0].n, 0);
  });
});

// ------------------------------------------------------------- orders in

const makeStore = async (ws, vals = {}) => {
  const shop = `s${h.unique()}.fake-shop.test`;
  const id = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: shop, access_token: encrypt('t'), status: 'connected', send_to_meta: 1, connected_by_user_id: ws.owner.id, ...vals });
  return { id, shop };
};
const anOrder = (over = {}) => ({
  externalId: String(Math.floor(Math.random() * 1e12)), orderNumber: '#1001', placedAt: new Date().toISOString(), total: 1499, currency: 'INR',
  customer: { id: 77, email: 'Ravi.K@Example.com', phone: '+919876543210', firstName: 'Ravi', lastName: 'Kumar', city: 'Pune', state: 'MH', zip: '411001', country: 'IN' },
  ip: '203.0.113.9', userAgent: 'UA/1.0', landingUrl: '/?fbclid=IwAR0abcdefghijklmnop', pageUrl: 'https://shop.example.com/', items: [{ id: '555', quantity: 2, price: 749.5 }], isTest: false, cancelled: false, ...over,
});
const post = (body, { shop, sig } = {}) => {
  const raw = JSON.stringify(body);
  return srv.call('POST', '/stores/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': sig || fakeStore.signWebhook(Buffer.from(raw)) } });
};
const orderRows = (storeId) => q('SELECT * FROM store_orders WHERE store_connection_id = ? ORDER BY id', [storeId]);

describe('orders arriving from a store', () => {
  test('a wrong or missing signature is refused and stores nothing', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    const body = { kind: 'order_created', shop: st.shop, order: anOrder() };
    assert.equal((await post(body, { sig: 'f'.repeat(64) })).status, 401);
    assert.equal((await srv.call('POST', '/stores/webhooks/fake', { raw: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).status, 401);
    assert.equal((await srv.call('POST', '/stores/webhooks/nonsense', { raw: '{}', headers: { 'content-type': 'application/json' } })).status, 404);
    assert.equal((await orderRows(st.id)).length, 0);
  });

  test('a signed order is stored; what is kept is hashed, never readable', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    const o = anOrder();
    assert.equal((await post({ kind: 'order_created', shop: st.shop, order: o })).status, 200);
    const [r] = await orderRows(st.id);
    assert.equal(r.external_order_id, o.externalId); assert.equal(Number(r.total), 1499); assert.equal(r.currency, 'INR'); assert.equal(r.meta_status, 'pending'); assert.equal(r.meta_event_id, `order_${o.externalId}`);
    const sig = typeof r.signals === 'string' ? JSON.parse(r.signals) : r.signals;
    assert.equal(sig.userData.em, sha('ravi.k@example.com'));
    assert.match(sig.fbc, /^fb\.1\.\d+\.IwAR0abcdefghijklmnop$/);
    const stored = JSON.stringify(r);
    for (const secret of ['Ravi', 'Kumar', 'Example.com', 'ravi.k@', '9876543210', 'Pune', '411001']) assert.ok(!stored.includes(secret), `${secret} must not be stored readable`);
    assert.equal((await q('SELECT last_order_at l FROM store_connections WHERE id = ?', [st.id]))[0].l !== null, true);
  });

  test('the store retrying the same order stores it once', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const o = anOrder();
    for (let i = 0; i < 3; i++) assert.equal((await post({ kind: 'order_created', shop: st.shop, order: o })).status, 200);
    assert.equal((await orderRows(st.id)).length, 1);
  });

  test('test orders, cancelled orders, bad totals and unknown stores are quietly ignored (200, nothing stored)', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    for (const over of [{ isTest: true }, { cancelled: true }, { total: -5 }, { currency: 'rupees' }, { total: null }, { placedAt: 'not a date' }]) {
      assert.equal((await post({ kind: 'order_created', shop: st.shop, order: anOrder(over) })).status, 200);
    }
    assert.equal((await post({ kind: 'order_created', shop: 'unknown.fake-shop.test', order: anOrder() })).status, 200);
    assert.equal((await orderRows(st.id)).length, 0);
  });

  test('a store that is switched off or disconnected gets nothing stored / sent', async () => {
    const ws = await h.makeWorkspace(); const off = await makeStore(ws, { send_to_meta: 0 }); const gone = await makeStore(ws, { status: 'revoked' });
    await post({ kind: 'order_created', shop: off.shop, order: anOrder() });
    await post({ kind: 'order_created', shop: gone.shop, order: anOrder() });
    const [r] = await orderRows(off.id);
    assert.equal(r.meta_status, 'skipped'); assert.match(r.meta_note, /switched off/);
    assert.equal((await orderRows(gone.id)).length, 0);
  });

  test('cancelling before it is sent means it is never sent; one already sent is left alone', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const a = anOrder(); const b = anOrder();
    await post({ kind: 'order_created', shop: st.shop, order: a }); await post({ kind: 'order_created', shop: st.shop, order: b });
    await q("UPDATE store_orders SET meta_status = 'sent' WHERE external_order_id = ?", [b.externalId]);
    await post({ kind: 'order_cancelled', shop: st.shop, externalOrderId: a.externalId }); await post({ kind: 'order_cancelled', shop: st.shop, externalOrderId: b.externalId });
    const rows = await orderRows(st.id);
    assert.equal(rows.find((r) => r.external_order_id === a.externalId).meta_status, 'skipped');
    assert.equal(rows.find((r) => r.external_order_id === b.externalId).meta_status, 'sent');
  });

  test('removing the app disconnects the store and holds back what was waiting; erasure removes the store', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    await post({ kind: 'uninstalled', shop: st.shop });
    const [c] = await q('SELECT status, last_error FROM store_connections WHERE id = ?', [st.id]);
    assert.equal(c.status, 'revoked'); assert.match(c.last_error, /removed from the store/);
    assert.equal((await orderRows(st.id))[0].meta_status, 'skipped');
    await post({ kind: 'shop_erased', shop: st.shop });
    assert.equal((await q('SELECT COUNT(*) n FROM store_connections WHERE id = ?', [st.id]))[0].n, 0);
    assert.equal((await orderRows(st.id)).length, 0);
  });
});

// ------------------------------------------------------------- Meta

// an ad account with a Pixel chosen, and (as the owner would do on the Stores screen) every store of the workspace pointed at it
const withPixel = async (ws, pixel = 'PX123') => {
  const b = await h.makeMetaBasics(ws.org, ws.owner.id);
  if (pixel) {
    await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', [pixel, b.acct]);
    await q('UPDATE store_connections SET meta_ad_account_id = ?, meta_pixel_id = ? WHERE organization_id = ?', [b.acct, pixel, ws.org]);
  }
  return b;
};
// every test here counts what was sent, so orders left over from earlier tests must not be picked up
beforeEach(async () => { await q("UPDATE store_orders SET meta_status = 'skipped' WHERE meta_status IN ('pending','waiting')"); });
const sentEvents = () => meta.state.posts.filter((p) => p.url.endsWith('/events'));

describe('reporting purchases to Meta', () => {
  test('a purchase is sent once, to the chosen Pixel, with the order as its event id', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws);
    meta = fake.create(); const o = anOrder();
    await post({ kind: 'order_created', shop: st.shop, order: o });
    const t = await conversions.processDue();
    assert.equal(t.sent, 1);
    const [ev] = sentEvents();
    assert.match(ev.url, /\/v\d+\.\d+\/PX123\/events$/);
    assert.ok(!ev.url.includes('access_token') && !JSON.stringify(ev.params || {}).includes('meta-token'), 'the token is in the body, not the address');
    assert.equal(ev.body.access_token, 'meta-token');
    const e = ev.body.data[0];
    assert.equal(e.event_name, 'Purchase'); assert.equal(e.event_id, `order_${o.externalId}`); assert.equal(e.action_source, 'website');
    assert.equal(e.event_source_url, 'https://shop.example.com/');
    assert.equal(e.event_time, Math.floor(new Date(o.placedAt).getTime() / 1000));
    assert.deepEqual(e.user_data.em, [sha('ravi.k@example.com')]);
    assert.deepEqual(e.user_data.ph, [sha('919876543210')]);
    assert.equal(e.user_data.client_ip_address, '203.0.113.9'); assert.equal(e.user_data.client_user_agent, 'UA/1.0'); assert.match(e.user_data.fbc, /^fb\.1\./);
    assert.deepEqual(e.custom_data, { currency: 'INR', value: 1499, order_id: o.externalId, content_type: 'product', content_ids: ['555'], contents: [{ id: '555', quantity: 2, item_price: 749.5 }], num_items: 2 });
    assert.ok(!JSON.stringify(ev.body).includes('Ravi'), 'nothing readable is sent');
    const [r] = await orderRows(st.id);
    assert.equal(r.meta_status, 'sent'); assert.ok(r.meta_sent_at);
    assert.equal((await conversions.processDue()).processed, 0, 'a second pass sends nothing more');
    assert.equal(sentEvents().length, 1);
  });

  test('the same order is never sent twice, even with two senders at once', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws);
    meta = fake.create();
    for (let i = 0; i < 4; i++) await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    await Promise.all([conversions.processDue(), conversions.processDue(), conversions.processDue()]);
    assert.equal(sentEvents().length, 4);
    assert.equal(new Set(sentEvents().map((p) => p.body.data[0].event_id)).size, 4);
  });

  test('with no ad account or Pixel yet, the order waits, then goes once Meta is ready', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); meta = fake.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    assert.equal((await conversions.processDue()).waiting, 1);
    let [r] = await orderRows(st.id);
    assert.equal(r.meta_status, 'waiting'); assert.match(r.meta_note, /Pixel/); assert.equal(sentEvents().length, 0);
    // account but no pixel chosen: still waiting
    const b = await withPixel(ws, null);
    assert.equal((await conversions.processDue({ now: new Date(Date.now() + 16 * 60000) })).waiting, 1);
    await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', ['PX9', b.acct]);
    assert.equal((await conversions.processDue({ now: new Date(Date.now() + 32 * 60000) })).waiting, 1, 'a Pixel on the account is not a choice for this store');
    await stores.setupMeta(ws.org, ws.owner.id, st.id, { adAccountId: b.acct, pixelId: 'PX9' });
    assert.equal((await conversions.processDue()).sent, 1, 'choosing the Pixel releases the waiting order at once');
    [r] = await orderRows(st.id); assert.equal(r.meta_status, 'sent'); assert.match(sentEvents()[0].url, /PX9\/events/);
  });

  test('an order too old for Meta is held back with a reason, nothing is sent', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws); meta = fake.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder({ placedAt: new Date(Date.now() - 7 * 86400000).toISOString() }) });
    assert.equal((await conversions.processDue()).skipped, 1);
    const [r] = await orderRows(st.id); assert.equal(r.meta_status, 'skipped'); assert.match(r.meta_note, /last 7 days/); assert.equal(sentEvents().length, 0);
  });

  test('a network failure is retried later with the SAME event id; a refusal stops with Meta\'s reason', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws); meta = fake.create();
    const o = anOrder(); await post({ kind: 'order_created', shop: st.shop, order: o });
    meta.state.plan = { at: meta.state.posts.length + 1, mode: 'never-landed' };
    assert.equal((await conversions.processDue()).retry, 1);
    let [r] = await orderRows(st.id);
    assert.equal(r.meta_status, 'pending'); assert.equal(r.meta_attempts, 1); assert.match(r.meta_note, /try again/); assert.ok(new Date(r.meta_next_attempt_at) > new Date());
    assert.equal((await conversions.processDue()).processed, 0, 'waits for the retry time');
    assert.equal((await conversions.processDue({ now: new Date(Date.now() + 2 * 60000) })).sent, 1);
    assert.equal(sentEvents().length, 2);
    assert.equal(sentEvents()[0].body.data[0].event_id, sentEvents()[1].body.data[0].event_id, 'same id so Meta counts it once');
    // a refusal
    const o2 = anOrder(); await post({ kind: 'order_created', shop: st.shop, order: o2 });
    meta.state.plan = { at: meta.state.posts.length + 1, mode: 'rejected', status: 400, code: 100 };
    assert.equal((await conversions.processDue()).failed, 1);
    [r] = (await orderRows(st.id)).filter((x) => x.external_order_id === o2.externalId); assert.equal(r.meta_status, 'failed'); assert.match(r.meta_note, /did not accept this order: Meta rejected/);
  });

  test('an expired Meta login waits for a reconnect instead of failing the order', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws); meta = fake.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    meta.state.plan = { at: meta.state.posts.length + 1, mode: 'rejected', status: 400, code: 190 };
    assert.equal((await conversions.processDue()).waiting, 1);
    const [r] = await orderRows(st.id); assert.equal(r.meta_status, 'waiting'); assert.match(r.meta_note, /reconnect Meta/);
  });

  test('after many failed tries it gives up with a message', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws); meta = fake.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    let now = new Date();
    for (let i = 0; i < 12; i++) {
      meta.state.plan = { at: meta.state.posts.length + 1, mode: 'never-landed' };
      now = new Date(now.getTime() + 13 * 3600 * 1000 / 12 * 12); // always past the retry time
      await conversions.processDue({ now: new Date(Math.min(now.getTime(), Date.now() + 5 * 86400000)) });
    }
    const [r] = await orderRows(st.id);
    assert.equal(r.meta_status, 'failed'); assert.equal(r.meta_attempts, 8);
  });

  test('switching sending off holds orders; switching it on sends them; disconnecting drops what is waiting', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withPixel(ws); meta = fake.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    const viewer = await ws.withRole('viewer');
    const url = `/organizations/${ws.org}/stores/${st.id}/sending`;
    assert.equal((await srv.call('PATCH', url, { token: viewer.token, body: { sendToMeta: false } })).status, 403);
    assert.equal((await srv.call('PATCH', url, { token: ws.owner.token, body: { sendToMeta: 'maybe' } })).status, 422);
    assert.equal((await srv.call('PATCH', url, { token: ws.owner.token, body: { sendToMeta: false } })).json.data.connection.sendToMeta, false);
    assert.equal((await conversions.processDue()).processed, 0); assert.equal(sentEvents().length, 0);
    assert.match((await q('SELECT meta_note n FROM store_orders WHERE store_connection_id = ?', [st.id]))[0].n, /switched off before this order was sent/, 'the waiting order is held back, not kept waiting');
    // on again: the owner must confirm, it is recorded, and it covers new orders only
    assert.equal((await srv.call('PATCH', url, { token: ws.owner.token, body: { sendToMeta: true } })).status, 422);
    assert.equal((await srv.call('PATCH', url, { token: ws.owner.token, body: { sendToMeta: true, confirmed: false } })).status, 422);
    const on = await srv.call('PATCH', url, { token: ws.owner.token, body: { sendToMeta: true, confirmed: true } });
    assert.equal(on.json.data.connection.sendToMeta, true); assert.ok(on.json.data.connection.consent.meta.at); assert.equal(on.json.data.connection.consent.meta.byUserId, ws.owner.id);
    assert.equal((await conversions.processDue()).sent, 0, 'the order from while it was off is not sent');
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    assert.equal((await conversions.processDue()).sent, 1);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/stores/${st.id}`, { token: viewer.token })).status, 403);
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/stores/${st.id}`, { token: ws.owner.token })).status, 200);
    assert.equal((await conversions.processDue()).processed, 0);
    const [c] = await q('SELECT status, access_token FROM store_connections WHERE id = ?', [st.id]);
    assert.equal(c.status, 'revoked'); assert.equal(decrypt(c.access_token), 'revoked');
  });

  test('one business\'s purchases only ever use that business\'s Pixel', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace(); meta = fake.create({ pixels: ['PIX_A', 'PIX_B'] });
    const sa = await makeStore(a); const sb = await makeStore(b); await withPixel(a, 'PIX_A'); await withPixel(b, 'PIX_B');
    await post({ kind: 'order_created', shop: sa.shop, order: anOrder() }); await post({ kind: 'order_created', shop: sb.shop, order: anOrder() });
    await conversions.processDue();
    assert.deepEqual(sentEvents().map((p) => p.url.split('/').slice(-2)[0]).sort(), ['PIX_A', 'PIX_B']);
  });
});

// ------------------------------------------------------------- the screen's data

describe('the stores list', () => {
  test('shows each store, its order counts, latest orders and whether Meta is ready; never a token', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); meta = fake.create();
    const viewer = await ws.withRole('viewer');
    for (let i = 0; i < 3; i++) await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    let r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: viewer.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.meta, { hasAdAccount: false, hasPixel: false });
    assert.equal(r.json.data.connections.length, 1); assert.equal(r.json.data.connections[0].counts.pending, 3);
    assert.equal(r.json.data.recentOrders.length, 3); assert.ok(r.json.data.providers.some((p) => p.provider === 'shopify'));
    assert.ok(!/access_token|accessToken|refreshToken|fake-token|signals|em"|Ravi/i.test(r.text), 'no token or personal data in the answer');
    await withPixel(ws); await conversions.processDue();
    r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: viewer.token });
    assert.deepEqual(r.json.data.meta, { hasAdAccount: true, hasPixel: true }); assert.equal(r.json.data.connections[0].counts.sent, 3);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/stores`, { token: (await h.makeUser()).token })).status, 404);
    const other = await h.makeWorkspace();
    assert.equal((await srv.call('GET', `/organizations/${other.org}/stores`, { token: other.owner.token })).json.data.connections.length, 0);
    assert.equal((await srv.call('PATCH', `/organizations/${other.org}/stores/${st.id}/sending`, { token: other.owner.token, body: { sendToMeta: false } })).status, 404, 'another business\'s store is not reachable');
  });
});
