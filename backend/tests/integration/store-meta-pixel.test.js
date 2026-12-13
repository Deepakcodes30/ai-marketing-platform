// Each store reports to the Meta ad account and Pixel its owner chose: never "the first account that has a Pixel". The choice is checked before each send, pinned on each order, and
// every Meta call here is stubbed.
const h = require('../helpers/db');
const http = require('../helpers/http');
const fake = require('../helpers/fakeMeta');
const { test, describe, before, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const stores = require('../../src/services/storeConnections.service');
const orders = require('../../src/services/storeOrders.service');
const conversions = require('../../src/services/metaConversions.service');
const { StoreConnection, StoreOrder } = h.models;

let srv; let meta;
before(async () => { srv = await http.start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
afterEach(() => { if (meta) meta.restore(); meta = null; });
beforeEach(() => conversions.clearVerified());

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
// a second (third ...) ad account in the same workspace, with its own token
const addAccount = async (ws, { token = 'token-x', pixel = null, status = 'connected' } = {}) => {
  const id = await h.row('meta_ad_accounts', { organization_id: ws.org, status, currency: 'INR', meta_ad_account_id: `act_${h.unique()}`, access_token: encrypt(token), connected_by_user_id: ws.owner.id, primary_pixel_id: pixel });
  return id;
};
const makeStore = async (ws, vals = {}) => {
  const id = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', send_to_meta: 1, connected_by_user_id: ws.owner.id, ...vals });
  return StoreConnection.findByPk(id);
};
let n = 0;
const anOrder = () => ({ externalId: `${Date.now()}${++n}`, orderNumber: '#1', placedAt: new Date(), total: 500, currency: 'INR', customer: { email: 'a@example.com' }, ip: '203.0.113.9', userAgent: 'UA', items: [], isTest: false, cancelled: false });
const arrive = async (conn) => (await orders.ingest(await StoreConnection.findByPk(conn.id), anOrder())).order;
const events = () => meta.state.posts.filter((p) => p.url.endsWith('/events'));
const row = async (id) => (await q('SELECT * FROM store_orders WHERE id = ?', [id]))[0];
const pixelLookups = () => meta.state.gets.filter((g) => g.url.endsWith('/adspixels')).length;

describe('a workspace with several ad accounts', () => {
  test('purchases go to the account and Pixel the store was pointed at, with that account\'s own token - not the first account', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_FIRST', 'PX_SECOND'] });
    const first = await addAccount(ws, { token: 'token-first', pixel: 'PX_FIRST' });
    const second = await addAccount(ws, { token: 'token-second', pixel: 'PX_SECOND' });
    const conn = await makeStore(ws);
    await stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: second, pixelId: 'PX_SECOND' });
    const o = await arrive(conn);
    assert.equal((await conversions.processDue()).sent, 1);
    assert.match(events()[0].url, /\/PX_SECOND\/events$/); assert.equal(events()[0].body.access_token, 'token-second');
    const r = await row(o.id); assert.equal(r.meta_pixel_id, 'PX_SECOND'); assert.equal(r.meta_ad_account_id, second);
    assert.notEqual(first, second);
  });

  test('a store nobody set up sends nothing - even though accounts with Pixels exist - and says what to do', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_A', 'PX_B'] });
    await addAccount(ws, { pixel: 'PX_A' }); await addAccount(ws, { pixel: 'PX_B' });
    const conn = await makeStore(ws); const o = await arrive(conn);
    assert.equal((await conversions.processDue()).waiting, 1);
    const r = await row(o.id); assert.equal(r.meta_status, 'waiting'); assert.match(r.meta_note, /Choose which Meta ad account and Pixel/); assert.equal(r.meta_pixel_id, null);
    assert.equal(events().length, 0);
  });

  test('changing the store\'s choice later does not move orders already pinned; new orders follow the new choice', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_ONE', 'PX_TWO'] });
    const a1 = await addAccount(ws, { token: 'tok1' }); const a2 = await addAccount(ws, { token: 'tok2' });
    const conn = await makeStore(ws);
    await stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a1, pixelId: 'PX_ONE' });
    const early = await arrive(conn);                       // pinned to ONE on arrival, not sent yet
    await stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a2, pixelId: 'PX_TWO' });
    const late = await arrive(conn);
    await conversions.processDue();
    const byId = Object.fromEntries(events().map((e) => [e.body.data[0].event_id, e]));
    assert.match(byId[`order_${(await row(early.id)).external_order_id}`].url, /PX_ONE\/events/);
    assert.match(byId[`order_${(await row(late.id)).external_order_id}`].url, /PX_TWO\/events/);
    assert.equal(byId[`order_${(await row(early.id)).external_order_id}`].body.access_token, 'tok1');
  });

  test('an order that arrived before any choice follows the choice once made, and is pinned to it from then on', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_ONE', 'PX_TWO'] });
    const a1 = await addAccount(ws); const a2 = await addAccount(ws);
    const conn = await makeStore(ws); const o = await arrive(conn);
    assert.equal((await conversions.processDue()).waiting, 1);
    await stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a2, pixelId: 'PX_TWO' });
    assert.equal((await conversions.processDue()).sent, 1);
    assert.equal((await row(o.id)).meta_ad_account_id, a2); assert.ok(a1 !== a2);
  });
});

describe('the Pixel is checked before sending', () => {
  test('a Pixel that is no longer on the account: the order waits with that reason and nothing goes out', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_OTHER'] });
    const a = await addAccount(ws);
    const conn = await makeStore(ws, { meta_ad_account_id: a, meta_pixel_id: 'PX_GONE' });
    const o = await arrive(conn);
    assert.equal((await conversions.processDue()).waiting, 1);
    assert.equal(events().length, 0); assert.match((await row(o.id)).meta_note, /no longer available/);
  });

  test('Meta cannot be asked: the order waits and is not failed', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixelsFail: true });
    const a = await addAccount(ws); const conn = await makeStore(ws, { meta_ad_account_id: a, meta_pixel_id: 'PX123' });
    const o = await arrive(conn);
    assert.equal((await conversions.processDue()).waiting, 1);
    const r = await row(o.id); assert.equal(r.meta_status, 'waiting'); assert.match(r.meta_note, /Could not reach Meta/); assert.equal(events().length, 0);
  });

  test('a burst of orders asks Meta for the Pixel list once', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX123'] });
    const a = await addAccount(ws); const conn = await makeStore(ws, { meta_ad_account_id: a, meta_pixel_id: 'PX123' });
    for (let i = 0; i < 5; i++) await arrive(conn);
    assert.equal((await conversions.processDue()).sent, 5);
    assert.equal(pixelLookups(), 1);
  });

  test('the chosen ad account was disconnected: orders wait, and another business\'s account can never be used', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX123'] });
    const mine = await addAccount(ws, { status: 'revoked' }); const theirs = await addAccount(other, { token: 'their-token' });
    const c1 = await makeStore(ws, { meta_ad_account_id: mine, meta_pixel_id: 'PX123' }); const o1 = await arrive(c1);
    const c2 = await makeStore(ws, { meta_ad_account_id: theirs, meta_pixel_id: 'PX123' }); const o2 = await arrive(c2);
    assert.equal((await conversions.processDue()).waiting, 2);
    assert.match((await row(o1.id)).meta_note, /not connected/); assert.match((await row(o2.id)).meta_note, /not connected/);
    assert.equal(events().length, 0);
  });
});

describe('choosing the account and Pixel (screen and endpoint)', () => {
  test('only a Pixel Meta lists for that account is accepted; another business\'s account is not found; Meta down says so', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace(); meta = fake.create({ pixels: ['PX_OK'] });
    const a = await addAccount(ws); const theirs = await addAccount(other); const conn = await makeStore(ws);
    await assert.rejects(() => stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a, pixelId: 'PX_NOPE' }), (e) => e.statusCode === 400 && /does not belong/.test(e.message));
    await assert.rejects(() => stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: theirs, pixelId: 'PX_OK' }), (e) => e.statusCode === 404);
    meta.state.pixelsFail = true; console.error = () => {};
    await assert.rejects(() => stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a, pixelId: 'PX_OK' }), (e) => e.statusCode === 502);
    assert.equal((await StoreConnection.findByPk(conn.id)).metaPixelId, null, 'nothing was saved by the failed tries');
    meta.state.pixelsFail = false;
    const p = await stores.setupMeta(ws.org, ws.owner.id, conn.id, { adAccountId: a, pixelId: 'PX_OK' });
    assert.deepEqual(p.meta, { adAccountId: a, pixelId: 'PX_OK', pixelName: 'Pixel PX_OK' });
  });

  test('the HTTP endpoint: editors can choose, viewers cannot, other workspaces get 404, a bad Pixel id is refused', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create({ pixels: ['12345678'] });
    const a = await addAccount(ws); const conn = await makeStore(ws); const other = await h.makeWorkspace();
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor');
    const url = `/organizations/${ws.org}/stores/${conn.id}/meta-setup`;
    const body = { adAccountId: a, pixelId: '12345678' };
    assert.equal((await srv.call('POST', url, { body })).status, 401);
    assert.equal((await srv.call('POST', url, { token: viewer.token, body })).status, 403);
    assert.equal((await srv.call('POST', url, { token: other.owner.token, body })).status, 404);
    assert.equal((await srv.call('POST', url, { token: editor.token, body: { adAccountId: a, pixelId: 'abc; DROP' } })).status, 422);
    assert.equal((await srv.call('POST', url, { token: editor.token, body: { pixelId: '12345678' } })).status, 422);
    const ok = await srv.call('POST', url, { token: editor.token, body });
    assert.equal(ok.status, 200); assert.equal(ok.json.data.connection.meta.pixelId, '12345678');
  });

  test('the stores list shows Meta as ready only for a store with a choice whose account is still connected, and lists the accounts to choose from', async () => {
    const ws = await h.makeWorkspace(); meta = fake.create();
    const a = await addAccount(ws, { pixel: 'PX123' }); const set = await makeStore(ws, { meta_ad_account_id: a, meta_pixel_id: 'PX123' }); const unset = await makeStore(ws);
    let r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: ws.owner.token });
    const by = (id) => r.json.data.connections.find((c) => c.id === id);
    assert.equal(by(set.id).meta.ready, true); assert.equal(by(unset.id).meta.ready, false);
    assert.deepEqual(r.json.data.metaAccounts.map((x) => x.id), [a]);
    await q("UPDATE meta_ad_accounts SET status = 'revoked' WHERE id = ?", [a]);
    r = await srv.call('GET', `/organizations/${ws.org}/stores`, { token: ws.owner.token });
    assert.equal(by(set.id).meta.ready, false, 'the account is gone, so it is not ready');
  });
});
