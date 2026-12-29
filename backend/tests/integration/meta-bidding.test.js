// Meta bidding, the conversion window, language targeting and per-card carousel links: built from the AI's intent and the account's own results, edited by a person,
// and sent to Meta exactly as it is documented. Meta is the in-memory fake, which refuses a request that breaks Meta's own bidding rules.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const b = require('../../src/services/campaignBuilder.service');
const languages = require('../../src/services/metaLanguages.service');
const { Creative, Carousel, CampaignDraft, CampaignDraftAd } = h.models;

let srv; let meta;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGen = ai.generateText;
afterEach(() => { ai.generateText = realGen; if (meta) meta.restore(); meta = null; languages.clearCache(); });

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];

// ---------------------------------------------------------------- generating a draft
const answer = (pick, extra = {}) => JSON.stringify({
  name: 'Sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO',
  decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
  adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: pick, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
  ...extra,
});
const generating = async ({ history = null, extra = {}, metaOpts = {}, over = {} } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId], ...metaOpts });
  const c = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: '1:1', status: 'completed', quality: { review: { status: 'ok', accepted: true, issues: [], score: 5 } }, imageUrl: 'https://img.example.test/g.png', reviewed: true });
  if (history) {
    const camp = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: basics.acct });
    await h.row('meta_campaign_daily_insights', { campaign_id: camp, date: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10), ...history });
  }
  let sawPrompt = '';
  ai.generateText = async ({ system, prompt }) => { if (/building a concrete/i.test(system || '')) { sawPrompt = `${system}\n${prompt}`; return answer(c.id, typeof extra === 'function' ? extra(c.id) : extra); } return '[]'; };
  const end = new Date(Date.now() + 10 * 86400000).toISOString();
  const draft = await b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more backpacks', budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: end, adsPerAdSet: 1, ...over });
  return { ws, basics, draft, prompt: () => sawPrompt };
};
const HISTORY = { spend: 400, clicks: 200, impressions: 9000, purchases: 0, leads: 0, revenue: 0 }; // 2.00 per click

describe('generating a draft: the AI says what to aim for, the account\'s results set the number', () => {
  test('the AI is told what it may and may not decide about bidding', async () => {
    const c = await generating();
    assert.match(c.prompt(), /"bidding": \{"goal"/); assert.match(c.prompt(), /NEVER write an amount/); assert.match(c.prompt(), /SEVEN_DAY_CLICK/); assert.match(c.prompt(), /Never guess from the country/);
  });
  test('an AI that asks for a cost target gets one worked out from this account\'s own cost per result', async () => {
    const c = await generating({ history: HISTORY, extra: { bidding: { goal: 'COST_TARGET', why: 'The shop has steady results.' } } });
    assert.equal(c.draft.bidStrategy, 'COST_TARGET'); assert.equal(Number(c.draft.bidAmount), 2.2); // 400 / 200 = 2.00, plus 10%
    assert.equal(c.draft.biddingReason.source, 'ai'); assert.match(c.draft.biddingReason.lines[0], /2\.2 INR/); assert.equal(c.draft.biddingReason.aiWhy, 'The shop has steady results.');
  });
  test('a number the AI writes is never used', async () => {
    const c = await generating({ history: HISTORY, extra: { bidding: { goal: 'COST_TARGET', amount: 0.01, bidAmount: 0.01 }, bidAmount: 0.01 } });
    assert.equal(Number(c.draft.bidAmount), 2.2);
  });
  test('no history: highest volume, with the reason on the draft', async () => {
    const c = await generating({ extra: { bidding: { goal: 'COST_TARGET' } } });
    assert.equal(c.draft.bidStrategy, 'HIGHEST_VOLUME'); assert.equal(c.draft.bidAmount, null);
    assert.match(c.draft.biddingReason.lines[0], /about 15 results.*has 0.*stays on Highest volume/); assert.equal(c.draft.biddingReason.source, 'rules');
  });
  test('an AI that says nothing, asks for a bid cap, or writes nonsense gets highest volume', async () => {
    for (const bidding of [undefined, { goal: 'BID_CAP' }, { goal: 7 }, 'COST_TARGET']) assert.equal((await generating({ history: HISTORY, extra: bidding === undefined ? {} : { bidding } })).draft.bidStrategy, 'HIGHEST_VOLUME');
  });
  test('a return target is refused for a traffic campaign even with history', async () => {
    const c = await generating({ history: HISTORY, extra: { bidding: { goal: 'RETURN_TARGET' } } });
    assert.equal(c.draft.bidStrategy, 'HIGHEST_VOLUME'); assert.match(c.draft.biddingReason.lines[0], /only applies to sales/);
  });
  test('a conversion window for a traffic campaign is ignored and says so', async () => {
    const c = await generating({ extra: { attributionWindow: 'ONE_DAY_CLICK' } });
    assert.equal(c.draft.attributionWindow, null); assert.ok(c.draft.biddingReason.lines.some((l) => /only applies/.test(l)));
  });
  test('languages: found on Meta, saved on the campaign and in every ad set\'s targeting', async () => {
    const c = await generating({ extra: { languages: ['hindi', 'Klingon', 'English'] } });
    assert.deepEqual(c.draft.languages, [{ name: 'Hindi', ids: [46] }, { name: 'English', ids: [6, 24] }]); // an exact match, or "Name (Region)"; never "English Pidgin"
    assert.deepEqual(c.draft.adSets[0].targeting.locales, [46, 6, 24]);
    assert.ok(c.draft.biddingReason.lines.some((l) => /speak Hindi, English/.test(l)));
    assert.ok(meta.state.gets.some((g) => /\/search$/.test(g.url) && g.params.type === 'adlocale' && g.params.q === 'Hindi'));
    assert.ok(!meta.state.gets.some((g) => g.params && g.params.q === 'Klingon'), 'a name that is not on the list never reaches Meta');
  });
  test('a language lookup that fails leaves the ads unrestricted and says so, instead of failing the draft', async () => {
    const c = await generating({ extra: { languages: ['Hindi'] }, metaOpts: { localeFails: true } });
    assert.equal(c.draft.languages, null); assert.equal(c.draft.adSets[0].targeting.locales, undefined);
    assert.ok(c.draft.biddingReason.lines.some((l) => /could not confirm the language/.test(l)));
  });
  test('locales the AI wrote straight into targeting are removed', async () => {
    const c = await generating({ extra: (id) => ({ adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, locales: [999] }, placement: 'AUTOMATIC',
      ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: id, hookType: 'question', angle: 'benefit', offer: 'none' }] }] }) });
    assert.equal(c.draft.adSets[0].targeting.locales, undefined);
  });
});

// ---------------------------------------------------------------- approval: what Meta receives
const adsets = () => meta.state.posts.filter((p) => p.kind === 'adsets').map((p) => p.params);
const campaigns = () => meta.state.posts.filter((p) => p.kind === 'campaigns').map((p) => p.params);

const approvable = async ({ objective = 'OUTCOME_TRAFFIC', vals = {}, goal = 'LINK_CLICKS', sets = 1, pixel = false } = {}) => {
  const ws = await h.makeWorkspace({ website: 'https://brand.example.com' });
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  if (pixel) await q('UPDATE meta_ad_accounts SET primary_pixel_id = ? WHERE id = ?', ['px_1', basics.acct]);
  const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets, ads: 1, vals: { objective, ...vals } });
  await q('UPDATE campaign_draft_ad_sets SET optimization_goal = ? WHERE campaign_draft_id = ?', [goal, draft]);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  return { ws, basics, draft };
};
const approve = (c) => b.approveDraft(c.ws.org, c.ws.owner.id, c.draft);

describe('approval: what is sent to Meta', () => {
  test('an untouched draft is sent exactly as before: highest volume, no amount, no window', async () => {
    const c = await approvable(); await approve(c);
    const p = adsets()[0];
    assert.equal(p.bid_strategy, 'LOWEST_COST_WITHOUT_CAP'); assert.ok(!('bid_amount' in p) && !('bid_constraints' in p) && !('attribution_spec' in p));
    assert.ok(!('bid_strategy' in campaigns()[0]));
  });
  test('a cost target with separate budgets: the strategy and the amount (in cents) on the ad set', async () => {
    const c = await approvable({ vals: { bid_strategy: 'COST_TARGET', bid_amount: 2.2 } }); await approve(c);
    assert.equal(adsets()[0].bid_strategy, 'COST_CAP'); assert.equal(adsets()[0].bid_amount, 220); assert.ok(!('bid_strategy' in campaigns()[0]));
  });
  test('a cost target under one pooled budget: the strategy on the campaign, the amount on the ad set', async () => {
    const c = await approvable({ sets: 2, vals: { bid_strategy: 'COST_TARGET', bid_amount: 2.2, budget_strategy: 'CBO' } }); await approve(c);
    assert.equal(campaigns()[0].bid_strategy, 'COST_CAP');
    for (const p of adsets()) { assert.equal(p.bid_amount, 220); assert.ok(!('bid_strategy' in p)); }
  });
  test('a bid cap', async () => {
    const c = await approvable({ vals: { bid_strategy: 'BID_CAP', bid_amount: 3.5 } }); await approve(c);
    assert.equal(adsets()[0].bid_strategy, 'LOWEST_COST_WITH_BID_CAP'); assert.equal(adsets()[0].bid_amount, 350);
  });
  test('a return target: optimised for value, the floor scaled by 10000, no amount', async () => {
    const c = await approvable({ objective: 'OUTCOME_SALES', goal: 'VALUE', pixel: true, vals: { bid_strategy: 'RETURN_TARGET', roas_floor: 3.2 } }); await approve(c);
    const p = adsets()[0];
    assert.equal(p.optimization_goal, 'VALUE'); assert.equal(p.bid_strategy, 'LOWEST_COST_WITH_MIN_ROAS'); assert.equal(p.bid_constraints, '{"roas_average_floor":32000}'); assert.ok(!('bid_amount' in p));
    assert.equal(JSON.parse(p.promoted_object).custom_event_type, 'PURCHASE');
  });
  test('the conversion window goes to Meta for a conversion goal, and languages ride in the targeting', async () => {
    const c = await approvable({ objective: 'OUTCOME_SALES', goal: 'OFFSITE_CONVERSIONS', pixel: true, vals: { attribution_window: 'SEVEN_DAY_CLICK_ONE_DAY_VIEW' } });
    await q('UPDATE campaign_draft_ad_sets SET targeting = ? WHERE campaign_draft_id = ?', [JSON.stringify({ geo_locations: { countries: ['US'] }, locales: [46] }), c.draft]);
    await approve(c);
    const p = adsets()[0];
    assert.equal(p.attribution_spec, '[{"event_type":"CLICK_THROUGH","window_days":7},{"event_type":"VIEW_THROUGH","window_days":1}]');
    assert.deepEqual(JSON.parse(p.targeting).locales, [46]);
  });
  test('an inconsistent draft is refused before anything reaches Meta', async () => {
    for (const vals of [{ bid_strategy: 'COST_TARGET', bid_amount: null }, { bid_strategy: 'RETURN_TARGET', roas_floor: 2 }]) {
      const c = await approvable({ vals });
      await assert.rejects(() => approve(c), /Nothing was created on Meta\. Change the bidding/);
      assert.equal(meta.state.posts.length, 0);
    }
  });
});

// ---------------------------------------------------------------- the person edits it
const patch = (c, body, token) => srv.call('PATCH', `/organizations/${c.ws.org}/campaign-drafts/${c.draft}/bidding`, { token: token || c.ws.owner.token, body });
const reload = (c) => CampaignDraft.findByPk(c.draft);
const goals = async (c) => (await q('SELECT optimization_goal g FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?', [c.draft])).map((r) => r.g);

describe('a person changes the bidding on the draft', () => {
  test('a cost target is saved with the reason "you set this yourself", and what Meta then receives matches', async () => {
    const c = await approvable();
    const r = await patch(c, { bidStrategy: 'COST_TARGET', bidAmount: 4.5 });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = await reload(c);
    assert.equal(d.bidStrategy, 'COST_TARGET'); assert.equal(Number(d.bidAmount), 4.5); assert.equal(d.biddingReason.source, 'person');
    await approve(c);
    assert.equal(adsets()[0].bid_amount, 450);
  });
  test('each mistake is refused in words and changes nothing', async () => {
    const c = await approvable();
    for (const [body, pattern] of [
      [{ bidStrategy: 'COST_TARGET' }, /Enter the cost per result/], [{ bidStrategy: 'COST_TARGET', bidAmount: 999 }, /more than the whole daily budget/],
      [{ bidStrategy: 'RETURN_TARGET', roasFloor: 2 }, /only applies to sales/], [{ attributionWindow: 'SEVEN_DAY_CLICK' }, /only applies to a campaign optimised for purchases/],
    ]) { const r = await patch(c, body); assert.equal(r.status, 400, JSON.stringify(body)); assert.match(r.json.error.message, pattern); }
    assert.equal((await reload(c)).bidStrategy, 'HIGHEST_VOLUME');
    assert.equal((await patch(c, { bidStrategy: 'FREE_MONEY' })).status, 422);
    assert.equal((await patch(c, {})).status, 422);
  });
  test('switching a sales campaign to a return target moves its ad sets to value optimisation, and back again', async () => {
    const c = await approvable({ objective: 'OUTCOME_SALES', goal: 'OFFSITE_CONVERSIONS', pixel: true, sets: 2 });
    assert.equal((await patch(c, { bidStrategy: 'RETURN_TARGET', roasFloor: 2.5 })).status, 200);
    assert.deepEqual(await goals(c), ['VALUE', 'VALUE']); assert.equal(Number((await reload(c)).roasFloor), 2.5);
    assert.equal((await patch(c, { bidStrategy: 'HIGHEST_VOLUME' })).status, 200);
    assert.deepEqual(await goals(c), ['OFFSITE_CONVERSIONS', 'OFFSITE_CONVERSIONS']); const d = await reload(c); assert.equal(d.roasFloor, null); assert.equal(d.bidAmount, null);
  });
  test('a conversion window can be set and cleared on a sales campaign', async () => {
    const c = await approvable({ objective: 'OUTCOME_SALES', goal: 'OFFSITE_CONVERSIONS', pixel: true });
    assert.equal((await patch(c, { attributionWindow: 'ONE_DAY_CLICK' })).status, 200); assert.equal((await reload(c)).attributionWindow, 'ONE_DAY_CLICK');
    assert.equal((await patch(c, { attributionWindow: 'DEFAULT' })).status, 200); assert.equal((await reload(c)).attributionWindow, null);
    assert.equal((await patch(c, { attributionWindow: 'THIRTY_DAYS' })).status, 422);
  });
  test('languages: chosen from the list, found on Meta, written into every ad set; refused names, a failed lookup and clearing', async () => {
    const c = await approvable({ sets: 2 });
    assert.equal((await patch(c, { languages: ['Hindi', 'Tamil'] })).status, 200);
    assert.deepEqual((await reload(c)).languages, [{ name: 'Hindi', ids: [46] }, { name: 'Tamil', ids: [52] }]);
    for (const row of await q('SELECT targeting FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?', [c.draft])) assert.deepEqual((typeof row.targeting === 'string' ? JSON.parse(row.targeting) : row.targeting).locales, [46, 52]);
    const bad = await patch(c, { languages: ['Hindi', 'Klingon'] });
    assert.equal(bad.status, 400); assert.match(bad.json.error.message, /Choose from the languages offered/);
    assert.deepEqual((await reload(c)).languages, [{ name: 'Hindi', ids: [46] }, { name: 'Tamil', ids: [52] }], 'a refused change leaves the saved languages alone');
    assert.equal((await patch(c, { languages: [] })).status, 200); assert.equal((await reload(c)).languages, null);
    for (const row of await q('SELECT targeting FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?', [c.draft])) assert.equal((typeof row.targeting === 'string' ? JSON.parse(row.targeting) : row.targeting).locales, undefined);
    meta.restore(); meta = fake.create({ localeFails: true }); languages.clearCache();
    const down = await patch(c, { languages: ['Hindi'] }); assert.equal(down.status, 502); assert.match(down.json.error.message, /Try again/);
  });
  test('Meta having no such language is refused rather than dropped', async () => {
    const c = await approvable(); meta.restore(); meta = fake.create({ locales: { Hindi: [] } });
    const r = await patch(c, { languages: ['Hindi'] }); assert.equal(r.status, 400); assert.match(r.json.error.message, /no language called "Hindi"/);
  });
  test('a viewer, another business and an approved draft are all refused', async () => {
    const c = await approvable(); const viewer = await c.ws.withRole('viewer');
    assert.equal((await patch(c, { bidStrategy: 'BID_CAP', bidAmount: 2 }, viewer.token)).status, 403);
    const other = await h.makeWorkspace();
    assert.equal((await patch(c, { bidStrategy: 'BID_CAP', bidAmount: 2 }, other.owner.token)).status, 404);
    await q("UPDATE campaign_drafts SET status = 'approved' WHERE id = ?", [c.draft]);
    const r = await patch(c, { bidStrategy: 'BID_CAP', bidAmount: 2 }); assert.equal(r.status, 400); assert.match(r.json.error.message, /already been approved/);
    assert.equal((await reload(c)).bidStrategy, 'HIGHEST_VOLUME');
  });
});

// ---------------------------------------------------------------- carousel cards
const SLIDES = [
  { heading: 'Rain-proof Commuter Backpack', body: 'Stays dry', imageUrl: 'https://img.example.test/s1.png' },
  { heading: 'Our story', body: 'Since 2010', imageUrl: 'https://img.example.test/s2.png' },
  { heading: 'Weekend Duffel Bag', body: '', imageUrl: 'https://img.example.test/s3.png' },
];
const withCarousel = async ({ slides = SLIDES } = {}) => {
  const c = await approvable();
  await h.row('products', { organization_id: c.ws.org, name: 'Commuter Backpack', url: 'https://brand.example.com/products/commuter' });
  await h.row('products', { organization_id: c.ws.org, name: 'Weekend Duffel Bag', url: 'https://brand.example.com/products/duffel' });
  const car = await Carousel.create({ organizationId: c.ws.org, topic: 't', coverHeadline: 'x', coverImageUrl: 'https://img.example.test/cover.png', cta: 'x', slides, plan: {}, engineVersion: 2, status: 'completed' });
  const ad = await CampaignDraftAd.findOne({ include: [{ model: h.models.CampaignDraftAdSet, as: 'adSet', where: { campaignDraftId: c.draft } }] });
  await h.passImages(c.ws.org, 'carousel', car.id);
  return { ...c, car, ad };
};
const swapTo = (c) => b.updateDraftAdCreative(c.ws.org, c.ws.owner.id, c.ad.id, { creativeSourceType: 'carousel', creativeSourceId: c.car.id });
const cardPatch = (c, links, token) => srv.call('PATCH', `/organizations/${c.ws.org}/campaign-drafts/ads/${c.ad.id}/card-links`, { token: token || c.ws.owner.token, body: { links } });
const cardsOf = (draft) => draft.adSets[0].ads[0].cards;
const childLinks = () => meta.state.posts.filter((p) => p.kind === 'adcreatives').flatMap((p) => JSON.parse(p.params.object_story_spec).link_data.child_attachments.map((x) => x.link));

describe('carousel cards each lead to their own page', () => {
  test('choosing a carousel proposes a page for the cards that name a product, and only those', async () => {
    const c = await withCarousel(); await swapTo(c);
    const links = (await CampaignDraftAd.findByPk(c.ad.id)).cardLinks;
    assert.deepEqual(links, [{ url: 'https://brand.example.com/products/commuter', source: 'products' }, null, { url: 'https://brand.example.com/products/duffel', source: 'products' }]);
    const draft = await b.getDraft(c.ws.org, c.ws.owner.id, c.draft);
    assert.deepEqual(cardsOf(draft).map((x) => [x.heading, x.link, x.source]), [['Rain-proof Commuter Backpack', 'https://brand.example.com/products/commuter', 'products'], ['Our story', null, null], ['Weekend Duffel Bag', 'https://brand.example.com/products/duffel', 'products']]);
  });
  test('approval sends each card its own page, and the ad\'s link for a card with none', async () => {
    const c = await withCarousel(); await swapTo(c); await approve(c);
    assert.deepEqual(childLinks(), ['https://brand.example.com/products/commuter', 'https://brand.example.com', 'https://brand.example.com/products/duffel']);
  });
  test('the person changes a card\'s page; one they did not touch keeps saying where it came from', async () => {
    const c = await withCarousel(); await swapTo(c);
    const r = await cardPatch(c, ['https://brand.example.com/products/commuter', 'brand.example.com/pages/about', '']);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const links = (await CampaignDraftAd.findByPk(c.ad.id)).cardLinks;
    assert.deepEqual(links, [{ url: 'https://brand.example.com/products/commuter', source: 'products' }, { url: 'https://brand.example.com/pages/about', source: 'person' }, null]);
    assert.deepEqual(cardsOf(r.json.data.draft).map((x) => x.link), ['https://brand.example.com/products/commuter', 'https://brand.example.com/pages/about', null]);
    await approve(c);
    assert.deepEqual(childLinks(), ['https://brand.example.com/products/commuter', 'https://brand.example.com/pages/about', 'https://brand.example.com']);
  });
  test('a card can lead to another site, like an ad can', async () => {
    const c = await withCarousel(); await swapTo(c);
    assert.equal((await cardPatch(c, ['', '', 'https://other-shop.example.org/duffel'])).status, 200);
  });
  test('each mistake is refused in words and nothing changes', async () => {
    const c = await withCarousel(); await swapTo(c);
    const before = JSON.stringify((await CampaignDraftAd.findByPk(c.ad.id)).cardLinks);
    for (const [links, pattern] of [[['a.com'], /one link for each of the 3 cards/], [['', 'javascript:alert(1)', ''], /Card 2:/], [['', '', 'http://localhost/x'], /Card 3:/]]) {
      const r = await cardPatch(c, links); assert.equal(r.status, 400, JSON.stringify(links)); assert.match(r.json.error.message, pattern);
    }
    assert.equal(JSON.stringify((await CampaignDraftAd.findByPk(c.ad.id)).cardLinks), before);
  });
  test('only a carousel ad has cards, and a viewer, another business and an approved draft are refused', async () => {
    const c = await withCarousel();
    const plain = await cardPatch(c, []); assert.equal(plain.status, 400); assert.match(plain.json.error.message, /Only a carousel ad/);
    await swapTo(c);
    const viewer = await c.ws.withRole('viewer'); assert.equal((await cardPatch(c, ['', '', ''], viewer.token)).status, 403);
    const other = await h.makeWorkspace(); assert.equal((await cardPatch(c, ['', '', ''], other.owner.token)).status, 404);
    await q("UPDATE campaign_drafts SET status = 'approved' WHERE id = ?", [c.draft]);
    assert.match((await cardPatch(c, ['', '', ''])).json.error.message, /already been approved/);
  });
  test('swapping to another creative clears the card links, because the cards are different', async () => {
    const c = await withCarousel(); await swapTo(c);
    assert.ok((await CampaignDraftAd.findByPk(c.ad.id)).cardLinks);
    const pic = await Creative.create({ organizationId: c.ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: '1:1', status: 'completed', quality: { review: { status: 'ok', accepted: true, issues: [], score: 5 } }, imageUrl: 'https://img.example.test/other.png', reviewed: true });
    await b.updateDraftAdCreative(c.ws.org, c.ws.owner.id, c.ad.id, { creativeSourceType: 'creative', creativeSourceId: pic.id });
    assert.equal((await CampaignDraftAd.findByPk(c.ad.id)).cardLinks, null);
  });
  test('a carousel with no matching product gets no proposals and every card uses the ad\'s link', async () => {
    const c = await withCarousel({ slides: [{ heading: 'Hello', body: '', imageUrl: 'https://img.example.test/a.png' }, { heading: 'World', body: '', imageUrl: 'https://img.example.test/b.png' }] }); await swapTo(c);
    assert.equal((await CampaignDraftAd.findByPk(c.ad.id)).cardLinks, null);
    await approve(c);
    assert.deepEqual(childLinks(), ['https://brand.example.com', 'https://brand.example.com']);
  });
});

// ---------------------------------------------------------------- the review
const pageCheck = require('../../src/services/pageCheck.service');
const review = (c) => srv.call('GET', `/organizations/${c.ws.org}/campaign-drafts/${c.draft}/review`, { token: c.ws.owner.token });
const itemsOf = (r, area) => r.json.data.scorecard.items.filter((i) => i.area === area);

describe('the campaign review says how the campaign bids', () => {
  test('highest volume passes with its reason; nothing is blocked by any bidding choice', async () => {
    const c = await approvable({ vals: { bidding_reason: JSON.stringify({ source: 'rules', lines: ['Bidding stays on Highest volume.'] }) } });
    const r = await review(c);
    assert.ok(itemsOf(r, 'budget').some((i) => i.level === 'pass' && /Highest volume/.test(i.title) && /stays on Highest volume/.test(i.detail)));
    assert.equal(r.json.data.scorecard.counts.block, 0);
  });
  test('a cost target is explained honestly, and warned about when the budget is too thin for it', async () => {
    const c = await approvable({ vals: { bid_strategy: 'COST_TARGET', bid_amount: 5 } }); // 20 a day affords 4 results at 5
    const ok = itemsOf(await review(c), 'budget').find((i) => /Cost target/.test(i.title));
    assert.equal(ok.level, 'info'); assert.match(ok.title, /5 USD/); assert.match(ok.detail, /does not guarantee/);
    const t = await approvable({ vals: { bid_strategy: 'COST_TARGET', bid_amount: 15 } });
    const w = itemsOf(await review(t), 'budget').find((i) => i.level === 'warn');
    assert.match(w.title, /cost target of 15 USD is high for the daily budget/); assert.match(w.fix, /Highest volume/);
    assert.equal((await review(t)).json.data.scorecard.counts.block, 0);
  });
  test('a bid cap is always warned about, a return target says what it needs, a window and languages are stated', async () => {
    const cap = await approvable({ vals: { bid_strategy: 'BID_CAP', bid_amount: 2 } });
    assert.ok(itemsOf(await review(cap), 'budget').some((i) => i.level === 'warn' && /Bid cap/.test(i.title) && /barely show/.test(i.detail)));
    const ret = await approvable({ objective: 'OUTCOME_SALES', goal: 'VALUE', pixel: true, vals: { bid_strategy: 'RETURN_TARGET', roas_floor: 3 } });
    const rr = await review(ret);
    assert.ok(itemsOf(rr, 'budget').some((i) => i.level === 'info' && /at least 3x/.test(i.title) && /reported to Meta with their value/.test(i.detail)));
    const more = await approvable({ objective: 'OUTCOME_SALES', goal: 'OFFSITE_CONVERSIONS', pixel: true, vals: { attribution_window: 'ONE_DAY_CLICK', languages: JSON.stringify([{ name: 'Hindi', ids: [46] }]) } });
    const mr = await review(more);
    assert.ok(itemsOf(mr, 'conversion').some((i) => /1 day after a click/.test(i.title)));
    assert.ok(itemsOf(mr, 'audience').some((i) => /speak Hindi/.test(i.title)));
  });
  test('the pages each carousel card leads to are opened too, and named by ad and card', async () => {
    const c = await withCarousel(); await swapTo(c);
    const seen = [];
    pageCheck.useProbe(async (u) => { seen.push(u); return u.endsWith('/duffel') ? { status: 404, finalUrl: u } : { status: 200, finalUrl: u }; });
    try {
      const r = await review(c);
      assert.ok(seen.includes('https://brand.example.com/products/commuter') && seen.includes('https://brand.example.com/products/duffel'));
      const w = itemsOf(r, 'landing').find((i) => i.level === 'warn');
      assert.match(w.title, /card 3/); assert.equal(r.json.data.scorecard.counts.block, 0);
    } finally { pageCheck.useProbe(null); }
  });
});
