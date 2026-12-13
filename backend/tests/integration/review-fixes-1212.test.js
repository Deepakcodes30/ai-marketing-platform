// Fixes from the review of the day's ads work: an unsafe product link is never proposed for a carousel card, a store that moves to another workspace brings nothing of the old
// one, and "no catalog found" is never remembered.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');
const catalogs = require('../../src/services/metaCatalog.service');
const stores = require('../../src/services/storeConnections.service');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { Carousel, CampaignDraftAd, CampaignDraftAdSet, StoreOrder } = h.models;

let meta;
afterEach(() => { if (meta) meta.restore(); meta = null; catalogs.clearCache(); });
after(async () => { await h.sequelize.close(); });
const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];

describe('a product link from imported website data is checked like one a person types', () => {
  test('an unsafe or unusable product page is never put on a card; a good one still is', async () => {
    const ws = await h.makeWorkspace({ website: 'https://brand.example.com' });
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 1 });
    await h.row('products', { organization_id: ws.org, name: 'Commuter Backpack', url: 'javascript:alert(1)' });
    await h.row('products', { organization_id: ws.org, name: 'Weekend Duffel Bag', url: 'https://brand.example.com/products/duffel' });
    await h.row('products', { organization_id: ws.org, name: 'Gym Water Bottle', url: 'http://localhost/products/bottle' });
    const car = await Carousel.create({ organizationId: ws.org, topic: 't', coverHeadline: 'x', coverImageUrl: 'https://img.example.test/cover.png', cta: 'x', engineVersion: 2, status: 'completed', plan: {},
      slides: [{ heading: 'Commuter Backpack', body: '', imageUrl: 'https://i.example.test/1.png' }, { heading: 'Weekend Duffel Bag', body: '', imageUrl: 'https://i.example.test/2.png' }, { heading: 'Gym Water Bottle', body: '', imageUrl: 'https://i.example.test/3.png' }] });
    const ad = await CampaignDraftAd.findOne({ include: [{ model: CampaignDraftAdSet, as: 'adSet', where: { campaignDraftId: draft } }] });
    await b.updateDraftAdCreative(ws.org, ws.owner.id, ad.id, { creativeSourceType: 'carousel', creativeSourceId: car.id });
    const saved = (await CampaignDraftAd.findByPk(ad.id)).cardLinks;
    assert.equal(saved[0], null); assert.equal(saved[2], null);
    assert.equal(saved[1].url, 'https://brand.example.com/products/duffel');
  });
});

describe('a store that moves to another workspace', () => {
  test('brings nothing of the previous one: no orders, no link to its Google Ads account, default choices', async () => {
    const old = await h.makeWorkspace(); const next = await h.makeWorkspace();
    const shop = `s${h.unique()}.fake-shop.test`;
    const acct = await h.row('google_ad_accounts', { organization_id: old.org, connected_by_user_id: old.owner.id, status: 'connected', google_customer_id: '1112223333', refresh_token: encrypt('r'), currency_code: 'INR' });
    const conn = await h.row('store_connections', { organization_id: old.org, provider: 'fake', shop_domain: shop, access_token: encrypt('t'), status: 'revoked', send_to_meta: 1, send_to_google: 1, meta_consent_at: new Date(), google_consent_at: new Date(), connected_by_user_id: old.owner.id,
      google_ad_account_id: acct, google_conversion_action: 'customers/1112223333/conversionActions/9', google_action_name: 'Store sales', google_action_primary: 1, meta_ad_account_id: 424242, meta_pixel_id: 'OLD_PIXEL', meta_pixel_name: 'Old' });
    await StoreOrder.create({ organizationId: old.org, storeConnectionId: conn, externalOrderId: '1', total: 10, currency: 'INR', placedAt: new Date(), signals: {}, metaEventId: 'order_1' });
    const url = await stores.buildConnectUrl(next.org, next.owner.id, 'fake', shop);
    await stores.handleCallback('fake', { state: new URL(url).searchParams.get('state'), shop, sig: 'ok' });
    const [c] = await q('SELECT * FROM store_connections WHERE id = ?', [conn]);
    assert.equal(c.organization_id, next.org); assert.equal(c.status, 'connected');
    assert.equal(c.google_ad_account_id, null); assert.equal(c.google_conversion_action, null); assert.equal(c.google_action_name, null);
    assert.equal(c.send_to_meta, 0, 'reporting is off again until the new workspace\'s owner turns it on'); assert.equal(c.send_to_google, 0); assert.equal(c.meta_consent_at, null); assert.equal(c.google_consent_at, null, 'the old workspace\'s confirmation does not carry over');
    assert.equal(c.meta_ad_account_id, null); assert.equal(c.meta_pixel_id, null); assert.equal(c.meta_pixel_name, null, 'no Meta account or Pixel of the old workspace is kept');
    assert.equal((await q('SELECT COUNT(*) n FROM store_orders WHERE store_connection_id = ?', [conn]))[0].n, 0);
  });
  test('the same workspace reconnecting keeps its own history and choices', async () => {
    const ws = await h.makeWorkspace(); const shop = `s${h.unique()}.fake-shop.test`;
    const conn = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: shop, access_token: encrypt('t'), status: 'revoked', send_to_meta: 0, connected_by_user_id: ws.owner.id });
    await StoreOrder.create({ organizationId: ws.org, storeConnectionId: conn, externalOrderId: '1', total: 10, currency: 'INR', placedAt: new Date(), signals: {}, metaEventId: 'order_1' });
    const url = await stores.buildConnectUrl(ws.org, ws.owner.id, 'fake', shop);
    await stores.handleCallback('fake', { state: new URL(url).searchParams.get('state'), shop, sig: 'ok' });
    const [c] = await q('SELECT * FROM store_connections WHERE id = ?', [conn]);
    assert.equal(c.status, 'connected'); assert.equal(c.send_to_meta, 0);
    assert.equal((await q('SELECT COUNT(*) n FROM store_orders WHERE store_connection_id = ?', [conn]))[0].n, 1);
  });
});

describe('"no product catalog found" is never remembered', () => {
  test('a catalog connected a moment later is seen on the next look', async () => {
    const acct = { id: 987654, metaAdAccountId: 'act_987654' };
    meta = fake.create({ catalogs: null });
    assert.deepEqual(await catalogs.list(acct, 't'), []);
    meta.state.catalogs = [{ id: 'cat1', name: 'Shop', vertical: 'commerce', sets: [{ id: 's1', name: 'All products', count: 4 }] }];
    assert.equal((await catalogs.list(acct, 't')).length, 1);
  });
  test('a person asking again always gets a fresh answer; the platform may reuse a recent one', async () => {
    const acct = { id: 987655, metaAdAccountId: 'act_987655' };
    meta = fake.create({ catalogs: [{ id: 'cat1', name: 'Shop', vertical: 'commerce', sets: [{ id: 's1', name: 'All products', count: 4 }] }] });
    await catalogs.list(acct, 't'); const reads = () => meta.state.gets.length;
    const before = reads(); await catalogs.list(acct, 't'); assert.equal(reads(), before, 'reused');
    await catalogs.list(acct, 't', { fresh: true }); assert.ok(reads() > before, 'fresh asks Meta again');
  });
});

describe('the personal details of an order are not kept for ever', () => {
  const orders = require('../../src/services/storeOrders.service');
  const mk = async (ws, conn, vals = {}) => StoreOrder.create({ organizationId: ws.org, storeConnectionId: conn, externalOrderId: String(h.unique()), total: 10, currency: 'INR', placedAt: new Date(), metaEventId: `order_${h.unique()}`,
    signals: { ip: '203.0.113.9', userAgent: 'UA', userData: { em: 'abc' }, pageUrl: 'https://shop.example.com/' }, metaStatus: 'sent', googleStatus: 'skipped', ...vals });
  test('old, settled orders lose their details and keep their history; recent and unsettled ones are untouched', async () => {
    const ws = await h.makeWorkspace();
    const conn = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: ws.owner.id });
    const old = await mk(ws, conn, { placedAt: new Date(Date.now() - 40 * 86400000) });
    const oldWaiting = await mk(ws, conn, { placedAt: new Date(Date.now() - 40 * 86400000), metaStatus: 'waiting' });
    const recent = await mk(ws, conn);
    assert.ok((await orders.scrubSignals()) >= 1);
    const get = async (o) => (await StoreOrder.findByPk(o.id));
    assert.deepEqual((await get(old)).signals, { pageUrl: 'https://shop.example.com/' }, 'only the shop address is kept'); assert.equal(Number((await get(old)).total), 10); assert.equal((await get(old)).metaStatus, 'sent');
    assert.equal((await get(oldWaiting)).signals.ip, '203.0.113.9', 'still to be reported');
    assert.equal((await get(recent)).signals.ip, '203.0.113.9', 'too recent');
    const again = await orders.scrubSignals(); assert.equal(again, 0, 'nothing left to erase');
  });
  test('disconnecting a store erases the details of everything that can no longer be reported', async () => {
    const ws = await h.makeWorkspace();
    const conn = await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: ws.owner.id });
    const waiting = await mk(ws, conn, { metaStatus: 'pending', googleStatus: 'pending' });
    const other = await h.makeWorkspace();
    const otherConn = await h.row('store_connections', { organization_id: other.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: other.owner.id });
    const theirs = await mk(other, otherConn);
    await stores.disconnect(ws.org, ws.owner.id, conn);
    const w = await StoreOrder.findByPk(waiting.id);
    assert.deepEqual(w.signals, { pageUrl: 'https://shop.example.com/' }); assert.equal(w.metaStatus, 'skipped');
    assert.equal((await StoreOrder.findByPk(theirs.id)).signals.ip, '203.0.113.9', 'another workspace is not touched');
  });
});
