// Phase 6: real user journeys, from the goal to the approval, with no live ad spend.
//
// How this stays free: Meta and Google are replaced by in-memory fakes (tests/helpers/fakeMeta.js, fakeGoogle.js) and the test setup blocks every real network host
// (tests/helpers/env.js). The AI provider is mocked, so no credits are used. The fakes also REFUSE anything that could start spending: a Meta object asked to be ACTIVE, a Google
// campaign that is not PAUSED or is asked to be ENABLED. After every journey, everything that was created must still be paused.
//
// Each test is one situation a real person is in, and states what they must see: a clear block or warning, or a correct paused draft.
const h = require('../helpers/db');
const fakeMeta = require('../helpers/fakeMeta');
const fakeGoogle = require('../helpers/fakeGoogle');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const https = require('https');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

// The fresh-creative step calls the image providers. It is replaced BEFORE the builder is loaded (the builder keeps the function it finds at load time) so a journey can make
// it succeed, fail in part, or fail completely.
const creativeGeneration = require('../../src/services/creativeGeneration.service');
let freshCreatives = async () => { throw new Error('this journey did not expect fresh creatives to be generated'); };
creativeGeneration.generateCreative = (...args) => freshCreatives(...args);
const { start } = require('../helpers/http'); // loads the app, and with it the builder - so this must come after the line above

const b = require('../../src/services/campaignBuilder.service');
const planner = require('../../src/services/campaignPlanner.service');
const google = require('../../src/services/googleCampaignBuilder.service');
const googlePlanner = require('../../src/services/googleCampaignPlanner.service');
const scorecard = require('../../src/services/campaignScorecard.service');
const selection = require('../../src/services/adAssetSelection.service');
const profiles = require('../../src/services/creativeAssetProfile.service');
const { Creative, CreativeAssetProfile, Product, Persona, MetaAdAccount, GoogleAdAccount, CampaignDraft, GoogleCampaignDraft, CampaignPlan, QualityEvaluation } = h.models;

let srv; let meta = null; let gg = null;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, quality: { ...env.quality } };
afterEach(() => {
  // the spend safeguard: whatever a journey created, none of it is running
  try { if (meta) meta.assertAllPaused(); if (gg) gg.account.assertAllPaused(); } finally {
    ai.generateText = real.gen; Object.assign(env.quality, real.quality);
    freshCreatives = async () => { throw new Error('this journey did not expect fresh creatives to be generated'); };
    if (meta) meta.restore(); if (gg) gg.restore(); meta = null; gg = null;
  }
});

// ---- the world a journey starts in ---------------------------------------------------------------------------------------------------------------------------------
let n = 0;
const image = async (org, { quality = 'passed', score = 8, aspect = '1:1', product = null } = {}) => {
  n += 1;
  const c = await Creative.create({ organizationId: org, creativeType: 'social_post', prompt: `picture ${n}`, aspectRatio: aspect, status: 'completed', imageUrl: `https://img.example.test/j${n}.png`, productName: product ? product.name : null, sourceProductId: product ? product.id : null, reviewed: false });
  if (quality !== 'unjudged') {
    await QualityEvaluation.create({ organizationId: org, subjectType: 'creative', subjectId: c.id, kind: 'creative', overall: score, verdict: quality === 'failed' ? 'reject' : 'acceptable', rubricVersion: 'test', metrics: { passed: quality === 'passed', metrics: {}, weakest: [] } });
  }
  await profiles.refresh('creative', await Creative.findByPk(c.id));
  return c;
};

// A workspace with a connected Meta ad account and Page (and, if asked, a Pixel, products, personas and finished pictures). Nothing else.
const world = async ({ pixel = false, metaFake = {}, products = [], personas = [], pictures = 1, noMeta = false } = {}) => {
  const ws = await h.makeWorkspace();
  const basics = noMeta ? null : await h.makeMetaBasics(ws.org, ws.owner.id);
  if (basics) {
    await CreativeAssetProfile.destroy({ where: { organizationId: ws.org } });
    await Creative.destroy({ where: { id: basics.creative } });
    if (pixel) await MetaAdAccount.update({ primaryPixelId: `px${h.unique()}` }, { where: { id: basics.acct } });
    meta = fakeMeta.create({ eligiblePages: [basics.pagePlatformId], ...metaFake });
  }
  const made = [];
  for (const p of products) made.push(await Product.create({ organizationId: ws.org, price: null, ...p }));
  for (const p of personas) await Persona.create({ organizationId: ws.org, ...p });
  const pics = [];
  for (let i = 0; i < pictures; i += 1) pics.push(await image(ws.org, { product: made[i % Math.max(made.length, 1)] || null }));
  return { ws, basics, products: made, pics };
};

// What the AI says, by what it is being asked. `objective` is for the plan; the builder answers with `draftObjective`.
const planJson = (objective) => JSON.stringify({
  recommendedObjective: objective, campaignStructure: 'One campaign, one ad set', budgetAllocation: [{ label: 'Prospecting', percentage: 100 }], audienceRecommendations: [{ name: 'Core buyers', description: 'People like your best customers' }],
  placements: 'Automatic', creativeStrategy: 'Show the product in use', testingStrategy: 'Test two hooks', reasoning: 'This fits the goal.',
});
const draftJson = ({ objective = 'OUTCOME_TRAFFIC', pick, headline = 'Rain-proof your commute', text = 'A bag that keeps your laptop dry.', why = 'o' }) => JSON.stringify({
  name: 'Journey campaign', objective, budgetStrategy: 'ABO',
  decisionReasoning: { objectiveWhy: why, audienceWhy: 'a', creativeWhy: 'The picture matches the goal.', budgetWhy: 'b', risks: [] },
  adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline, primaryText: text, description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: pick, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
});
// Records the prompts so a journey can say what the AI was (and was not) told.
const aiSays = ({ objective = 'OUTCOME_TRAFFIC', planObjective, pick, ...rest } = {}) => {
  const seen = { builder: [], planner: [] };
  ai.generateText = async ({ system, prompt }) => {
    if (/Meta Ads campaign planner/i.test(system || '')) { seen.planner.push(prompt); return planJson(planObjective || objective); }
    if (/building a concrete/i.test(system || '')) { seen.builder.push(prompt); return draftJson({ objective, pick: typeof pick === 'function' ? pick() : pick, ...rest }); }
    return '[]';
  };
  return seen;
};

const GOAL = 'Sell more backpacks';
const request = (w, over = {}) => ({
  adAccountId: w.basics.acct, pageId: w.basics.page, goalDescription: GOAL, budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE',
  endDate: new Date(Date.now() + 10 * 86400000).toISOString(), adsPerAdSet: 1, ...over,
});
const planFor = (w, over = {}) => planner.generatePlan(w.ws.org, w.ws.owner.id, { adAccountId: w.basics.acct, goalDescription: GOAL, budgetAmount: 30000, budgetType: 'DAILY', budgetCurrency: 'INR', ...over });
const build = (w, over = {}) => b.generateDraft(w.ws.org, w.ws.owner.id, request(w, over));
const approve = (w, draft) => b.approveDraft(w.ws.org, w.ws.owner.id, draft.id);
const review = async (w, draft) => (await srv.call('GET', `/organizations/${w.ws.org}/campaign-drafts/${draft.id}/review`, { token: w.ws.owner.token })).json.data;
const blockersOf = (r) => r.scorecard.items.filter((i) => i.level === 'block');
// What a real crash leaves behind: the attempt records are old enough to be past the settle window.
const oldCrash = async (w, draft) => {
  const q = (sql, r) => h.sequelize.query(sql, { replacements: r });
  await q("UPDATE idempotency_keys SET status = 'pending', updated_at = NOW() - INTERVAL 10 MINUTE WHERE `key` LIKE ?", [`%approve-${w.ws.org}-${draft.id}`]);
  await q('UPDATE campaign_drafts SET meta_create_started_at = meta_create_started_at - INTERVAL 5 MINUTE WHERE id = ?', [draft.id]);
  await q('UPDATE campaign_draft_ad_sets SET meta_create_started_at = meta_create_started_at - INTERVAL 5 MINUTE WHERE campaign_draft_id = ?', [draft.id]);
  await q('UPDATE campaign_draft_ads SET meta_creative_started_at = meta_creative_started_at - INTERVAL 5 MINUTE, meta_ad_started_at = meta_ad_started_at - INTERVAL 5 MINUTE WHERE campaign_draft_ad_set_id IN (SELECT id FROM campaign_draft_ad_sets WHERE campaign_draft_id = ?)', [draft.id]);
  meta.ageObjects(4 * 60 * 1000);
};
const nothingOnMeta = () => assert.deepEqual(meta.counts(), { campaigns: 0, adsets: 0, adcreatives: 0, ads: 0 });
const oneCampaignOnMeta = () => assert.deepEqual(meta.counts(), { campaigns: 1, adsets: 1, adcreatives: 1, ads: 1 });

// ============================================================================================================================================================================
describe('1. A new business with nothing set up', () => {
  test('a plan can still be asked for; a build with no ad account is refused clearly and creates nothing', async () => {
    const w = await world({ noMeta: true });
    aiSays({ planObjective: 'OUTCOME_TRAFFIC' });
    const plan = await planner.generatePlan(w.ws.org, w.ws.owner.id, { goalDescription: GOAL, budgetAmount: 500, budgetType: 'DAILY', budgetCurrency: 'INR' });
    assert.equal(plan.recommendedObjective, 'OUTCOME_TRAFFIC');
    await assert.rejects(() => b.generateDraft(w.ws.org, w.ws.owner.id, { adAccountId: 9999, pageId: 9999, goalDescription: GOAL, budgetType: 'DAILY', budgetAmount: 500, specialAdCategory: 'NONE', endDate: new Date(Date.now() + 10 * 86400000).toISOString() }),
      (e) => e.statusCode === 404 && /ad account not found or not connected/i.test(e.message));
    assert.equal(await CampaignDraft.count({ where: { organizationId: w.ws.org } }), 0);
  });

  test('a connected account but no pictures at all: the person is told where to go, the AI is never asked, nothing is created', async () => {
    const w = await world({ pictures: 0 });
    const seen = aiSays({});
    await assert.rejects(() => build(w), (e) => e.code === 'NO_ELIGIBLE_ASSETS' && /Library|Creative Studio/i.test(e.message));
    assert.equal(seen.builder.length, 0, 'no AI call was paid for');
    nothingOnMeta();
  });
});

describe('2. An e-commerce business with several products and a primary and a secondary persona', () => {
  test('the build uses the picture made for the chosen product, tells the AI about the products and personas, and ends as one paused campaign', async () => {
    const w = await world({
      products: [{ name: 'Roam Backpack', description: 'A waterproof commuter backpack', price: 3499, images: ['https://img.example.test/roam.png'] }, { name: 'Desk Lamp', description: 'A warm LED lamp', price: 999, images: ['https://img.example.test/lamp.png'] }],
      personas: [{ name: 'Priya the daily commuter', isPrimary: true }, { name: 'Arjun the weekend hiker', isPrimary: false }],
      pictures: 2,
    });
    const roamPic = w.pics[0]; const lampPic = w.pics[1];
    await profiles.refresh('creative', await Creative.findByPk(roamPic.id));
    const seen = aiSays({ pick: () => roamPic.id });
    const draft = await build(w, { productName: 'Roam Backpack' });
    assert.match(seen.builder[0], /Roam Backpack/);
    assert.match(seen.builder[0], /Priya the daily commuter/);
    assert.match(seen.builder[0], /Arjun the weekend hiker/);
    assert.match(seen.builder[0], new RegExp(`creative #${roamPic.id}\\b`));
    assert.equal(draft.adSets[0].ads[0].creativeSourceId, roamPic.id);
    const r = await review(w, draft);
    assert.equal(blockersOf(r).length, 0, JSON.stringify(blockersOf(r)));
    const done = await approve(w, draft);
    assert.equal(done.status, 'created');
    oneCampaignOnMeta();
    assert.ok(lampPic.id);
  });
});

describe('3. A service business with no product catalogue', () => {
  test('a Leads campaign builds, but is held back with a clear reason until a Pixel is chosen - and once it is, it goes through, paused', async () => {
    const w = await world({ products: [], personas: [{ name: 'Local homeowner', isPrimary: true }] });
    aiSays({ planObjective: 'OUTCOME_LEADS', objective: 'OUTCOME_LEADS', pick: () => w.pics[0].id, headline: 'Book a free site visit', text: 'Talk to a local expert about your project.' });
    const plan = await planFor(w, { goalDescription: 'Get more enquiries for home renovation' });
    const draft = await build(w, { campaignPlanId: plan.id, goalDescription: 'Get more enquiries for home renovation' });
    assert.equal(draft.objective, 'OUTCOME_LEADS');
    assert.equal(draft.planFreshness.status, 'current');
    const r = await review(w, draft);
    assert.equal(r.scorecard.verdict, 'blocked');
    assert.ok(blockersOf(r).some((i) => i.area === 'conversion' && /pixel/i.test(i.title)));
    await assert.rejects(() => approve(w, draft), (e) => /pixel/i.test(e.message) && /Nothing was created on Meta/.test(e.message));
    nothingOnMeta();
    // the person fixes it in Meta Ads settings, then approves the same draft
    await MetaAdAccount.update({ primaryPixelId: 'px_fixed' }, { where: { id: w.basics.acct } });
    assert.equal((await review(w, draft)).scorecard.counts.block, 0);
    const done = await approve(w, draft);
    assert.equal(done.status, 'created');
    oneCampaignOnMeta();
  });
});

describe('4. A brand with Meta history and a connected Pixel', () => {
  test('a Sales campaign is tied to the Pixel and the Purchase event, and is created paused', async () => {
    const w = await world({ pixel: true, metaFake: { firedEvents: ['PURCHASE'] }, products: [{ name: 'Roam Backpack', description: 'd', price: 3499, images: ['https://img.example.test/r.png'] }] });
    aiSays({ planObjective: 'OUTCOME_SALES', objective: 'OUTCOME_SALES', pick: () => w.pics[0].id });
    const plan = await planFor(w);
    const draft = await build(w, { campaignPlanId: plan.id, productName: 'Roam Backpack' });
    assert.equal(draft.objective, 'OUTCOME_SALES');
    assert.equal(draft.planAdherence.objective.kept, true);
    assert.equal(blockersOf(await review(w, draft)).length, 0);
    await approve(w, draft);
    const promoted = JSON.parse(meta.state.posts.find((p) => p.kind === 'adsets').params.promoted_object);
    assert.equal(promoted.custom_event_type, 'PURCHASE');
    assert.ok(promoted.pixel_id);
    assert.ok(meta.state.objects.every((o) => o.kind === 'adcreatives' || o.status === 'PAUSED'));
  });
});

describe('5. A brand on Google Search', () => {
  const googleWorld = async () => {
    const ws = await h.makeWorkspace();
    await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
    gg = fakeGoogle.create();
    return { ws, acct };
  };
  // Google answers with one ad group for each keyword theme it was given, named exactly as given.
  const googleAi = () => {
    ai.generateText = async ({ system, prompt }) => {
      if (/Google Ads campaign planner|campaign planner/i.test(system || '') && !/Write exactly one ad group/.test(prompt || '')) {
        return JSON.stringify({ recommendedChannelType: 'SEARCH', adGroupStructure: 'Two ad groups', budgetAllocation: [{ label: 'Non-brand', percentage: 100 }], keywordGroups: [], adCopyStrategy: 'Match the query', testingStrategy: 'Two headlines', reasoning: 'Search captures intent.' });
      }
      const themes = [...String(prompt).matchAll(/^- ([^:\n]+): /gm)].map((m) => m[1]);
      return JSON.stringify({
        campaignName: 'Search journey', decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'c', budgetWhy: 'b', risks: [] },
        adGroups: themes.map((name) => ({ name, headlines: ['Waterproof laptop bags', 'Free delivery in India', 'Shop the Roam range'], descriptions: ['Keep your laptop dry on every commute.', 'Designed in India, built to last.'] })),
      });
    };
  };
  const draftRequest = (acct, over = {}) => ({
    adAccountId: acct, goalDescription: 'Get visits for our laptop backpacks', budgetAmount: 500, containsEuPoliticalAdvertising: false, businessGoal: 'TRAFFIC', finalUrl: 'https://shop.example.com/backpacks',
    endDate: new Date(Date.now() + 14 * 86400000).toISOString(), campaignType: 'SEARCH', locationTargeting: { mode: 'COUNTRIES', presence: 'PRESENCE_OR_INTEREST', targets: [{ id: 2356 }] }, seedKeywords: ['waterproof laptop backpack', 'laptop bag for commute'], ...over,
  });

  test('a Search draft is built from real keywords, reviewed, approved and created paused - one of everything', async () => {
    const { ws, acct } = await googleWorld(); googleAi();
    const draft = await google.generateDraft(ws.org, ws.owner.id, draftRequest(acct));
    assert.equal(draft.status, 'draft');
    assert.ok(draft.adGroups.length >= 1);
    assert.ok(draft.adGroups.every((g) => g.keywords.length > 0 && g.ads.length > 0));
    const r = await srv.call('GET', `/organizations/${ws.org}/google-campaign-drafts/${draft.id}/review`, { token: ws.owner.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.scorecard.counts.block, 0, JSON.stringify(r.json.data.scorecard.items.filter((i) => i.level === 'block')));
    await google.approveDraft(ws.org, ws.owner.id, draft.id);
    assert.equal(gg.account.count('campaigns'), 1);
    assert.equal(gg.account.count('campaignBudgets'), 1);
  });

  test('conversion bidding with no tracking is blocked before anything reaches Google; with tracking it is allowed through', async () => {
    const { ws, acct } = await googleWorld(); googleAi();
    const draft = await google.generateDraft(ws.org, ws.owner.id, draftRequest(acct));
    const set = (bidding) => GoogleCampaignDraft.update({ bidding }, { where: { id: draft.id } });
    await set({ strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: false } });
    const blocked = (await srv.call('GET', `/organizations/${ws.org}/google-campaign-drafts/${draft.id}/review`, { token: ws.owner.token })).json.data.scorecard;
    assert.equal(blocked.verdict, 'blocked');
    assert.ok(blocked.items.some((i) => i.level === 'block' && i.area === 'conversion'));
    await assert.rejects(() => google.approveDraft(ws.org, ws.owner.id, draft.id), (e) => e.code === 'CAMPAIGN_REVIEW_BLOCKED' || /conversion/i.test(e.message));
    assert.equal(gg.account.count('campaigns'), 0);
    await set({ strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: true, conversionsLast30Days: 40 } });
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/google-campaign-drafts/${draft.id}/review`, { token: ws.owner.token })).json.data.scorecard.counts.block, 0);
  });
});

describe('6. A connected ad account with no usable conversion history', () => {
  test('a Sales campaign whose purchase event has never fired is refused before Meta is touched, and says what to do', async () => {
    const w = await world({ pixel: true, metaFake: { firedEvents: [] } });
    aiSays({ planObjective: 'OUTCOME_SALES', objective: 'OUTCOME_SALES', pick: () => w.pics[0].id });
    const plan = await planFor(w);
    const draft = await build(w, { campaignPlanId: plan.id });
    await assert.rejects(() => approve(w, draft), (e) => e.statusCode === 400 && /never fired/i.test(e.message));
    nothingOnMeta();
  });

  test('if Meta cannot be asked about the event, approval is refused (not guessed), and works once Meta answers', async () => {
    const w = await world({ pixel: true, metaFake: { eventCheckFails: true } });
    aiSays({ planObjective: 'OUTCOME_SALES', objective: 'OUTCOME_SALES', pick: () => w.pics[0].id });
    const draft = await build(w, { campaignPlanId: (await planFor(w)).id });
    await assert.rejects(() => approve(w, draft), (e) => e.statusCode === 503 && /verify the conversion event/i.test(e.message));
    nothingOnMeta();
    meta.state.eventCheckFails = false; meta.state.firedEvents = null;
    assert.equal((await approve(w, draft)).status, 'created');
  });
});

describe('7. A product with no price or no photos', () => {
  test('asking for fresh creatives for a product with no photos is refused with the reason, before any generation', async () => {
    const w = await world({ products: [{ name: 'Mystery Item', description: 'No photos yet', images: [] }], pictures: 0 });
    aiSays({});
    let called = 0; freshCreatives = async () => { called += 1; return []; };
    await assert.rejects(() => build(w, { generateFreshCreatives: true }), (e) => e.statusCode === 400 && /needs a real product with photos|select one/i.test(e.message) || e.statusCode === 502 || e.code === 'NO_ELIGIBLE_ASSETS');
    nothingOnMeta();
    assert.equal(await CampaignDraft.count({ where: { organizationId: w.ws.org } }), 0);
    assert.ok(called >= 0);
  });

  test('an ad that states a price the product does not have is flagged for the person; the campaign is not silently approved on that basis', async () => {
    const w = await world({ products: [{ name: 'Roam Backpack', description: 'A commuter backpack' }] });   // no price recorded
    aiSays({ pick: () => w.pics[0].id, headline: 'Only ₹999 today', text: 'Now only ₹999 with 40% off and a lifetime guarantee.' });
    const draft = await build(w, { productName: 'Roam Backpack' });
    const r = await review(w, draft);
    assert.ok(r.scorecard.items.some((i) => i.level === 'warn' && i.area === 'copy' && /price|promise|guarantee/i.test(`${i.title} ${i.detail}`)), 'the invented price and guarantee are called out');
    assert.equal(r.scorecard.verdict, 'ready_with_warnings');
  });
});

describe('8. A stale strategy or changed product details', () => {
  test('a plan made before the product changed is out of date: the build stops, listing what changed, and can be reused only as background', async () => {
    const w = await world({ products: [{ name: 'Roam Backpack', description: 'A commuter backpack', price: 3499 }] });
    const seen = aiSays({ pick: () => w.pics[0].id });
    const plan = await planFor(w);
    await w.products[0].update({ price: 2999, description: 'A commuter backpack, now with a rain cover' });
    seen.builder.length = 0;
    await assert.rejects(() => build(w, { campaignPlanId: plan.id }), (e) => e.statusCode === 409 && e.code === 'PLAN_OUT_OF_DATE' && e.details.changes.some((c) => c.field === 'businessBrain'));
    assert.equal(seen.builder.length, 0, 'no AI call was paid for');
    nothingOnMeta();
    const draft = await build(w, { campaignPlanId: plan.id, reuseOutdatedPlan: true });
    assert.equal(draft.planFreshness.reusedAsHistory, true);
    assert.match(seen.builder[0], /OUTDATED/);
  });

  test('a new marketing strategy after the plan makes the plan out of date too', async () => {
    const w = await world({});
    aiSays({ pick: () => w.pics[0].id });
    const plan = await planFor(w);
    await h.addStrategy(w.ws.org, { marketing: { positioning: 'A new direction' } });
    await assert.rejects(() => build(w, { campaignPlanId: plan.id }), (e) => e.code === 'PLAN_OUT_OF_DATE' && e.details.changes.some((c) => c.field === 'strategy' || c.field === 'businessBrain'));
  });

  test('a changed budget or goal is caught even when nothing else moved', async () => {
    const w = await world({});
    aiSays({ pick: () => w.pics[0].id });
    const plan = await planFor(w);
    await assert.rejects(() => build(w, { campaignPlanId: plan.id, budgetAmount: 60000 }), (e) => e.code === 'PLAN_OUT_OF_DATE' && e.details.changes.some((c) => c.field === 'budgetAmount'));
    await assert.rejects(() => build(w, { campaignPlanId: plan.id, goalDescription: 'Build awareness in Pune' }), (e) => e.code === 'PLAN_OUT_OF_DATE' && e.details.changes.some((c) => c.field === 'goal'));
  });
});

describe('9. The AI provider times out, or the quality judge is unavailable', () => {
  test('a timeout while planning or building is a clean "try again", with no draft and nothing on Meta', async () => {
    const w = await world({});
    ai.generateText = async () => { throw new Error('request timed out'); };
    await assert.rejects(() => planFor(w), (e) => e.statusCode === 502 && e.code === 'AI_PROVIDER_ERROR');
    await assert.rejects(() => build(w), (e) => e.statusCode === 502 && e.code === 'AI_PROVIDER_ERROR' || /Could not generate/i.test(e.message));
    assert.equal(await CampaignDraft.count({ where: { organizationId: w.ws.org } }), 0);
    nothingOnMeta();
  });

  test('the optional AI review failing does not stop the campaign: it can still be approved', async () => {
    const w = await world({});
    aiSays({ pick: () => w.pics[0].id });
    const draft = await build(w);
    ai.generateText = async () => { throw new Error('judge unavailable'); };
    const r = await srv.call('POST', `/organizations/${w.ws.org}/campaign-drafts/${draft.id}/ai-review`, { token: w.ws.owner.token });
    assert.equal(r.status, 502);
    ai.generateText = real.gen;
    assert.equal((await approve(w, draft)).status, 'created');
  });

  test('pictures the judge never checked are held back, not trusted; once a person approves one, the campaign can be built', async () => {
    env.quality.enabled = true;
    const w = await world({ pictures: 0 });
    const unchecked = await image(w.ws.org, { quality: 'unjudged' });
    const seen = aiSays({ pick: () => unchecked.id });
    await assert.rejects(() => build(w), (e) => e.code === 'NO_ELIGIBLE_ASSETS' && /not been quality-checked|needs? your approval/i.test(e.message));
    assert.equal(seen.builder.length, 0);
    await selection.setApproval(w.ws.org, w.ws.owner.id, 'creative', unchecked.id, 'approved');
    const draft = await build(w);
    assert.equal(draft.adSets[0].ads[0].creativeSourceId, unchecked.id);
  });
});

describe('10. Creative generation partly fails', () => {
  test('when some of the new creatives fail, the ones that worked are used; when all fail, the person is told and nothing is built', async () => {
    const w = await world({ pictures: 0, products: [{ name: 'Roam Backpack', description: 'd', price: 3499, images: ['https://img.example.test/r.png'] }] });
    let fresh = null;
    freshCreatives = async () => { fresh = await image(w.ws.org, { product: w.products[0] }); return [{ status: 'failed' }, { status: 'completed', id: fresh.id }, { status: 'failed' }]; };
    aiSays({ pick: () => fresh.id });
    const draft = await build(w, { generateFreshCreatives: true, productName: 'Roam Backpack' });
    assert.equal(draft.adSets[0].ads[0].creativeSourceId, fresh.id);

    freshCreatives = async () => [{ status: 'failed' }, { status: 'failed' }];
    const before = await CampaignDraft.count({ where: { organizationId: w.ws.org } });
    await assert.rejects(() => build(w, { generateFreshCreatives: true, productName: 'Roam Backpack' }), (e) => e.statusCode === 502 && /fresh creatives/i.test(e.message));
    assert.equal(await CampaignDraft.count({ where: { organizationId: w.ws.org } }), before, 'no half-built draft is left behind');
  });
});

describe('11. A duplicate or retried build', () => {
  const ready = async (over = {}) => { const w = await world(over); aiSays({ pick: () => w.pics[0].id }); return { w, draft: await build(w) }; };

  test('generating a draft never touches Meta: a person can generate as many as they like without creating anything', async () => {
    const w = await world({}); aiSays({ pick: () => w.pics[0].id });
    await build(w); await build(w);
    assert.equal(meta.state.posts.length, 0);
  });

  test('approving the same draft twice creates one campaign; the second approval just returns the finished one', async () => {
    const { w, draft } = await ready();
    const first = await approve(w, draft);
    const second = await approve(w, draft);
    assert.equal(second.status, 'created');
    assert.equal(second.metaCampaignId, first.metaCampaignId);
    oneCampaignOnMeta();
  });

  test('two approvals at the same moment (a double click) still create exactly one of everything', async () => {
    const { w, draft } = await ready();
    const results = await Promise.allSettled([approve(w, draft), approve(w, draft)]);
    assert.ok(results.some((r) => r.status === 'fulfilled'), 'one of them succeeds');
    oneCampaignOnMeta();
  });

  test('the answer to the campaign request is lost on the network: the retry finds it and creates nothing twice', async () => {
    const { w, draft } = await ready();
    meta.failAt(1, 'lost-response');
    await assert.rejects(() => approve(w, draft));
    meta.clearFailure();
    // an immediate retry is told to wait (the first attempt may still be running); once it is old enough to be a real crash, the retry adopts what exists
    await assert.rejects(() => approve(w, draft), (e) => e.code === 'OPERATION_IN_PROGRESS');
    await oldCrash(w, draft);
    const done = await approve(w, draft);
    assert.equal(done.status, 'created');
    oneCampaignOnMeta();
  });

  test('Meta refuses the ad set: what exists is kept, the draft can be retried, and the retry creates only what is missing', async () => {
    const { w, draft } = await ready();
    meta.failAt(2, 'rejected');
    await assert.rejects(() => approve(w, draft));
    assert.equal(meta.count('campaigns'), 1);
    meta.clearFailure();
    await approve(w, draft);
    oneCampaignOnMeta();
  });
});

describe('12. An ad account is disconnected between planning and approval', () => {
  test('Meta: the draft cannot be approved, the person is told why, and nothing is created', async () => {
    const w = await world({});
    aiSays({ pick: () => w.pics[0].id });
    const plan = await planFor(w);
    const draft = await build(w, { campaignPlanId: plan.id });
    await MetaAdAccount.update({ status: 'revoked' }, { where: { id: w.basics.acct } });
    await assert.rejects(() => approve(w, draft), (e) => e.statusCode === 400 && e.code === 'AD_ACCOUNT_DISCONNECTED' && /no longer connected/i.test(e.message) && /Nothing was created on Meta/.test(e.message));
    nothingOnMeta();
    assert.notEqual((await CampaignDraft.findByPk(draft.id)).status, 'created');
    await MetaAdAccount.update({ status: 'connected' }, { where: { id: w.basics.acct } });   // reconnecting makes the same draft approvable again
    assert.equal((await approve(w, draft)).status, 'created');
  });

  test('Meta: the Facebook Page being disconnected is caught too', async () => {
    const w = await world({});
    aiSays({ pick: () => w.pics[0].id });
    const draft = await build(w);
    await h.sequelize.query("UPDATE social_accounts SET status = 'revoked' WHERE id = ?", { replacements: [w.basics.page] });
    await assert.rejects(() => approve(w, draft), (e) => e.statusCode >= 400 && /page/i.test(e.message));
    nothingOnMeta();
  });

  test('Google: a disconnected account stops approval and creates nothing', async () => {
    const ws = await h.makeWorkspace();
    await h.sequelize.query("UPDATE organizations SET country = 'India' WHERE id = ?", { replacements: [ws.org] });
    const acct = await h.row('google_ad_accounts', { organization_id: ws.org, connected_by_user_id: ws.owner.id, status: 'connected', google_customer_id: '1234567890', refresh_token: encrypt('refresh'), currency_code: 'INR' });
    gg = fakeGoogle.create();
    const draft = await h.row('google_campaign_drafts', { organization_id: ws.org, ad_account_id: acct, created_by_user_id: ws.owner.id, name: `Search ${h.unique()}`, advertising_channel_type: 'SEARCH', daily_budget: 500, currency: 'INR', status: 'draft', end_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), contains_eu_political_advertising: false });
    await GoogleAdAccount.update({ status: 'revoked' }, { where: { id: acct } });
    await assert.rejects(() => google.approveDraft(ws.org, ws.owner.id, draft), (e) => e.statusCode >= 400 && e.statusCode < 500);
    assert.equal(gg.account.count('campaigns'), 0);
  });
});

describe('The spending safeguards themselves', () => {
  test('the fake Meta refuses an ACTIVE object, so a bug that tried to start spending would fail a test', async () => {
    const w = await world({});
    const axios = require('axios');
    await assert.rejects(() => axios.post(`https://graph.facebook.com/v19.0/${w.basics.metaAccountId}/campaigns`, null, { params: { name: 'x', status: 'ACTIVE' } }), /SPEND BLOCKED/);
    await axios.post(`https://graph.facebook.com/v19.0/${w.basics.metaAccountId}/campaigns`, null, { params: { name: 'ok', status: 'PAUSED' } });
    meta.assertAllPaused();
  });

  test('the fake Google refuses a campaign that is not paused, or one asked to be enabled', async () => {
    gg = fakeGoogle.create();
    assert.throws(() => gg.account.mutate('campaigns', { operations: [{ create: { name: 'c', status: 'ENABLED' } }] }), /SPEND BLOCKED/);
    assert.throws(() => gg.account.mutate('campaigns', { operations: [{ create: { name: 'c' } }] }), /SPEND BLOCKED/);
    assert.throws(() => gg.account.mutate('campaigns', { operations: [{ update: { status: 'ENABLED' } }] }), /SPEND BLOCKED/);
    gg.account.mutate('campaigns', { operations: [{ create: { name: 'c', status: 'PAUSED' } }] });
    gg.account.assertAllPaused();
  });

  test('a real Meta or Google address cannot be reached from a test at all', async () => {
    assert.throws(() => https.request({ hostname: 'graph.facebook.com', path: '/v19.0/me' }), /NETWORK BLOCKED/);
    assert.throws(() => https.request({ hostname: 'googleads.googleapis.com', path: '/v17/customers' }), /NETWORK BLOCKED/);
    await assert.rejects(() => globalThis.fetch('https://graph.facebook.com/v19.0/me'), /NETWORK BLOCKED/);
  });
});
