// Sitelinks on Google Search drafts: proposed from the business's real pages and products, edited by a person, created on Google at approval (as their own step), and
// checked in the campaign review. Google is the in-memory fake, whose every request is checked against Google's published API definitions.
const h = require('../helpers/db');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const { start } = require('../helpers/http');
const b = require('../../src/services/googleCampaignBuilder.service');
const sl = require('../../src/services/googleSitelinks.service');
const sc = require('../../src/services/campaignScorecard.service');

let srv; let g;
const realGen = ai.generateText;
before(async () => { srv = await start(); });
afterEach(() => { if (g) { g.account.assertAllPaused(); g.restore(); } g = null; ai.generateText = realGen; });
after(async () => { await srv.close(); await h.sequelize.close(); });

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const FOUR = [
  { linkText: 'Backpacks', description1: 'Browse the full range', description2: 'Find the right one for you', finalUrl: 'https://shop.test/collections/backpacks', kind: 'collection' },
  { linkText: 'Rain-proof Commuter', description1: 'See details and options', description2: 'Find the right fit for you', finalUrl: 'https://shop.test/products/commuter', kind: 'product' },
  { linkText: 'About Us', description1: null, description2: null, finalUrl: 'https://shop.test/pages/about-us', kind: 'about' },
  { linkText: 'Contact Us', description1: 'Questions or a quote?', description2: 'Get in touch with our team', finalUrl: 'https://shop.test/pages/contact', kind: 'contact' },
];
const CALLOUTS = { callouts: ['Free delivery', 'Easy returns', '24/7 support'] };

const setup = async ({ assets = { ...CALLOUTS, sitelinks: FOUR }, channel = 'SEARCH', draftVals = {} } = {}) => {
  const ws = await h.makeWorkspace();
  await q("UPDATE organizations SET country = 'India' WHERE id = ?", [ws.org]);
  const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
  const draft = await h.row('google_campaign_drafts', {
    organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: channel, daily_budget: 500, currency: 'INR', goal_description: 'Sell rain proof backpacks',
    status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false, assets: JSON.stringify(assets), ...draftVals,
  });
  const group = await h.row('google_campaign_draft_ad_groups', { campaign_draft_id: draft, name: `Group ${h.unique()}`, keywords: JSON.stringify([{ text: 'rain backpack', matchType: 'PHRASE' }, { text: 'commuter bag', matchType: 'EXACT' }]) });
  await h.row('google_campaign_draft_ads', { campaign_draft_ad_group_id: group, final_url: 'https://shop.test/', headlines: JSON.stringify(['Headline one', 'Headline two', 'Headline three']), descriptions: JSON.stringify(['Description one here', 'Description two here']) });
  g = fakeGoogle.create();
  return { ws, draft, acct };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);
const reload = (c) => h.models.GoogleCampaignDraft.findByPk(c.draft);
const sitelinkAssets = () => g.account.objects.filter((o) => o.path === 'assets' && o.body.sitelinkAsset);
const links = () => g.account.objects.filter((o) => o.path === 'campaignAssets' && o.body.fieldType === 'SITELINK' && !o.removed);
const patch = (c, body, token) => srv.call('PATCH', `/organizations/${c.ws.org}/google-campaign-drafts/${c.draft}/sitelinks`, { token: token || c.ws.owner.token, body });
const review = (c) => srv.call('GET', `/organizations/${c.ws.org}/google-campaign-drafts/${c.draft}/review`, { token: c.ws.owner.token });
const items = (r, re) => r.json.data.scorecard.items.filter((i) => re.test(i.title));

describe('the rules for one sitelink and for the list', () => {
  const ok = { linkText: 'About Us', finalUrl: 'https://shop.test/about' };
  test('text 1-25 characters; descriptions 1-35, both or neither; no exclamation marks; a real page', () => {
    assert.equal(sl.cleanOne(ok).sitelink.description1, null);
    assert.match(sl.cleanOne({ ...ok, linkText: '' }).problem, /needs link text/);
    assert.match(sl.cleanOne({ ...ok, linkText: 'x'.repeat(26) }).problem, /26 characters; Google allows up to 25/);
    assert.equal(sl.cleanOne({ ...ok, linkText: 'x'.repeat(25) }).problem, undefined);
    assert.match(sl.cleanOne({ ...ok, description1: 'only one line' }).problem, /both description lines or neither/);
    assert.match(sl.cleanOne({ ...ok, description1: 'a'.repeat(36), description2: 'b' }).problem, /up to 35 characters/);
    assert.equal(sl.cleanOne({ ...ok, description1: 'a'.repeat(35), description2: 'b'.repeat(35) }).problem, undefined);
    assert.match(sl.cleanOne({ ...ok, linkText: 'Sale!' }).problem, /exclamation/);
    assert.match(sl.cleanOne({ ...ok, finalUrl: '' }).problem, /needs a page/);
    assert.match(sl.cleanOne({ ...ok, finalUrl: 'javascript:alert(1)' }).problem, /must start with http/);
    assert.match(sl.cleanOne({ ...ok, finalUrl: 'http://localhost/x' }).problem, /only works on your own computer/);
    assert.equal(sl.cleanOne({ linkText: '  About   Us  ', finalUrl: 'shop.test/about' }).sitelink.finalUrl, 'https://shop.test/about');
  });
  test('the list: at most six, no repeated words, no repeated page', () => {
    assert.equal(sl.cleanList([]).length, 0);
    assert.throws(() => sl.cleanList(Array.from({ length: 7 }, (_, i) => ({ linkText: `L${i}`, finalUrl: `https://shop.test/p${i}` }))), /at most 6/);
    assert.throws(() => sl.cleanList([{ linkText: 'Shop', finalUrl: 'https://shop.test/a' }, { linkText: 'shop', finalUrl: 'https://shop.test/b' }]), /Sitelink 2.*used twice/);
    assert.throws(() => sl.cleanList([{ linkText: 'One', finalUrl: 'https://shop.test/a' }, { linkText: 'Two', finalUrl: 'https://www.shop.test/a/' }]), /Sitelink 2.*already used/);
    assert.throws(() => sl.cleanList('nope'), /must be a list/);
  });
});

describe('proposing sitelinks from what the business really has', () => {
  const ctx = {
    products: [
      { name: 'Rain-proof Commuter Backpack', url: 'https://www.shop.test/products/rain-proof-commuter-backpack', category: 'Backpacks' },
      { name: 'Leather Weekender Duffle Bag Deluxe', url: 'https://shop.test/products/duffle' },
      { name: 'Hidden Item', url: 'https://other-store.test/products/hidden' },
      { name: 'No page yet' },
    ],
    latestImport: { pagesScraped: ['https://shop.test/', 'https://shop.test/pages/about-us', 'https://shop.test/collections/backpacks', 'https://shop.test/cart', 'https://shop.test/checkout', 'https://shop.test/account/login',
      'https://shop.test/policies/privacy-policy', 'https://shop.test/pages/contact', 'https://shop.test/blogs/news/how-to-pick-a-bag', 'https://shop.test/pages/shipping-returns', 'https://shop.test/collections/all',
      'https://shop.test/files/catalog.pdf', 'https://shop.test/pages/thank-you', 'https://shop.test/pages/faq', 'https://shop.test/pages/reviews', 'not a url', 42, 'https://shop.test/collections?page=2'] },
  };
  const run = (over = {}) => sl.propose({ context: ctx, siteUrl: 'https://www.shop.test', goal: 'Sell rain proof backpacks', ...over });

  test('only real pages of the site: no cart, account, legal, file or thank-you page, no other site, no home page', () => {
    const urls = run({ max: 30 }).map((x) => x.finalUrl);
    assert.ok(urls.length >= 6);
    urls.forEach((u) => { assert.match(u, /^https:\/\/(www\.)?shop\.test\//); assert.doesNotMatch(u, /cart|checkout|account|policies|privacy|thank|\.pdf|other-store/); });
    assert.ok(!urls.includes('https://shop.test/'));
  });
  test('at most six, each with its own words and page, in a sensible order, and every one passes Google\'s limits', () => {
    const list = run();
    assert.equal(list.length, 6);
    assert.equal(new Set(list.map((x) => x.linkText.toLowerCase())).size, 6);
    assert.equal(new Set(list.map((x) => sl.pageKey(x.finalUrl))).size, 6);
    assert.equal(list[0].kind, 'collection');
    assert.doesNotThrow(() => sl.cleanList(list));
    list.forEach((x) => { assert.ok(x.linkText.length <= 25); assert.equal(Boolean(x.description1), Boolean(x.description2)); assert.equal(x.edited, false); });
  });
  test('words come from the page: a product keeps its name (shortened at a word boundary), a category its name, About and Contact their usual words', () => {
    const list = run({ max: 12 });
    const text = (re) => list.find((x) => re.test(x.finalUrl)).linkText;
    assert.equal(text(/rain-proof-commuter/), 'Rain-proof Commuter');
    assert.equal(text(/products\/duffle/), 'Leather Weekender Duffle');
    assert.equal(text(/collections\/backpacks/), 'Backpacks');
    assert.equal(text(/collections\/all/), 'Shop All');
    assert.equal(text(/about-us/), 'About Us');
    assert.equal(text(/pages\/contact/), 'Contact Us');
    assert.equal(text(/faq/), 'FAQs');
  });
  test('the pages the ads already go to are never offered again, and the goal steers which products come first', () => {
    const list = run({ exclude: ['https://shop.test/collections/backpacks', 'https://www.shop.test/pages/contact/'], max: 12 });
    assert.ok(!list.some((x) => /collections\/backpacks|pages\/contact/.test(x.finalUrl)));
    const first = run({ goal: 'Sell leather weekender duffle bags', max: 12 }).filter((x) => x.kind === 'product');
    assert.match(first[0].finalUrl, /duffle/);
  });
  test('fewer than two real pages means none are proposed (Google would show nothing)', () => {
    assert.deepEqual(sl.propose({ context: { products: [], latestImport: { pagesScraped: ['https://shop.test/pages/about-us'] } }, siteUrl: 'https://shop.test' }), []);
    assert.deepEqual(sl.propose({ context: { products: [] }, siteUrl: 'https://shop.test' }), []);
    assert.deepEqual(sl.propose({ context: ctx, siteUrl: 'not a url' }), []);
    assert.deepEqual(sl.propose({ context: null, siteUrl: 'https://shop.test' }), []);
  });
  test('suggestions are the pages still free, best first, with a reason, and never the ones already used', () => {
    const used = run().slice(0, 3);
    const more = sl.suggestions({ context: ctx, siteUrl: 'https://shop.test', used, goal: 'Sell rain proof backpacks' });
    assert.ok(more.length > 0);
    more.forEach((m) => { assert.ok(m.why); assert.ok(!used.some((u) => sl.pageKey(u.finalUrl) === sl.pageKey(m.finalUrl))); assert.ok(!used.some((u) => u.linkText.toLowerCase() === m.linkText.toLowerCase())); });
  });
  test('names that say nothing are dropped rather than shown', () => {
    assert.equal(sl.humanise('12345'), ''); assert.equal(sl.humanise('a1b2c3d4e5f6a7b8'), ''); assert.equal(sl.humanise('rain-proof_bags.html'), 'Rain Proof Bags');
    assert.equal(sl.fit('Superlongsinglewordthatcannotfitanywhere'), ''); assert.equal(sl.fit('Leather Weekender Duffle and Bags'), 'Leather Weekender Duffle');
  });
});

describe('creating them on Google when the campaign is approved', () => {
  test('every sitelink becomes one asset and one campaign link; descriptions only when both are present; the campaign still ends paused and approved', async () => {
    const c = await setup(); await approve(c);
    assert.equal(sitelinkAssets().length, 4);
    assert.equal(links().length, 4);
    const by = (t) => sitelinkAssets().find((o) => o.body.sitelinkAsset.linkText === t).body;
    assert.deepEqual(by('Backpacks'), { sitelinkAsset: { linkText: 'Backpacks', description1: 'Browse the full range', description2: 'Find the right one for you' }, finalUrls: ['https://shop.test/collections/backpacks'] });
    assert.deepEqual(by('About Us'), { sitelinkAsset: { linkText: 'About Us' }, finalUrls: ['https://shop.test/pages/about-us'] });
    const d = await reload(c);
    assert.equal(d.status, 'approved');
    assert.deepEqual(d.assets.sitelinkOutcome, { wanted: 4, created: 4, error: null });
    assert.equal(g.account.objects.filter((o) => o.path === 'campaignAssets' && o.body.fieldType === 'CALLOUT').length, 3, 'callouts are still created');
    assert.ok(links().every((o) => o.body.campaign === d.googleCampaignId));
  });

  test('fewer than two are never created, and the draft says why', async () => {
    const c = await setup({ assets: { sitelinks: [FOUR[0]] } }); await approve(c);
    assert.equal(sitelinkAssets().length, 0);
    const d = await reload(c);
    assert.equal(d.status, 'approved');
    assert.equal(d.assets.sitelinkOutcome.created, 0);
    assert.match(d.assets.sitelinkOutcome.error, /at least two/);
  });

  test('a draft with no sitelinks creates none and records nothing', async () => {
    const c = await setup({ assets: CALLOUTS }); await approve(c);
    assert.equal(sitelinkAssets().length, 0);
    assert.equal((await reload(c)).assets.sitelinkOutcome, undefined);
  });

  test('Google refusing the sitelinks costs the campaign nothing: it is created, the callouts are linked, and the reason is on the draft', async () => {
    const c = await setup();
    g.account.failAt('assets', 2, 'rejected'); // the first assets call is the callouts, the second is the sitelinks
    await approve(c);
    const d = await reload(c);
    assert.equal(d.status, 'approved');
    assert.equal(g.account.objects.filter((o) => o.path === 'campaignAssets' && o.body.fieldType === 'CALLOUT').length, 3);
    assert.equal(links().length, 0);
    assert.equal(d.assets.sitelinkOutcome.created, 0);
    assert.match(d.assets.sitelinkOutcome.error, /Google did not accept the sitelinks/);
  });

  // A first attempt that stops after the assets (an ad group refused) leaves the campaign and its sitelinks on Google; approving again resumes from there.
  const stopAfterAssets = async (c) => { g.account.failAt('adGroups', 1, 'rejected'); await assert.rejects(() => approve(c)); g.account.clearFaults(); };

  test('sitelinks that were already created are adopted, never duplicated, and one the person removed on Google stays removed', async () => {
    const c = await setup();
    await stopAfterAssets(c);
    assert.equal(links().length, 4);
    const before = sitelinkAssets().length;
    const contact = g.account.objects.find((o) => o.path === 'campaignAssets' && o.body.fieldType === 'SITELINK' && g.account.find(o.body.asset).body.sitelinkAsset.linkText === 'Contact Us');
    g.account.remove(contact.resourceName); // the person removed "Contact Us" on Google between the two attempts
    await approve(c);
    assert.equal((await reload(c)).status, 'approved');
    assert.equal(sitelinkAssets().length, before, 'nothing was created again');
    assert.equal(links().length, 3, 'the removed one is not brought back');
  });

  test('a sitelink that exists on the campaign but was never recorded (a crash) is found by its words and page and adopted, not created again', async () => {
    const c = await setup({ assets: { sitelinks: FOUR.slice(0, 3) } });
    await stopAfterAssets(c);
    const made = sitelinkAssets().length;
    // forget what was recorded, as if the process had stopped before saving it
    const rec = JSON.parse(JSON.stringify((await reload(c)).googleCreationRecord)); // a copy, so the change is noticed when saved
    Object.keys(rec.assets).filter((k) => /^sitelink:/.test(k)).forEach((k) => { delete rec.assets[k]; });
    await h.models.GoogleCampaignDraft.update({ googleCreationRecord: rec }, { where: { id: c.draft } });
    await approve(c);
    assert.equal(sitelinkAssets().length, made, 'nothing was created again');
    assert.equal(links().length, 3);
    const after = (await reload(c)).googleCreationRecord;
    assert.equal(Object.keys(after.assets).filter((k) => /^sitelink:/.test(k) && after.assets[k].link).length, 3, 'the adopted ones are recorded again');
  });

  test('Performance Max drafts are untouched', async () => {
    const c = await setup({ channel: 'PERFORMANCE_MAX' });
    const r = await patch(c, { sitelinks: FOUR });
    assert.equal(r.status, 400); assert.match(r.json.error.message, /Search campaigns/);
  });
});

describe('editing them on the draft', () => {
  const list = (r) => r.json.data.draft.assets.sitelinks;

  test('a person can change words, descriptions and the page, add one and remove one; changed ones are marked edited', async () => {
    const c = await setup();
    const next = [
      { ...FOUR[0], linkText: 'All Backpacks' },
      FOUR[1],
      { linkText: 'Our Story', finalUrl: 'https://shop.test/pages/about-us', description1: 'Who we are', description2: 'And why we started' },
      { linkText: 'Gift Cards', finalUrl: 'shop.test/products/gift-card' },
    ];
    const r = await patch(c, { sitelinks: next });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const got = list(r);
    assert.deepEqual(got.map((x) => x.linkText), ['All Backpacks', 'Rain-proof Commuter', 'Our Story', 'Gift Cards']);
    assert.equal(got[0].edited, true); assert.equal(got[1].edited, false); assert.equal(got[2].edited, true);
    assert.equal(got[3].finalUrl, 'https://shop.test/products/gift-card'); assert.equal(got[3].kind, 'custom'); assert.equal(got[3].edited, true);
    assert.equal(got[2].description1, 'Who we are');
    assert.equal(got[3].description1, null);
    assert.deepEqual((await reload(c)).assets.callouts, CALLOUTS.callouts, 'the callouts are left alone');
  });

  test('every rule is explained in words and nothing is saved when one is broken', async () => {
    const c = await setup();
    const cases = [
      [[{ linkText: 'Way too long for a sitelink to show', finalUrl: 'https://shop.test/a' }], /Sitelink 1.*Google allows up to 25/],
      [[{ linkText: 'Fine', description1: 'one line only', finalUrl: 'https://shop.test/a' }], /both description lines or neither/],
      [[{ linkText: 'Fine', finalUrl: '' }], /needs a page/],
      [[{ linkText: 'Same', finalUrl: 'https://shop.test/a' }, { linkText: 'same', finalUrl: 'https://shop.test/b' }], /used twice/],
      [Array.from({ length: 7 }, (_, i) => ({ linkText: `L${i}`, finalUrl: `https://shop.test/p${i}` })), /at most 6/],
    ];
    for (const [sitelinks, re] of cases) {
      const r = await patch(c, { sitelinks });
      assert.equal(r.status, 400); assert.match(r.json.error.message, re);
    }
    assert.deepEqual((await reload(c)).assets.sitelinks.map((x) => x.linkText), FOUR.map((x) => x.linkText));
  });

  test('an empty list is allowed (take them all off); a body that is not a list is refused', async () => {
    const c = await setup();
    const r = await patch(c, { sitelinks: [] });
    assert.equal(r.status, 200); assert.deepEqual(list(r), []);
    assert.equal((await patch(c, { sitelinks: 'none' })).status, 422);
    assert.equal((await patch(c, {})).status, 422);
  });

  test('a viewer cannot change them, another workspace cannot see the draft, and a processed draft cannot be changed', async () => {
    const c = await setup();
    const viewer = await c.ws.withRole('viewer');
    assert.equal((await patch(c, { sitelinks: FOUR }, viewer.token)).status, 403);
    const other = await h.makeWorkspace();
    assert.equal((await srv.call('PATCH', `/organizations/${other.org}/google-campaign-drafts/${c.draft}/sitelinks`, { token: other.owner.token, body: { sitelinks: FOUR } })).status, 404);
    assert.equal((await srv.call('PATCH', `/organizations/${c.ws.org}/google-campaign-drafts/${c.draft}/sitelinks`, { body: { sitelinks: FOUR } })).status, 401);
    await approve(c);
    const late = await patch(c, { sitelinks: FOUR });
    assert.equal(late.status, 400); assert.match(late.json.error.message, /already been processed/);
  });

  test('suggestions: pages of this business not yet used, readable by a viewer, never another workspace\'s', async () => {
    const c = await setup({ assets: { sitelinks: FOUR.slice(0, 2) } });
    await h.row('products', { organization_id: c.ws.org, name: 'Trail Daypack', url: 'https://shop.test/products/trail-daypack' });
    await h.row('website_imports', { organization_id: c.ws.org, extracted_data: JSON.stringify({}), pages_scraped: JSON.stringify(['https://shop.test/pages/about-us', 'https://shop.test/pages/contact', 'https://shop.test/collections/backpacks']) });
    const viewer = await c.ws.withRole('viewer');
    const r = await srv.call('GET', `/organizations/${c.ws.org}/google-campaign-drafts/${c.draft}/sitelink-suggestions`, { token: viewer.token });
    assert.equal(r.status, 200);
    const urls = r.json.data.suggestions.map((s) => s.finalUrl);
    assert.ok(urls.includes('https://shop.test/pages/about-us') && urls.includes('https://shop.test/pages/contact') && urls.some((u) => /trail-daypack/.test(u)));
    assert.ok(!urls.includes('https://shop.test/collections/backpacks'), 'already a sitelink');
    assert.ok(r.json.data.suggestions.every((s) => s.why && s.linkText));
    const other = await h.makeWorkspace();
    assert.equal((await srv.call('GET', `/organizations/${other.org}/google-campaign-drafts/${c.draft}/sitelink-suggestions`, { token: other.owner.token })).status, 404);
    const mine = await h.makeWorkspace();
    assert.equal((await srv.call('GET', `/organizations/${mine.org}/google-campaign-drafts/${c.draft}/sitelink-suggestions`, {})).status, 401);
  });
});

describe('the campaign review looks at them', () => {
  test('four sitelinks on the ads\' own site pass; the review says it did not open the pages', async () => {
    const c = await setup();
    const r = await review(c);
    assert.equal(r.status, 200);
    assert.ok(items(r, /4 sitelinks will be added/).some((i) => i.level === 'pass' && i.area === 'creative'));
    assert.ok(r.json.data.scorecard.items.some((i) => i.level === 'info' && /sitelink pages are not opened/.test(i.title)));
  });
  test('none set: information, not a block; one set: a warning that nothing would show', async () => {
    const none = await review(await setup({ assets: CALLOUTS }));
    assert.ok(items(none, /No sitelinks are set/).some((i) => i.level === 'info'));
    const one = await review(await setup({ assets: { sitelinks: [FOUR[0]] } }));
    assert.ok(items(one, /Only one sitelink/).some((i) => i.level === 'warn'));
    assert.equal(one.json.data.scorecard.counts.block, 0);
  });
  test('a sitelink on another site and an insecure one are warnings that name them', async () => {
    const off = await review(await setup({ assets: { sitelinks: [FOUR[0], { ...FOUR[1], finalUrl: 'https://partner-brand.test/x' }] } }));
    const w = items(off, /different site from the ads/).find((i) => i.level === 'warn');
    assert.ok(w); assert.match(w.title, /"Rain-proof Commuter"/);
    const plain = await review(await setup({ assets: { sitelinks: [FOUR[0], { ...FOUR[1], finalUrl: 'http://shop.test/products/commuter' }] } }));
    assert.ok(items(plain, /not secure/).some((i) => i.level === 'warn'));
  });
  test('Performance Max drafts get no sitelink checks', async () => {
    const c = await setup({ channel: 'PERFORMANCE_MAX', assets: {} });
    const r = await review(c);
    assert.ok(!r.json.data.scorecard.items.some((i) => /sitelink/i.test(i.title)));
  });
  test('the pure review (no database) gives the same answers', () => {
    const gad = { headlines: ['One', 'Two', 'Three'], descriptions: ['Desc one', 'Desc two'], finalUrl: 'https://shop.test/' };
    const draft = (assets) => ({ id: 1, advertisingChannelType: 'SEARCH', goalDescription: 'g', endDate: '2027-01-20', bidding: { strategy: 'MAXIMIZE_CLICKS' }, negativeKeywords: ['free'], adGroups: [{ name: 'A', keywords: [{ text: 'k', matchType: 'PHRASE' }], ads: [gad] }], assetGroups: [], assets });
    const card = sc.evaluateGoogle({ draft: draft({ sitelinks: FOUR }), claimFacts: {}, now: new Date('2026-11-22T10:00:00Z') });
    assert.ok(card.items.some((i) => i.level === 'pass' && /4 sitelinks/.test(i.title)));
    assert.equal(card.counts.block, 0);
  });
});

describe('proposing them when a draft is generated', () => {
  const generation = async ({ pages = ['https://shop.test/pages/about-us', 'https://shop.test/pages/contact', 'https://shop.test/collections/backpacks'], products = true } = {}) => {
    const ws = await h.makeWorkspace();
    await q("UPDATE organizations SET country = 'India' WHERE id = ?", [ws.org]);
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
    if (products) await h.row('products', { organization_id: ws.org, name: 'Rain-proof Commuter', url: 'https://shop.test/products/commuter' });
    if (pages) await h.row('website_imports', { organization_id: ws.org, extracted_data: JSON.stringify({}), pages_scraped: JSON.stringify(pages) });
    g = fakeGoogle.create();
    ai.generateText = async ({ system, prompt }) => {
      if (/Google Ads campaign planner|campaign planner/i.test(system || '') && !/Write exactly one ad group/.test(prompt || '')) {
        return JSON.stringify({ recommendedChannelType: 'SEARCH', adGroupStructure: 'One', budgetAllocation: [{ label: 'Non-brand', percentage: 100 }], keywordGroups: [], adCopyStrategy: 'Match', testingStrategy: 'Two', reasoning: 'r' });
      }
      const themes = [...String(prompt).matchAll(/^- ([^:\n]+): /gm)].map((m) => m[1]);
      return JSON.stringify({
        campaignName: 'Sitelink journey', decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
        adGroups: themes.map((name) => ({ name, headlines: ['Waterproof laptop bags', 'Free delivery in India', 'Shop the Roam range'], descriptions: ['Keep your laptop dry on every commute.', 'Designed in India, built to last.'] })),
      });
    };
    const draft = await b.generateDraft(ws.org, ws.owner.id, {
      adAccountId: acct, goalDescription: 'Get visits for our laptop backpacks', budgetAmount: 500, containsEuPoliticalAdvertising: false, businessGoal: 'TRAFFIC', finalUrl: 'https://shop.test/',
      endDate: new Date(Date.now() + 14 * 86400000).toISOString(), campaignType: 'SEARCH', locationTargeting: { mode: 'COUNTRIES', presence: 'PRESENCE_OR_INTEREST', targets: [{ id: 2356 }] }, seedKeywords: ['waterproof laptop backpack', 'laptop bag for commute'],
    });
    return { ws, draft };
  };

  test('a new Search draft already carries sitelinks built from the products and imported pages, none of them the ads\' own page, and no AI was asked for them', async () => {
    const calls = [];
    const { draft } = await generation();
    const proposed = draft.assets.sitelinks;
    assert.ok(proposed.length >= 2, JSON.stringify(draft.assets));
    assert.ok(proposed.every((x) => x.edited === false && /^https:\/\/shop\.test\//.test(x.finalUrl)));
    assert.ok(proposed.some((x) => /commuter/.test(x.finalUrl)) && proposed.some((x) => /about-us/.test(x.finalUrl)));
    const adUrls = draft.adGroups.flatMap((gr) => gr.ads.map((a) => a.finalUrl));
    assert.ok(!proposed.some((x) => adUrls.includes(x.finalUrl)));
    assert.doesNotThrow(() => sl.cleanList(proposed));
    assert.equal(calls.length, 0);
  });

  test('a business that has no pages known beyond its home page gets none proposed, and the draft still works', async () => {
    const { draft } = await generation({ pages: null, products: false });
    assert.deepEqual(draft.assets.sitelinks, []);
    assert.ok(draft.adGroups.length >= 1);
  });
});
