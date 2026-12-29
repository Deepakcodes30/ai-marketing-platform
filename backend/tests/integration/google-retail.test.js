// Retail Performance Max: the platform reads which Merchant Centers are linked to the Google Ads account, chooses one (a person's choice wins), and the campaign is created with the
// shopping setting and a listing group, the way Google documents. Google is the in-memory fake, which refuses a retail request that breaks Google's rules.
const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const merchant = require('../../src/services/googleMerchant.service');
const pmax = require('../../src/services/googlePerformanceMax.service');
const b = require('../../src/services/googleCampaignBuilder.service');

let srv; let g;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
afterEach(() => { if (g) g.restore(); g = null; });

const LINKS = [{ id: '5551234' }];

describe('choosing the Merchant Center', () => {
  const two = [{ id: '111', name: '' }, { id: '222', name: '' }];
  test('nothing linked: nothing to choose', () => assert.equal(merchant.choose([], {}, 'Roam Bags'), null));
  test('one linked: used, and the reason says why', () => {
    const c = merchant.choose(LINKS, {}, 'Anything'); assert.equal(c.merchant.id, '5551234'); assert.equal(c.reason.source, 'rules'); assert.match(c.reason.lines.join(' '), /only Merchant Center linked/);
  });
  test('several: the first, and it is said plainly that it was not a choice between equals', () => {
    const first = merchant.choose(two, {}, 'Roam Bags'); assert.equal(first.merchant.id, '111'); assert.match(first.reason.lines.join(' '), /2 are linked/);
    assert.match(first.reason.lines.join(' '), /account 111/);
  });
  test('the person names one: it wins; one that is not linked is refused', () => {
    assert.equal(merchant.choose(two, { merchantId: '111' }, 'Roam Bags').reason.source, 'person');
    assert.throws(() => merchant.choose(two, { merchantId: '999' }), (e) => e.statusCode === 400 && /not linked to this Google Ads account/.test(e.message));
  });
  test('a feed label is the name of a feed: letters, numbers, hyphens, underscores, up to 20', () => {
    assert.equal(merchant.choose(LINKS, { feedLabel: 'IN_main-2' }).feedLabel, 'IN_main-2'); assert.equal(merchant.choose(LINKS, { feedLabel: '' }).feedLabel, null);
    for (const bad of ['has space', 'x'.repeat(21), 'semi;colon']) assert.throws(() => merchant.choose(LINKS, { feedLabel: bad }), /feed label is up to 20/);
  });
  test('links are read once each, and only real ids', async () => {
    const rows = [{ productLink: { merchantCenter: { merchantCenterId: '1' } } }, { productLink: { merchantCenter: { merchantCenterId: 1 } } }, { productLink: {} }, { productLink: { merchantCenter: { merchantCenterId: 'x' } } }, { productLink: { merchantCenter: { merchantCenterId: '3' } } }];
    let asked = ''; assert.deepEqual(await merchant.list(async (query) => { asked = query; return rows; }), [{ id: '1', name: '' }, { id: '3', name: '' }]);
    assert.match(asked, /FROM product_link WHERE product_link\.type = 'MERCHANT_CENTER'/);
  });
});

// ---------------------------------------------------------------- the endpoints
const setup = async ({ channel = 'PERFORMANCE_MAX', links = LINKS, draftVals = {}, fails = false } = {}) => {
  const ws = await h.makeWorkspace();
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  const draft = await h.row('google_campaign_drafts', {
    organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `PMax ${h.unique()}`, advertising_channel_type: channel, daily_budget: 500, currency: 'INR', goal_description: 'Sell backpacks',
    status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, ...draftVals,
  });
  g = fakeGoogle.create(); g.state.merchantLinks = links; g.state.merchantFails = fails;
  return { ws, draft, acct };
};
const call = (c, method, path, body, token) => srv.call(method, `/organizations/${c.ws.org}${path}`, { token: token || c.ws.owner.token, body });
const reload = (c) => h.models.GoogleCampaignDraft.findByPk(c.draft);

describe('listing and editing', () => {
  test('the linked Merchant Centers of a Google Ads account', async () => {
    const c = await setup({ links: [...LINKS, { id: '5551234' }, { id: '777' }] });
    const r = await call(c, 'GET', `/google-campaign-drafts-merchants?adAccountId=${c.acct}`);
    assert.equal(r.status, 200); assert.deepEqual(r.json.data.merchants, [{ id: '5551234', name: '' }, { id: '777', name: '' }]);
  });
  test('Google unreadable: a clear error, not an empty list', async () => {
    const c = await setup({ fails: true }); const r = await call(c, 'GET', `/google-campaign-drafts-merchants?adAccountId=${c.acct}`);
    assert.equal(r.status, 502); assert.match(r.json.error.message, /Could not read the Merchant Center/);
  });
  test('an editor connects a Performance Max draft to a Merchant Center, with an optional feed label, and it says it was the person', async () => {
    const c = await setup();
    const r = await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { merchantId: '5551234', feedLabel: 'IN' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = await reload(c); assert.equal(d.merchantId, '5551234'); assert.equal(d.merchantName, null); assert.equal(d.feedLabel, 'IN'); assert.equal(d.retailReason.source, 'person');
  });
  test('turning the product feed off clears it', async () => {
    const c = await setup({ draftVals: { merchant_id: '5551234', merchant_name: 'Roam Bags', feed_label: 'IN' } });
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { useMerchant: false })).status, 200);
    const d = await reload(c); assert.equal(d.merchantId, null); assert.equal(d.feedLabel, null); assert.equal(d.retailReason, null);
  });
  test('refused: a Merchant Center that is not linked, none linked at all, a Search campaign, an approved draft, a viewer, a bad feed label', async () => {
    const c = await setup();
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { merchantId: '999' })).status, 400);
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { merchantId: 'abc' })).status, 422);
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { feedLabel: 'has space' })).status, 400);
    g.state.merchantLinks = [];
    const none = await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { feedLabel: 'IN' }); assert.equal(none.status, 400); assert.match(none.json.error.message, /No Merchant Center is linked/);
    const viewer = await h.makeUser(); await h.addMember(c.ws.org, viewer.id, 'viewer');
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { useMerchant: false }, viewer.token)).status, 403);
    await h.sequelize.query("UPDATE google_campaign_drafts SET status = 'approved' WHERE id = ?", { replacements: [c.draft] });
    assert.equal((await call(c, 'PATCH', `/google-campaign-drafts/${c.draft}/retail`, { useMerchant: false })).status, 400);
    const search = await setup({ channel: 'SEARCH' });
    const r = await call(search, 'PATCH', `/google-campaign-drafts/${search.draft}/retail`, { merchantId: '5551234' }); assert.equal(r.status, 400); assert.match(r.json.error.message, /Performance Max/);
  });
});

// ---------------------------------------------------------------- what Google receives
const IMG = Buffer.from('R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=', 'base64').toString('base64');
const ops = (draft, extra = {}) => pmax.buildPerformanceMaxOperations({
  customerId: '1234567890', draft: { id: 7, name: 'Retail PMax', dailyBudget: 500, ...draft },
  assetGroup: { name: 'Group 1', finalUrl: 'https://shop.test/', headlines: ['a', 'b', 'c'], longHeadlines: ['long one'], descriptions: ['d1', 'd2'], businessName: 'Roam' },
  budgetMicros: 500000000, startDate: '2026-12-13', startAt: '2099-01-01 00:00:00', endDate: '2027-01-12', locationPlan: null, languageConstant: null, images: { landscape: [IMG], square: [IMG], logo: IMG }, ...extra,
}).operations;
const campaignOp = (o) => o.find((x) => x.campaignOperation).campaignOperation.create;

describe('the campaign sent to Google', () => {
  test('a retail campaign: the Merchant Center on the campaign, and one listing group covering the whole feed', () => {
    const o = ops({ merchantId: '5551234', feedLabel: 'IN' });
    assert.deepEqual(campaignOp(o).shoppingSetting, { merchantId: '5551234', feedLabel: 'IN' });
    const lf = o.filter((x) => x.assetGroupListingGroupFilterOperation); assert.equal(lf.length, 1);
    assert.deepEqual(lf[0].assetGroupListingGroupFilterOperation.create, { assetGroup: 'customers/1234567890/assetGroups/-3', type: 'UNIT_INCLUDED', vertical: 'SHOPPING' });
    assert.ok(o.findIndex((x) => x.assetGroupOperation) < o.findIndex((x) => x.assetGroupListingGroupFilterOperation), 'the asset group comes first');
    assert.equal(campaignOp(o).status, 'PAUSED');
  });
  test('no feed label: all feeds of that Merchant Center (the label is not sent)', () => assert.ok(!('feedLabel' in campaignOp(ops({ merchantId: '5551234' })).shoppingSetting)));
  test('an ordinary campaign is sent exactly as before', () => {
    const o = ops({}); assert.ok(!('shoppingSetting' in campaignOp(o))); assert.equal(o.filter((x) => x.assetGroupListingGroupFilterOperation).length, 0);
  });
  test('Google, in its fake, accepts it all together and creates it paused; a broken retail request is refused', async () => {
    const c = await setup();
    const send = (operations) => { try { return g.account.mutateAll({ mutateOperations: operations }); } catch (e) { return e; } };
    assert.ok(send(ops({ merchantId: '5551234' })).mutateOperationResponses, 'accepted');
    const noListing = ops({ merchantId: '5551234' }).filter((x) => !x.assetGroupListingGroupFilterOperation);
    assert.match(send(noListing.map((x) => (x.campaignOperation ? { campaignOperation: { create: { ...x.campaignOperation.create, name: 'Other' } } } : x))).message, /needs a listing group filter/);
    const orphan = ops({}).concat([{ assetGroupListingGroupFilterOperation: { create: { assetGroup: 'x', type: 'UNIT_INCLUDED', vertical: 'SHOPPING' } } }]);
    assert.match(send(orphan.map((x) => (x.campaignOperation ? { campaignOperation: { create: { ...x.campaignOperation.create, name: 'Another' } } } : x))).message, /needs a Merchant Center/);
    assert.ok(c);
  });
});

describe('the review', () => {
  test('a retail campaign says what it advertises; a Performance Max campaign without a feed says how to add one', async () => {
    const c = await setup({ draftVals: { merchant_id: '5551234', merchant_name: 'Roam Bags', retail_reason: JSON.stringify({ source: 'rules', lines: ['It is the only Merchant Center linked.'] }) } });
    const r = await call(c, 'GET', `/google-campaign-drafts/${c.draft}/review`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.ok(r.json.data.scorecard.items.some((i) => /advertises the products of your Merchant Center "Roam Bags"/.test(i.title)));
    const plain = await setup(); const p = await call(plain, 'GET', `/google-campaign-drafts/${plain.draft}/review`);
    assert.ok(p.json.data.scorecard.items.some((i) => /not connected to a product feed/.test(i.title)));
  });
});

// ---------------------------------------------------------------- generating a Performance Max draft
const ai = require('../../src/services/ai');
describe('generating a Performance Max draft', () => {
  const realGen = ai.generateText; afterEach(() => { ai.generateText = realGen; });
  const generating = async ({ links = LINKS, fails = false, over = {} } = {}) => {
    const ws = await h.makeWorkspace({ website: 'https://shop.test' });
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
    await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
    await h.row('brand_profiles', { organization_id: ws.org, name: 'Roam Bags', logo_url: 'https://img.example.test/logo.png', website: 'https://shop.test' }).catch(() => {});
    await h.sequelize.query("UPDATE brand_profiles SET logo_url = 'https://img.example.test/logo.png' WHERE organization_id = ?", { replacements: [ws.org] });
    for (const ratio of ['16:9', '1:1']) await h.models.Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: ratio, status: 'completed', quality: { review: { status: 'ok', accepted: true, issues: [], score: 5 } }, imageUrl: `https://img.example.test/${ratio.replace(':', 'x')}.png`, reviewed: true });
    g = fakeGoogle.create(); g.state.merchantLinks = links; g.state.merchantFails = fails;
    g.state.existingActions.push({ id: '9', resourceName: 'customers/1234567890/conversionActions/9', name: 'Purchase', category: 'PURCHASE', type: 'WEBPAGE' });
    ai.generateText = async ({ system }) => {
      if (/campaign planner/i.test(system || '')) return JSON.stringify({ recommendedChannelType: 'PERFORMANCE_MAX', adGroupStructure: 'One', budgetAllocation: [{ label: 'All', percentage: 100 }], keywordGroups: [], adCopyStrategy: 'Match', testingStrategy: 'Two', reasoning: 'r' });
      return JSON.stringify({ campaignName: 'Retail', decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
        headlines: ['Waterproof bags', 'Free delivery', 'Shop the range', 'New arrivals', 'Built to last'], longHeadlines: ['Waterproof laptop backpacks for every commute'], descriptions: ['Keep your laptop dry on every commute.', 'Designed in India, built to last.'], searchThemes: ['laptop backpack'] });
    };
    const draft = await b.generateDraft(ws.org, ws.owner.id, {
      adAccountId: acct, goalDescription: 'Sell our laptop backpacks online', budgetAmount: 500, containsEuPoliticalAdvertising: false, businessGoal: 'SALES', conversionGoalType: 'PURCHASE', conversionActionIds: ['9'], finalUrl: 'https://shop.test/',
      endDate: new Date(Date.now() + 14 * 86400000).toISOString(), campaignType: 'PERFORMANCE_MAX', locationTargeting: { mode: 'COUNTRIES', presence: 'PRESENCE_OR_INTEREST', targets: [{ id: 2356 }] }, ...over,
    }).catch((e) => ({ error: e }));
    return { ws, draft };
  };
  test('approving with a picture that was never reviewed is refused before anything is created on Google', async () => {
    const { ws, draft } = await generating(); assert.ok(!draft.error, draft.error && draft.error.message);
    await h.models.Creative.update({ quality: null, imageUrl: 'https://img.example.test/replaced.png' }, { where: { organizationId: ws.org } });
    const axios = require('axios'); const post = axios.post; const mutations = [];
    axios.post = (url, ...rest) => { if (/:mutate/.test(url)) mutations.push(url); return post(url, ...rest); };
    try { await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), (e) => e.code === 'ASSET_NOT_APPROVED' && /Nothing was created on Google/.test(e.message)); } finally { axios.post = post; }
    assert.deepEqual(mutations, []);
  });
  test('an automatic pick never takes unreviewed pictures', async () => {
    const ws = await h.makeWorkspace();
    for (const aspectRatio of ['16:9', '1:1']) await h.models.Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio, status: 'completed', imageUrl: `https://img.example.test/${h.unique()}.png` });
    const picked = await b.pickAssetGroupCreatives(ws.org, {});
    assert.deepEqual([picked.landscape.length, picked.square.length], [0, 0]);
  });
  test('a linked Merchant Center is used automatically, with the reason on the draft', async () => {
    const { draft } = await generating(); assert.ok(!draft.error, draft.error && draft.error.message);
    assert.equal(draft.merchantId, '5551234'); assert.equal(draft.retailReason.source, 'rules');
  });
  test('turned off, nothing linked, or Google unreadable (not asked for): an ordinary campaign', async () => {
    for (const c of [await generating({ over: { useMerchant: false } }), await generating({ links: [] }), await generating({ fails: true })]) { assert.ok(!c.draft.error, c.draft.error && c.draft.error.message); assert.equal(c.draft.merchantId, null); }
  });
  test('asked for and not possible: a clear refusal', async () => {
    const none = await generating({ links: [], over: { useMerchant: true } }); assert.equal(none.draft.error.statusCode, 400); assert.match(none.draft.error.message, /No Merchant Center is linked/);
    const unlinked = await generating({ over: { merchantId: '999' } }); assert.equal(unlinked.draft.error.statusCode, 400);
    const down = await generating({ fails: true, over: { useMerchant: true } }); assert.equal(down.draft.error.statusCode, 502);
  });
  test('the person names the Merchant Center and a feed label', async () => {
    const { draft } = await generating({ links: [{ id: '111' }, { id: '222' }], over: { merchantId: '222', feedLabel: 'IN' } });
    assert.equal(draft.merchantId, '222'); assert.equal(draft.feedLabel, 'IN'); assert.equal(draft.retailReason.source, 'person');
  });
});
