const h = require('../helpers/db');
const { start } = require('../helpers/http');
const fakeGoogle = require('../helpers/fakeGoogle');
const fakeMeta = require('../helpers/fakeMeta');
const { test, describe, before, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const hash = require('../../src/utils/conversionHash.util');
const fakeStore = require('../../src/services/stores/fake.provider');
const stores = require('../../src/services/storeConnections.service');
const google = require('../../src/services/googleConversions.service');
const meta = require('../../src/services/metaConversions.service');

let srv; let g; let m;
before(async () => { srv = await start(); });
afterEach(() => { if (g) g.restore(); if (m) m.restore(); g = null; m = null; });
after(async () => { await srv.close(); await h.sequelize.close(); });
// each test counts what was sent, so sales left over from earlier tests must not be picked up
beforeEach(async () => { await q("UPDATE store_orders SET google_status = 'skipped', meta_status = 'skipped' WHERE google_status IN ('pending','waiting') OR meta_status IN ('pending','waiting')"); });

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const GCLID = 'Cj0KCQiAabcdefghijklmnop';
const anOrder = (over = {}) => ({
  externalId: String(Math.floor(Math.random() * 1e12)), orderNumber: '#2001', placedAt: new Date().toISOString(), total: 1499, currency: 'INR',
  customer: { id: 77, email: 'Ravi.K+shop@Gmail.com', phone: '+919876543210', firstName: 'Ravi', lastName: 'Kumar', city: 'Pune', state: 'MH', zip: '411001', country: 'IN' },
  ip: '203.0.113.9', userAgent: 'UA/1.0', landingUrl: `/?utm_source=google&gclid=${GCLID}`, pageUrl: 'https://shop.example.com/', items: [{ id: '555', quantity: 2, price: 749.5 }], isTest: false, cancelled: false, ...over,
});
const post = (body) => { const raw = JSON.stringify(body); return srv.call('POST', '/stores/webhooks/fake', { raw, headers: { 'content-type': 'application/json', 'x-fake-signature': fakeStore.signWebhook(Buffer.from(raw)) } }); };
const makeStore = async (ws, vals = {}) => {
  const shop = `s${h.unique()}.fake-shop.test`;
  const id = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: shop, access_token: encrypt('t'), status: 'connected', send_to_meta: 1, send_to_google: 1, connected_by_user_id: ws.owner.id, ...vals });
  return { id, shop };
};
const withGoogle = async (ws, vals = {}) => h.row('google_ad_accounts', { organization_id: ws.org, google_customer_id: '1234567890', name: 'G Acct', refresh_token: encrypt('rt'), connected_by_user_id: ws.owner.id, status: 'connected', ...vals });
const orderRows = (id) => q('SELECT * FROM store_orders WHERE store_connection_id = ? ORDER BY id', [id]);
const setup = (ws, st, body = {}, token) => srv.call('POST', `/organizations/${ws.org}/stores/${st.id}/google-setup`, { token: token || ws.owner.token, body });
const conn = async (id) => (await q('SELECT * FROM store_connections WHERE id = ?', [id]))[0];

describe('Google click ids and details', () => {
  test('Google tidies an email its own way (Gmail dots and +tags go) and wants the phone with a +', () => {
    assert.equal(hash.normalize.googleEmail(' Ravi.K+shop@Gmail.COM '), 'ravik@gmail.com');
    assert.equal(hash.normalize.googleEmail('A.B@googlemail.com'), 'ab@gmail.com');
    assert.equal(hash.normalize.googleEmail('a.b+x@example.com'), 'a.b+x@example.com', 'only Gmail is special');
    assert.equal(hash.normalize.googleEmail('nope'), null);
    assert.equal(hash.normalize.googlePhone('+91 98765-43210'), '+919876543210');
    assert.equal(hash.normalize.googlePhone('98765 43210'), null);
    assert.deepEqual(hash.googleUserData({ email: 'Ravi.K+shop@Gmail.com', phone: '+919876543210' }), { hashedEmail: sha('ravik@gmail.com'), hashedPhoneNumber: sha('+919876543210') });
    assert.deepEqual(hash.googleUserData({}), {});
  });
  test('the click id is read from the landing page; gclid wins, then wbraid, then gbraid; junk is ignored', () => {
    assert.deepEqual(hash.googleClickFromUrl(`/?gbraid=GBRAIDabcdefghij&gclid=${GCLID}`), { type: 'gclid', value: GCLID });
    assert.equal(hash.googleClickFromUrl('/?gbraid=GBRAIDabcdefghij&wbraid=WBRAIDabcdefghij').type, 'wbraid');
    assert.equal(hash.googleClickFromUrl('/?gbraid=GBRAIDabcdefghij').type, 'gbraid');
    for (const bad of ['/', '/?gclid=short', '/?gclid=<script>alert(1)</script>', null, undefined, '/?utm_source=google']) assert.equal(hash.googleClickFromUrl(bad), null, String(bad));
  });
});

describe('Google status when an order arrives', () => {
  test('an order with a Google click waits to be sent; one without says why it never will', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws);
    const a = anOrder(); const b = anOrder({ landingUrl: '/?utm_source=newsletter' }); const c = anOrder({ landingUrl: null });
    for (const o of [a, b, c]) await post({ kind: 'order_created', shop: st.shop, order: o });
    const rows = await orderRows(st.id); const by = (o) => rows.find((r) => r.external_order_id === o.externalId);
    assert.equal(by(a).google_status, 'pending');
    for (const o of [b, c]) { assert.equal(by(o).google_status, 'skipped'); assert.match(by(o).google_note, /No Google ad click/); }
    const sig = typeof by(a).signals === 'string' ? JSON.parse(by(a).signals) : by(a).signals;
    assert.deepEqual(sig.googleClick, { type: 'gclid', value: GCLID });
    assert.equal(sig.googleUser.hashedEmail, sha('ravik@gmail.com'));
    for (const secret of ['Ravi', 'gmail', 'Kumar', '9876543210']) assert.ok(!JSON.stringify(by(a)).includes(secret), `${secret} must not be stored readable`);
  });
  test('a store with Google sending off holds the order with a reason', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws, { send_to_google: 0 });
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    const [r] = await orderRows(st.id); assert.equal(r.google_status, 'skipped'); assert.match(r.google_note, /switched off/); assert.equal(r.meta_status, 'pending', 'Meta is unaffected');
  });
});

describe('setting up Google reporting for a store', () => {
  test('only the owner can; a workspace with no Google account is told what to do', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const admin = await ws.withRole('admin'); const viewer = await ws.withRole('viewer');
    assert.equal((await setup(ws, st, {}, admin.token)).status, 403); assert.equal((await setup(ws, st, {}, viewer.token)).status, 403);
    assert.equal((await setup(ws, st, {}, (await h.makeUser()).token)).status, 404);
    g = fakeGoogle.create();
    const r = await setup(ws, st); assert.equal(r.status, 400); assert.match(r.json.error.message, /Connect a Google Ads account/);
    assert.equal(g.account.count('conversionActions'), 0);
  });

  test('it creates one upload conversion action, keeps it secondary, and remembers it on the store', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); const acct = await withGoogle(ws); g = fakeGoogle.create();
    const r = await setup(ws, st);
    assert.equal(r.status, 200); assert.equal(r.json.data.created, true); assert.equal(r.json.data.primary, false); assert.equal(r.json.data.actionName, google.ACTION_NAME);
    const [made] = g.account.objects.filter((o) => o.path === 'conversionActions');
    assert.deepEqual(g.account.mutations.find((x) => x.path === 'conversionActions').ops[0], { name: google.ACTION_NAME, category: 'PURCHASE', type: 'UPLOAD_CLICKS', status: 'ENABLED', countingType: 'MANY_PER_CLICK' });
    assert.deepEqual(g.state.actionUpdates, [{ resourceName: made.resourceName, primaryForGoal: false }], 'secondary, so it cannot double-count with a Google tag');
    const c = await conn(st.id);
    assert.equal(c.google_conversion_action, made.resourceName); assert.equal(c.google_ad_account_id, acct); assert.equal(c.google_action_primary, 0);
    assert.equal(r.json.data.connection.google.ready, true);
  });

  test('running it again reuses the same action; asking for primary changes only that', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create();
    await setup(ws, st); const again = await setup(ws, st);
    assert.equal(again.json.data.created, false); assert.equal(g.account.count('conversionActions'), 1);
    const p = await setup(ws, st, { makePrimary: true });
    assert.equal(p.json.data.primary, true); assert.equal(g.state.actionUpdates.at(-1).primaryForGoal, true); assert.equal((await conn(st.id)).google_action_primary, 1);
    assert.equal(g.account.count('conversionActions'), 1);
  });

  test('a second store with the same name is not confused; a name Google remembers from a removed action gets a fresh one', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create();
    g.state.existingActions.push({ id: '9', resourceName: 'customers/1234567890/conversionActions/9', name: google.ACTION_NAME, category: 'PURCHASE', type: 'WEBPAGE' });
    const r = await setup(ws, st); assert.equal(r.json.data.actionName, `${google.ACTION_NAME} (2)`, 'a website action with our name is left alone');
    const ws2 = await h.makeWorkspace(); const st2 = await makeStore(ws2); await withGoogle(ws2);
    g.state.usedNames.add(`${google.ACTION_NAME} (3)`);
    g.state.existingActions.push({ id: '10', resourceName: 'customers/1234567890/conversionActions/10', name: `${google.ACTION_NAME} (2)`, category: 'PURCHASE', type: 'WEBPAGE' });
    const r2 = await setup(ws2, st2); assert.match(r2.json.data.actionName, /^AI Marketing - Store purchases (\(3\)|[a-z0-9]{1,6})$/);
  });

  test('conversion tracking owned by a manager account is refused in words; a Google failure is explained and saves nothing', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create();
    g.state.conversionCustomer = 'customers/5550001111';
    let r = await setup(ws, st); assert.equal(r.status, 400); assert.match(r.json.error.message, /manager/i); assert.equal(g.account.count('conversionActions'), 0);
    g.state.conversionCustomer = null; g.state.conversionMutateFails = true;
    r = await setup(ws, st); assert.equal(r.status, 502); assert.match(r.json.error.message, /would not create the conversion action/);
    assert.equal((await conn(st.id)).google_conversion_action, null);
  });
});

const ready = async (ws, st, acctVals = {}) => { await withGoogle(ws, acctVals); const r = await setup(ws, st); assert.equal(r.status, 200); };

describe('the primary / secondary setting is what Google says, not what we meant', () => {
  const axios = require('axios');
  test('Google refuses the change to secondary: nothing is turned on, nothing is saved as "secondary", and the reason is plain', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create(); g.state.primaryUpdateFails = true; console.error = () => {};
    const r = await setup(ws, st);
    assert.equal(r.status, 502); assert.match(r.json.error.message, /would not set the conversion action to secondary/);
    const c = await conn(st.id);
    assert.equal(c.google_conversion_action, null, 'sending stays off'); assert.equal(c.google_action_primary, null);
    // an order meanwhile is not sent anywhere
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    assert.equal((await google.processDue()).sent, 0); assert.equal(g.state.uploads.length, 0);
  });

  test('Google says yes but the readback still shows primary: refused the same way (a quiet mismatch is caught)', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create(); g.state.primaryUpdateIgnored = true;
    const r = await setup(ws, st);
    assert.equal(r.status, 502); assert.equal((await conn(st.id)).google_conversion_action, null);
  });

  test('after the failure, trying again once Google allows it reuses the same action and finishes the setup as secondary', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create(); g.state.primaryUpdateFails = true; console.error = () => {};
    assert.equal((await setup(ws, st)).status, 502);
    g.state.primaryUpdateFails = false;
    const ok = await setup(ws, st);
    assert.equal(ok.status, 200); assert.equal(ok.json.data.primary, false); assert.equal(g.account.count('conversionActions'), 1, 'no second action was made');
    assert.equal((await conn(st.id)).google_action_primary, 0);
  });

  test('asking for primary on an existing secondary action, when Google refuses: the saved state stays secondary and the screen is told the truth', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create();
    assert.equal((await setup(ws, st)).status, 200);
    g.state.primaryUpdateFails = true; console.error = () => {};
    const r = await setup(ws, st, { makePrimary: true });
    assert.equal(r.status, 502); assert.match(r.json.error.message, /did not make the conversion action primary/);
    assert.equal((await conn(st.id)).google_action_primary, 0, 'still secondary, as Google says');
  });

  test('the readback itself fails: not confirmed, nothing turned on', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); await withGoogle(ws); g = fakeGoogle.create(); console.error = () => {};
    const real = g.state.failFor; let reads = 0;
    g.state.failFor = new Set(); const orig = axios.post;
    axios.post = async (url, ...rest) => { if (/googleAds:search$/.test(String(url)) && ++reads >= 3) { const e = new Error('Google unavailable'); e.response = { status: 503, data: {} }; throw e; } return orig(url, ...rest); };
    try { const r = await setup(ws, st); assert.equal(r.status, 502); assert.match(r.json.error.message, /Couldn't confirm/); assert.equal((await conn(st.id)).google_conversion_action, null); } finally { axios.post = orig; g.state.failFor = real; }
  });
});

describe('sending sales to Google', () => {
  test('a sale with a click id is uploaded once, with the order number as its transaction id', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st); const o = anOrder();
    await post({ kind: 'order_created', shop: st.shop, order: o });
    const t = await google.processDue(); assert.equal(t.sent, 1);
    const [u] = g.state.uploads;
    assert.equal(u.customerId, '1234567890'); assert.equal(u.body.partialFailure, true); assert.equal(u.body.conversions.length, 1);
    const cv = u.body.conversions[0]; const action = (await conn(st.id)).google_conversion_action;
    assert.equal(cv.gclid, GCLID); assert.equal(cv.conversionAction, action); assert.equal(cv.orderId, o.externalId); assert.equal(cv.conversionValue, 1499); assert.equal(cv.currencyCode, 'INR');
    assert.match(cv.conversionDateTime, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00:00$/);
    assert.equal(new Date(cv.conversionDateTime.replace(' ', 'T')).getTime(), Math.floor(new Date(o.placedAt).getTime() / 1000) * 1000);
    assert.deepEqual(cv.userIdentifiers, [{ userIdentifierSource: 'FIRST_PARTY', hashedEmail: sha('ravik@gmail.com') }, { userIdentifierSource: 'FIRST_PARTY', hashedPhoneNumber: sha('+919876543210') }]);
    assert.ok(!JSON.stringify(u.body).includes('Ravi'), 'nothing readable is sent');
    const [r] = await orderRows(st.id); assert.equal(r.google_status, 'sent'); assert.ok(r.google_sent_at);
    assert.equal((await google.processDue()).processed, 0); assert.equal(g.state.uploads.length, 1);
  });

  test('a wbraid/gbraid sale is sent without customer details (Google would refuse them)', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder({ landingUrl: '/?wbraid=WBRAIDabcdefghijkl' }) });
    await google.processDue(); const cv = g.state.uploads[0].body.conversions[0];
    assert.equal(cv.wbraid, 'WBRAIDabcdefghijkl'); assert.equal(cv.gclid, undefined); assert.equal(cv.userIdentifiers, undefined);
  });

  test('a manager-reached account sends its manager as the login', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st, { login_customer_id: '9990001111' });
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() }); await google.processDue();
    assert.equal(g.state.uploads[0].headers['login-customer-id'], '9990001111');
  });

  test('Google already has this sale: counted as sent, not an error', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    g.state.uploadPlan.push({ codes: ['DUPLICATE_ORDER_ID'] });
    assert.equal((await google.processDue()).sent, 1);
  });

  test('before setup, or without a Google account, the sale waits; once ready it goes', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create();
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    assert.equal((await google.processDue()).waiting, 1);
    let [r] = await orderRows(st.id); assert.match(r.google_note, /connected Google Ads account/);
    await withGoogle(ws);
    assert.equal((await google.processDue({ now: new Date(Date.now() + 16 * 60000) })).waiting, 1);
    [r] = await orderRows(st.id); assert.match(r.google_note, /set up for this store/);
    assert.equal(g.state.uploads.length, 0);
    await setup(ws, st);
    assert.equal((await google.processDue()).sent, 1, 'setting up lets waiting sales go straight away');
  });

  test('a sale from a click too long ago is held back with the reason', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder({ placedAt: new Date(Date.now() - 91 * 86400000).toISOString() }) });
    assert.equal((await google.processDue()).skipped, 1); const [r] = await orderRows(st.id); assert.match(r.google_note, /90 days/); assert.equal(g.state.uploads.length, 0);
  });

  test('customer details Google is not set up for: the sale is still counted, without them', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    g.state.uploadPlan.push({ codes: ['CUSTOMER_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS'] });
    assert.equal((await google.processDue()).sent, 1);
    assert.equal(g.state.uploads.length, 2); assert.ok(g.state.uploads[0].body.conversions[0].userIdentifiers); assert.equal(g.state.uploads[1].body.conversions[0].userIdentifiers, undefined);
  });

  test('refusals say why in plain words; temporary problems are retried with the SAME transaction id', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    const a = anOrder(); const b = anOrder(); const c = anOrder();
    for (const o of [a, b, c]) await post({ kind: 'order_created', shop: st.shop, order: o });
    g.state.uploadPlan.push({ codes: ['EXPIRED_EVENT'] }, { codes: ['TOO_RECENT_EVENT'] }, 'network');
    const t = await google.processDue(); assert.equal(t.failed, 1); assert.equal(t.retry, 2);
    const rows = await orderRows(st.id); const by = (o) => rows.find((r) => r.external_order_id === o.externalId);
    assert.equal(by(a).google_status, 'failed'); assert.match(by(a).google_note, /more than 90 days ago/);
    assert.equal(by(b).google_status, 'pending'); assert.match(by(b).google_note, /too recent/); assert.equal(by(b).google_attempts, 1);
    assert.equal((await google.processDue()).processed, 0, 'not before the retry time');
    assert.equal((await google.processDue({ now: new Date(Date.now() + 2 * 60000) })).sent, 2);
    const ids = g.state.uploads.map((u) => u.body.conversions[0].orderId);
    assert.deepEqual(ids.slice(3).sort(), [b.externalId, c.externalId].sort(), 'the retries carry the original order numbers');
  });

  test('an HTTP refusal fails with Google\'s own words (secrets removed); a 5xx is retried', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() }); await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    g.state.uploadPlan.push({ http: { status: 400, data: { error: { message: 'The developer token is not valid for ravi@example.com' } } } }, { http: { status: 503, data: {} } });
    const t = await google.processDue(); assert.equal(t.failed, 1); assert.equal(t.retry, 1);
    const note = (await q("SELECT google_note n FROM store_orders WHERE store_connection_id = ? AND google_status = 'failed'", [st.id]))[0].n;
    assert.match(note, /Google did not accept this order: The developer token/); assert.ok(!note.includes('ravi@example.com'));
  });

  test('an expired Google login waits for a reconnect and marks the account', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    g.state.uploadPlan.push({ http: { status: 400, data: { error: 'invalid_grant' } } });
    // an invalid_grant at the token step: make the token exchange itself fail
    const axios = require('axios'); const orig = axios.post;
    axios.post = async (url, ...rest) => { if (String(url).includes('oauth2.googleapis.com/token')) { const e = new Error('bad'); e.response = { status: 400, data: { error: 'invalid_grant' } }; throw e; } return orig(url, ...rest); };
    try { assert.equal((await google.processDue()).waiting, 1); } finally { axios.post = orig; }
    const [r] = await orderRows(st.id); assert.equal(r.google_status, 'waiting'); assert.match(r.google_note, /reconnect Google Ads/);
    assert.equal((await q('SELECT status s FROM google_ad_accounts WHERE organization_id = ?', [ws.org]))[0].s, 'revoked');
  });

  test('after many failed tries it gives up with a message', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    let now = new Date();
    for (let i = 0; i < 10; i++) { g.state.uploadPlan.push('network'); now = new Date(now.getTime() + 13 * 3600 * 1000); await google.processDue({ now: new Date(Math.min(now.getTime(), Date.now() + 80 * 86400000)) }); }
    const [r] = await orderRows(st.id); assert.equal(r.google_status, 'failed'); assert.equal(r.google_attempts, 8); assert.match(r.google_note, /after several tries/);
  });

  test('two senders at once send a sale once', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    for (let i = 0; i < 4; i++) await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    await Promise.all([google.processDue(), google.processDue(), google.processDue()]);
    assert.equal(g.state.uploads.length, 4); assert.equal(new Set(g.state.uploads.map((u) => u.body.conversions[0].orderId)).size, 4);
  });

  test('Meta and Google are independent: one failing does not hold up the other', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); m = fakeMeta.create(); g = fakeGoogle.create(); await ready(ws, st); // (each fake passes on what is not its own)
    const b = await h.makeMetaBasics(ws.org, ws.owner.id); await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', ['PX1', b.acct]);
    await q('UPDATE store_connections SET meta_ad_account_id = ?, meta_pixel_id = ? WHERE id = ?', [b.acct, 'PX1', st.id]);
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() });
    g.state.uploadPlan.push({ codes: ['EXPIRED_EVENT'] });
    assert.equal((await meta.processDue()).sent, 1); assert.equal((await google.processDue()).failed, 1);
    const [r] = await orderRows(st.id); assert.equal(r.meta_status, 'sent'); assert.equal(r.google_status, 'failed');
  });
});

describe('switches, cancellations, and the stores list', () => {
  test('Google sending can be switched off and on (editors only); disconnecting and cancelling hold Google sales too', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); await ready(ws, st);
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor'); const url = `/organizations/${ws.org}/stores/${st.id}/google-sending`;
    assert.equal((await srv.call('PATCH', url, { token: viewer.token, body: { sendToGoogle: false } })).status, 403);
    assert.equal((await srv.call('PATCH', url, { token: editor.token, body: { sendToGoogle: 'x' } })).status, 422);
    const early = anOrder(); await post({ kind: 'order_created', shop: st.shop, order: early });
    assert.equal((await srv.call('PATCH', url, { token: editor.token, body: { sendToGoogle: false } })).json.data.connection.sendToGoogle, false);
    assert.equal((await google.processDue()).processed, 0);
    assert.match((await q('SELECT google_note n FROM store_orders WHERE external_order_id = ?', [early.externalId]))[0].n, /switched off before this order was sent/, 'what was waiting is not reported once sending is off');
    // turning it back on needs the owner's confirmation, and is not retroactive
    assert.equal((await srv.call('PATCH', url, { token: editor.token, body: { sendToGoogle: true } })).status, 422);
    const on = await srv.call('PATCH', url, { token: editor.token, body: { sendToGoogle: true, confirmed: true } });
    assert.equal(on.json.data.connection.sendToGoogle, true); assert.ok(on.json.data.connection.consent.google.at);
    const o1 = anOrder(); const o2 = anOrder();
    await post({ kind: 'order_created', shop: st.shop, order: o1 }); await post({ kind: 'order_created', shop: st.shop, order: o2 });
    await post({ kind: 'order_cancelled', shop: st.shop, externalOrderId: o1.externalId });
    assert.equal((await google.processDue()).sent, 1, 'the cancelled order is not sent, and the one from while sending was off is not either');
    assert.equal(g.state.uploads[0].body.conversions[0].orderId, o2.externalId);
    const o3 = anOrder(); await post({ kind: 'order_created', shop: st.shop, order: o3 });
    await srv.call('DELETE', `/organizations/${ws.org}/stores/${st.id}`, { token: ws.owner.token });
    assert.equal((await google.processDue()).processed, 0);
    assert.match((await q('SELECT google_note n FROM store_orders WHERE external_order_id = ?', [o3.externalId]))[0].n, /disconnected/);
  });

  test('the list shows Google counts, readiness and accounts; never a token or personal data', async () => {
    const ws = await h.makeWorkspace(); const st = await makeStore(ws); g = fakeGoogle.create(); const viewer = await ws.withRole('viewer');
    await post({ kind: 'order_created', shop: st.shop, order: anOrder() }); await post({ kind: 'order_created', shop: st.shop, order: anOrder({ landingUrl: '/' }) });
    let r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: viewer.token });
    assert.deepEqual(r.json.data.googleAccounts, []); assert.equal(r.json.data.connections[0].google.ready, false);
    assert.equal(r.json.data.connections[0].googleCounts.pending, 1); assert.equal(r.json.data.connections[0].googleCounts.skipped, 1);
    await ready(ws, st); await google.processDue();
    r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: viewer.token });
    assert.equal(r.json.data.googleAccounts.length, 1); assert.equal(r.json.data.connections[0].google.ready, true); assert.equal(r.json.data.connections[0].google.primary, false); assert.equal(r.json.data.connections[0].googleCounts.sent, 1);
    assert.ok(r.json.data.recentOrders.every((o) => 'googleStatus' in o));
    assert.ok(!/refresh_token|refreshToken|access_token|Ravi|gmail|hashedEmail|googleClick|signals/i.test(r.text), 'no token, click id or personal data in the answer');
  });
});
