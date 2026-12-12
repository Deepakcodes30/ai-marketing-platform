const h = require('../helpers/db');
const { start } = require('../helpers/http');
const fakeMeta = require('../helpers/fakeMeta');
const { test, describe, before, after, afterEach, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const tracking = require('../../src/services/trackingSites.service');

let srv; let m;
before(async () => { srv = await start(); });
afterEach(() => { if (m) m.restore(); m = null; });
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => tracking.clearCache());

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const reviewMeta = (ws, draftId) => srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draftId}/review`, { token: ws.owner.token });
const reviewGoogle = (ws, draftId) => srv.call('GET', `/organizations/${ws.org}/google-campaign-drafts/${draftId}/review`, { token: ws.owner.token });
const conv = (r) => r.json.data.scorecard.items.filter((i) => i.area === 'conversion');
const statsCalls = () => m.state.gets.filter((g) => /\/stats$/.test(g.url));

// a workspace with a Meta account that has a chosen Pixel, a website, and a Sales draft with two ads
const metaWorld = async ({ objective = 'OUTCOME_SALES', pixel = 'px_100', otherLink = null } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', [pixel, basics.acct]);
  await q("UPDATE organizations SET website = 'https://www.shop.com' WHERE id = ?", [ws.org]);
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 2, vals: { objective } });
  if (otherLink) await q('UPDATE campaign_draft_ads SET destination_url = ? WHERE id = (SELECT id FROM (SELECT MIN(a.id) id FROM campaign_draft_ads a JOIN campaign_draft_ad_sets s ON s.id = a.campaign_draft_ad_set_id WHERE s.campaign_draft_id = ?) t)', [otherLink, draft]);
  return { ws, basics, draft };
};

describe('Meta: the review compares each ad link with where the Pixel really fired', () => {
  test('asks Meta for the Pixel\'s host report for the last days, once, and shows a warning for a link on another site', async () => {
    m = fakeMeta.create({ pixelHosts: { 'www.shop.com': 300, 'checkout.shop.com': 60 } });
    const { ws, draft } = await metaWorld({ otherLink: 'https://partner-store.io/products/bag' });
    const r = await reviewMeta(ws, draft);
    assert.equal(r.status, 200);
    const calls = statsCalls();
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/px_100\/stats$/);
    assert.equal(calls[0].params.aggregation, 'host');
    const span = calls[0].params.end_time - calls[0].params.start_time;
    assert.ok(span > 5 * 86400 && span < 7 * 86400, `the window must be inside Meta's 7 days, was ${span}s`);
    assert.ok(calls[0].params.access_token);
    const w = conv(r).find((i) => i.level === 'warn');
    assert.ok(w, JSON.stringify(conv(r)));
    assert.match(w.title, /partner-store\.io/);
    assert.match(w.detail, /shop\.com/);
    assert.equal(r.json.data.scorecard.counts.block, 0);
  });

  test('the same review again is served from a short memory, not another call to Meta', async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const { ws, draft } = await metaWorld({ otherLink: 'https://partner-store.io/x' });
    await reviewMeta(ws, draft); await reviewMeta(ws, draft);
    assert.equal(statsCalls().length, 1);
    tracking.clearCache();
    await reviewMeta(ws, draft);
    assert.equal(statsCalls().length, 2);
  });

  test('links that are all on the Pixel site pass, with the sites named', async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const { ws, draft } = await metaWorld();
    const r = await reviewMeta(ws, draft);
    const pass = conv(r).find((i) => /where your Pixel was recently active/.test(i.title));
    assert.ok(pass, JSON.stringify(conv(r)));
    assert.match(pass.detail, /shop\.com/);
    assert.ok(!conv(r).some((i) => i.level === 'warn'));
  });

  test('a Pixel with no recent visits is a warning of its own', async () => {
    m = fakeMeta.create({ pixelHosts: null });
    const { ws, draft } = await metaWorld();
    const r = await reviewMeta(ws, draft);
    assert.ok(conv(r).some((i) => i.level === 'warn' && /has not recorded any visits/.test(i.title)), JSON.stringify(conv(r)));
  });

  test("when Meta's report fails the review still opens, says it could not check, and is not blocked by it", async () => {
    m = fakeMeta.create({ statsFails: true });
    const { ws, draft } = await metaWorld({ otherLink: 'https://partner-store.io/x' });
    const r = await reviewMeta(ws, draft);
    assert.equal(r.status, 200);
    assert.ok(conv(r).some((i) => i.level === 'info' && /could not be checked just now/.test(i.title)));
    assert.ok(!conv(r).some((i) => i.level === 'warn'));
    // a failure is not remembered: the next review asks again
    await reviewMeta(ws, draft);
    assert.equal(statsCalls().length, 2);
  });

  test('an objective that does not count purchases never asks Meta for the report', async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const { ws, draft } = await metaWorld({ objective: 'OUTCOME_TRAFFIC', otherLink: 'https://partner-store.io/x' });
    const r = await reviewMeta(ws, draft);
    assert.equal(r.status, 200);
    assert.equal(statsCalls().length, 0);
    assert.ok(!conv(r).some((i) => /Pixel/.test(i.title) && i.level === 'warn'));
  });

  test('no Pixel chosen: no request to Meta, only the existing blocker', async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const { ws, draft, basics } = await metaWorld();
    await q('UPDATE meta_ad_accounts SET primary_pixel_id = NULL WHERE id = ?', [basics.acct]);
    const r = await reviewMeta(ws, draft);
    assert.equal(statsCalls().length, 0);
    assert.equal(conv(r).length, 1);
    assert.equal(conv(r)[0].level, 'block');
  });

  test("a next-page link that does not point at Meta is never followed", async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const seen = [];
    const inner = axios.get;
    axios.get = async (url, opts) => { seen.push(String(url)); const res = await inner(url, opts); if (/\/stats$/.test(String(url))) res.data.paging = { next: 'https://evil.example.test/steal?access_token=x' }; return res; };
    try {
      const { ws, draft } = await metaWorld();
      const r = await reviewMeta(ws, draft);
      assert.equal(r.status, 200);
      assert.ok(!seen.some((u) => /evil\.example/.test(u)));
    } finally { axios.get = inner; }
  });

  test("the Pixel's report is read for this workspace's own account only", async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const a = await metaWorld({ pixel: 'px_A' });
    const b = await metaWorld({ pixel: 'px_B' });
    await reviewMeta(a.ws, a.draft); await reviewMeta(b.ws, b.draft);
    const urls = statsCalls().map((c) => c.url);
    assert.ok(urls.some((u) => /px_A/.test(u)) && urls.some((u) => /px_B/.test(u)));
    // someone else's workspace cannot read this review at all
    assert.equal((await srv.call('GET', `/organizations/${b.ws.org}/campaign-drafts/${a.draft}/review`, { token: b.ws.owner.token })).status, 404);
  });

  test('the draft stays approvable: a tracking warning never blocks the gate', async () => {
    m = fakeMeta.create({ pixelHosts: { 'shop.com': 100 } });
    const { ws, draft } = await metaWorld({ otherLink: 'https://partner-store.io/x' });
    const sc = require('../../src/services/campaignScorecard.service');
    const card = await sc.scoreDraft('meta', ws.org, ws.owner.id, draft);
    assert.ok(card.items.some((i) => i.level === 'warn' && i.area === 'conversion'));
    assert.doesNotThrow(() => sc.assertNoBlockers(card));
  });
});

describe('Google: the review compares each link with where the connected store sells', () => {
  const makeStore = (ws, vals = {}) => h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: ws.owner.id, ...vals });
  const addOrders = async (ws, storeId, pages) => {
    for (const pageUrl of pages) {
      await h.row('store_orders', { store_connection_id: storeId, organization_id: ws.org, external_order_id: `o${h.unique()}`, total: 100, currency: 'INR', placed_at: new Date(), signals: JSON.stringify({ pageUrl, userData: {}, items: [] }), meta_status: 'skipped', google_status: 'skipped' });
    }
  };
  const googleDraft = async (ws, { finalUrl = 'https://www.shop.com/p', strategy = 'MAXIMIZE_CONVERSIONS' } = {}) => {
    const existing = await q('SELECT id FROM google_ad_accounts WHERE organization_id = ? LIMIT 1', [ws.org]);
    const acct = existing.length ? existing[0].id : await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('rt'), currency_code: 'INR' });
    const draft = await h.row('google_campaign_drafts', { organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: 'SEARCH', daily_budget: 500, currency: 'INR', status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, bidding: JSON.stringify({ strategy, signals: { trackingSetUp: true } }) });
    const group = await h.row('google_campaign_draft_ad_groups', { campaign_draft_id: draft, name: 'Backpacks', keywords: JSON.stringify([{ text: 'rain backpack', matchType: 'PHRASE' }]) });
    await h.row('google_campaign_draft_ads', { campaign_draft_ad_group_id: group, headlines: JSON.stringify(['One', 'Two', 'Three']), descriptions: JSON.stringify(['Desc one', 'Desc two']), final_url: finalUrl });
    return draft;
  };

  test('where the store sells, from its recent orders: platform pages and stray hosts are left out, the shop domain is added', async () => {
    const ws = await h.makeWorkspace();
    const shop = `boutique${h.unique()}.myshopify.com`;
    const store = await makeStore(ws, { shop_domain: shop });
    await addOrders(ws, store, [...Array(18).fill('https://www.shop.com/products/a'), 'https://shop.com/cart', 'https://shop.app/pay', 'https://checkout.shopify.com/x', 'https://rare-host.io/y', 'not a url', null]);
    const r = await tracking.forGoogle(ws.org);
    assert.equal(r.known, true); assert.equal(r.source, 'store');
    assert.deepEqual(r.domains, ['shop.com', shop]);
  });

  test('no store, a store with no orders, and a revoked store each say "not known"', async () => {
    const none = await h.makeWorkspace();
    assert.deepEqual(await tracking.forGoogle(none.org), { known: false, reason: 'no_store' });
    const empty = await h.makeWorkspace();
    await makeStore(empty);
    assert.deepEqual(await tracking.forGoogle(empty.org), { known: false, reason: 'no_orders' });
    const revoked = await h.makeWorkspace();
    const s = await makeStore(revoked, { status: 'revoked' });
    await addOrders(revoked, s, ['https://shop.com/']);
    assert.equal((await tracking.forGoogle(revoked.org)).reason, 'no_store');
  });

  test("another workspace's orders never count", async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    const sa = await makeStore(a); await addOrders(a, sa, ['https://a-shop.com/']);
    const sb = await makeStore(b); await addOrders(b, sb, ['https://b-shop.com/']);
    const r = await tracking.forGoogle(b.org);
    assert.ok(r.domains.includes('b-shop.com') && !r.domains.includes('a-shop.com'));
  });

  test('the Google review warns about a page on another site and passes a page on the store site', async () => {
    const ws = await h.makeWorkspace();
    const store = await makeStore(ws); await addOrders(ws, store, ['https://www.shop.com/a', 'https://www.shop.com/b']);
    const off = await reviewGoogle(ws, await googleDraft(ws, { finalUrl: 'https://other-brand.net/x' }));
    assert.equal(off.status, 200);
    const w = conv(off).find((i) => i.level === 'warn');
    assert.ok(w, JSON.stringify(conv(off)));
    assert.match(w.title, /other-brand\.net/); assert.match(w.detail, /judged from your store/);
    const on = await reviewGoogle(ws, await googleDraft(ws));
    assert.ok(conv(on).some((i) => i.level === 'pass' && /store's sales come from/.test(i.title)));
    assert.ok(!conv(on).some((i) => i.level === 'warn'));
  });

  test('a click-bidding campaign is not compared, and with no store the limit is stated', async () => {
    const ws = await h.makeWorkspace();
    const clicks = await reviewGoogle(ws, await googleDraft(ws, { strategy: 'MAXIMIZE_CLICKS', finalUrl: 'https://other-brand.net/x' }));
    assert.ok(!conv(clicks).some((i) => /conversion tag/.test(i.title)));
    const conversions = await reviewGoogle(ws, await googleDraft(ws));
    assert.ok(conv(conversions).some((i) => i.level === 'info' && /does not say which website your conversion tag is on/.test(i.title)));
  });
});
