const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const b = require('../../src/services/campaignBuilder.service');
const gb = require('../../src/services/googleCampaignBuilder.service');
const { cleanDestinationUrl } = require('../../src/utils/destinationUrl.util');
const { evaluateMeta } = require('../../src/services/campaignScorecard.service');

let meta; let g;
afterEach(() => { if (meta) meta.restore(); if (g) g.restore(); meta = null; g = null; });
after(() => h.sequelize.close());

describe('the link a person types', () => {
  test('blank means "use the default"', () => { for (const v of [null, undefined, '', '   ']) assert.equal(cleanDestinationUrl(v), null); });
  test('a missing protocol is added, a real link is kept', () => {
    assert.equal(cleanDestinationUrl('shop.example.com/p/blue-bag'), 'https://shop.example.com/p/blue-bag');
    assert.equal(cleanDestinationUrl('  https://shop.example.com/p/1?color=blue&size=m#top '), 'https://shop.example.com/p/1?color=blue&size=m#top');
    assert.equal(cleanDestinationUrl('http://shop.example.com/'), 'http://shop.example.com/');
  });
  test('anything that would make a broken or unsafe ad is refused in words', () => {
    const bad = { 'javascript:alert(1)': /http/, 'data:text/html,hi': /http/, 'ftp://x.com/a': /http/, 'https://a b.com': /space/, 'http://localhost:3000/x': /own computer/, 'https://127.0.0.1/x': /numeric/, 'https://user:pw@shop.com/': /username/, 'https://nodots/x': /website name/, };
    bad[`https://x.com/${'a'.repeat(2100)}`] = /too long/;
    for (const [input, pattern] of Object.entries(bad)) assert.throws(() => cleanDestinationUrl(input), pattern, input.slice(0, 40));
  });
});

// ------------------------------------------------------------------ Meta

const setupMeta = async ({ orgVals, adVals } = {}) => {
  const ws = await h.makeWorkspace(orgVals);
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 2 });
  if (adVals) await h.sequelize.query('UPDATE campaign_draft_ads SET destination_url = ? , description = ? WHERE campaign_draft_ad_set_id IN (SELECT id FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?) ORDER BY id ASC LIMIT 1', { replacements: [adVals.url, adVals.description || null, draft] });
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  return { ws, basics, draft };
};
const creatives = () => meta.state.posts.filter((p) => p.kind === 'adcreatives').map((p) => JSON.parse(p.params.object_story_spec).link_data);
const adIds = async (draft) => (await h.models.CampaignDraftAd.findAll({ include: [{ model: h.models.CampaignDraftAdSet, as: 'adSet', where: { campaignDraftId: draft } }], order: [['id', 'ASC']] })).map((a) => a.id);

describe('Meta: each ad goes where it was told to', () => {
  test('an ad with its own link is sent there; the other ad keeps the business website', async () => {
    const c = await setupMeta({ orgVals: { website: 'https://brand.example.com' }, adVals: { url: 'https://brand.example.com/products/blue-bag' } });
    await b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
    const links = creatives().map((l) => l.link).sort();
    assert.deepEqual(links, ['https://brand.example.com', 'https://brand.example.com/products/blue-bag']);
  });
  test('a link on a different site is allowed (the person may sell elsewhere)', async () => {
    const c = await setupMeta({ adVals: { url: 'https://other-shop.example.org/item/9' } });
    await b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
    assert.ok(creatives().some((l) => l.link === 'https://other-shop.example.org/item/9'));
  });
  test('an image ad now sends its headline and description to Meta (they were shown in review but never sent)', async () => {
    const c = await setupMeta({ adVals: { url: 'https://brand.example.com/p/1', description: 'Free delivery' } });
    await b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
    const first = creatives().find((l) => l.link === 'https://brand.example.com/p/1');
    assert.equal(first.name, 'Headline'); assert.equal(first.description, 'Free delivery');
    const second = creatives().find((l) => l.link !== 'https://brand.example.com/p/1');
    assert.equal(second.name, 'Headline'); assert.ok(!('description' in second) || second.description, 'no empty description is sent');
  });
  test('no link on the ad and no business website: refused before anything reaches Meta, naming the ad', async () => {
    const c = await setupMeta({ orgVals: { website: null } });
    await assert.rejects(() => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft), /has no destination link.*no website to fall back on/s);
    assert.equal(meta.state.posts.length, 0);
  });
  test('with no business website, an ad that has its own link is fine - but the other one is still refused', async () => {
    const c = await setupMeta({ orgVals: { website: null }, adVals: { url: 'https://brand.example.com/p/1' } });
    await assert.rejects(() => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft), /has no destination link/);
    assert.equal(meta.state.posts.length, 0);
    const [first, second] = await adIds(c.draft);
    await b.updateDraftAdDestination(c.ws.org, c.ws.owner.id, second, { destinationUrl: 'brand.example.com/p/2' });
    await b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
    assert.deepEqual(creatives().map((l) => l.link).sort(), ['https://brand.example.com/p/1', 'https://brand.example.com/p/2']);
    assert.ok(first);
  });
});

describe('Meta: changing an ad\'s link in the draft', () => {
  test('saved cleaned (protocol added) and returned; blank puts it back on the business website', async () => {
    const c = await setupMeta(); const [id] = await adIds(c.draft);
    const ad = await b.updateDraftAdDestination(c.ws.org, c.ws.owner.id, id, { destinationUrl: ' shop.example.com/p/1 ' });
    assert.equal(ad.destinationUrl, 'https://shop.example.com/p/1');
    assert.equal((await h.models.CampaignDraftAd.findByPk(id)).destinationUrl, 'https://shop.example.com/p/1');
    const cleared = await b.updateDraftAdDestination(c.ws.org, c.ws.owner.id, id, { destinationUrl: '' });
    assert.equal(cleared.destinationUrl, null);
  });
  test('a bad link is refused with a reason and the saved one is untouched', async () => {
    const c = await setupMeta({ adVals: { url: 'https://keep.example.com/' } }); const [id] = await adIds(c.draft);
    await assert.rejects(() => b.updateDraftAdDestination(c.ws.org, c.ws.owner.id, id, { destinationUrl: 'javascript:alert(1)' }), (e) => e.statusCode === 400 && /http/.test(e.message));
    assert.equal((await h.models.CampaignDraftAd.findByPk(id)).destinationUrl, 'https://keep.example.com/');
  });
  test('a viewer cannot change it; another business cannot find the ad; an approved draft is locked', async () => {
    const c = await setupMeta(); const [id] = await adIds(c.draft);
    const viewer = await c.ws.withRole('viewer');
    await assert.rejects(() => b.updateDraftAdDestination(c.ws.org, viewer.id, id, { destinationUrl: 'https://a.example.com' }), (e) => e.statusCode === 403);
    const other = await h.makeWorkspace();
    await assert.rejects(() => b.updateDraftAdDestination(other.org, other.owner.id, id, { destinationUrl: 'https://a.example.com' }), (e) => e.statusCode === 404);
    await h.sequelize.query("UPDATE campaign_drafts SET status = 'created' WHERE id = ?", { replacements: [c.draft] });
    await assert.rejects(() => b.updateDraftAdDestination(c.ws.org, c.ws.owner.id, id, { destinationUrl: 'https://a.example.com' }), /already been approved/);
  });
});

describe('Meta: the review checks every ad\'s link', () => {
  const ad = (name, destinationUrl) => ({ name, destinationUrl, headline: 'H', primaryText: 'Text', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: 1 });
  const landing = (ads, website) => evaluateMeta({ draft: { objective: 'OUTCOME_TRAFFIC', adSets: [{ id: 1, name: 'S', ads, targeting: { geo_locations: { countries: ['US'] } } }] }, organization: { website }, adAccount: { primaryPixelId: null } }).items.filter((i) => i.area === 'landing' || i.key === 'landing');
  test('an ad with its own link needs no website; an ad with neither blocks', () => {
    const items = landing([ad('A', 'https://x.example.com/p'), ad('B', null)], null);
    assert.ok(items.some((i) => /no destination link/.test(i.title || i.message || JSON.stringify(i))), JSON.stringify(items));
  });
  test('all ads covered by their own links: passes, and says how many pages', () => {
    const items = landing([ad('A', 'https://x.example.com/p1'), ad('B', 'https://x.example.com/p2')], null);
    assert.ok(!items.some((i) => /no destination/.test(JSON.stringify(i)))); assert.ok(items.some((i) => /2 different pages/.test(JSON.stringify(i))), JSON.stringify(items));
  });
  test('an insecure (http) link is a warning', () => {
    const items = landing([ad('A', 'http://x.example.com/p'), ad('B', 'https://x.example.com/p2')], 'https://s.example.com');
    assert.ok(items.some((i) => /not secure/.test(JSON.stringify(i))), JSON.stringify(items));
  });
});

// ------------------------------------------------------------------ Google

const setupGoogle = async (kind = 'SEARCH') => {
  const ws = await h.makeWorkspace();
  await h.sequelize.query("UPDATE organizations SET country = 'India', website = 'https://brand.example.com' WHERE id = ?", { replacements: [ws.org] }); // the business website is one setting
  await h.row('brand_profiles', { organization_id: ws.org, website: 'https://brand.example.com' }).catch(() => null);
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  const draft = await h.row('google_campaign_drafts', {
    organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: kind, daily_budget: 500, currency: 'INR',
    status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false,
  });
  const group = await h.row('google_campaign_draft_ad_groups', { campaign_draft_id: draft, name: `Group ${h.unique()}`, keywords: JSON.stringify([{ text: 'kw one', matchType: 'PHRASE' }]) });
  const ad = await h.row('google_campaign_draft_ads', { campaign_draft_ad_group_id: group, final_url: 'https://shop.test', headlines: JSON.stringify(['H one', 'H two', 'H three']), descriptions: JSON.stringify(['D one here', 'D two here']) });
  return { ws, draft, group, ad };
};

describe('Google: each Search ad and Performance Max asset group can be pointed at its own page', () => {
  test('a Search ad\'s link is changed, cleaned and returned with the draft', async () => {
    const c = await setupGoogle();
    const d = await gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: 'brand.example.com/products/blue-bag' });
    assert.equal(d.adGroups[0].ads[0].finalUrl, 'https://brand.example.com/products/blue-bag');
    assert.equal((await h.models.GoogleCampaignDraftAd.findByPk(c.ad)).finalUrl, 'https://brand.example.com/products/blue-bag');
  });
  test('the changed link is the one sent to Google when the draft is approved', async () => {
    const c = await setupGoogle(); g = fakeGoogle.create();
    await gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: 'https://brand.example.com/products/blue-bag' });
    await gb.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
    const sent = JSON.stringify(g.account.objects);
    assert.ok(sent.includes('https://brand.example.com/products/blue-bag'), 'the new link reached Google');
    assert.ok(!sent.includes('https://shop.test'), 'the old link did not');
  });
  test('blank puts it back on the business website; a bad link is refused and nothing changes', async () => {
    const c = await setupGoogle();
    await gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: 'https://brand.example.com/p/9' });
    const d = await gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: '' });
    assert.match(d.adGroups[0].ads[0].finalUrl, /^https:\/\/brand\.example\.com/);
    await assert.rejects(() => gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: 'ftp://x.com' }), (e) => e.statusCode === 400);
    assert.match((await h.models.GoogleCampaignDraftAd.findByPk(c.ad)).finalUrl, /^https:\/\/brand\.example\.com/);
  });
  test('blank with no business website to fall back on is refused (Google needs a link on every ad)', async () => {
    const c = await setupGoogle(); await h.sequelize.query('DELETE FROM brand_profiles WHERE organization_id = ?', { replacements: [c.ws.org] }); await h.sequelize.query('UPDATE organizations SET website = NULL WHERE id = ?', { replacements: [c.ws.org] });
    await assert.rejects(() => gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: '' }), /no business website/);
  });
  test('a viewer, another business and an approved draft are all refused', async () => {
    const c = await setupGoogle(); const viewer = await c.ws.withRole('viewer');
    await assert.rejects(() => gb.updateAdFinalUrl(c.ws.org, viewer.id, c.ad, { finalUrl: 'https://a.example.com' }), (e) => e.statusCode === 403);
    const other = await h.makeWorkspace();
    await assert.rejects(() => gb.updateAdFinalUrl(other.org, other.owner.id, c.ad, { finalUrl: 'https://a.example.com' }), (e) => e.statusCode === 404);
    await h.sequelize.query("UPDATE google_campaign_drafts SET status = 'approved' WHERE id = ?", { replacements: [c.draft] });
    await assert.rejects(() => gb.updateAdFinalUrl(c.ws.org, c.ws.owner.id, c.ad, { finalUrl: 'https://a.example.com' }), /not been approved|can be edited/);
  });
  test('a Performance Max asset group\'s link is changed through the same edit as its text and pictures', async () => {
    const c = await setupGoogle('PERFORMANCE_MAX');
    const ag = await h.row('google_campaign_draft_asset_groups', { campaign_draft_id: c.draft, name: 'AG', final_url: 'https://shop.test', headlines: JSON.stringify(['a', 'b', 'c']), long_headlines: JSON.stringify(['long one here']), descriptions: JSON.stringify(['d1 here', 'd2 here']), business_name: 'Brand', landscape_creative_ids: JSON.stringify([]), square_creative_ids: JSON.stringify([]), logo_url: 'k' });
    const d = await gb.updateAssetGroup(c.ws.org, c.ws.owner.id, ag, { finalUrl: 'brand.example.com/collections/bags' });
    assert.equal(d.assetGroups[0].finalUrl, 'https://brand.example.com/collections/bags');
    await assert.rejects(() => gb.updateAssetGroup(c.ws.org, c.ws.owner.id, ag, { finalUrl: 'http://localhost/x' }), (e) => e.statusCode === 400);
  });
});
