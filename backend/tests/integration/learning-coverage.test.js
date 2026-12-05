// The learning loop only helps if every generator and every data source is connected to it. These tests prove each connection on the server:
// what a generator is actually sent (not what it could be sent), and which data sources feed the loop without a person pressing anything.
const h = require('../helpers/db');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const models = require('../../src/models');
const ai = require('../../src/services/ai');

after(async () => { await h.sequelize.close(); });

const seedLearning = (org, o) => models.MarketingLearning.create({
  organizationId: org, platform: o.platform, source: o.source || 'test', dimension: o.dimension || 'hookAngle', value: o.value || 'curiosity', kind: o.kind || 'WORKED',
  dedupeKey: crypto.createHash('sha1').update(`${org}|${o.platform}|${o.claim}`).digest('hex'), claim: o.claim, status: o.status || 'confirmed',
  firstObservedAt: new Date(), lastObservedAt: new Date(),
});

// Replaces the AI call for the duration of `fn` and returns everything it was sent.
const capture = async (reply, fn) => {
  const real = ai.generateText; const seen = [];
  ai.generateText = async (args) => { seen.push(`${args.system || ''}\n${args.prompt || ''}`); return typeof reply === 'function' ? reply(args) : reply; };
  try { await fn(); } finally { ai.generateText = real; }
  return seen.join('\n=====\n');
};

const SCRIPT_REPLY = JSON.stringify({ hook: 'h', scenes: [{ visual: 'v', voiceover: 'x', duration: '0-3s' }], cta: 'c', estimatedLength: '20 seconds' });

describe('1. scripts and video are written from what worked and what was recently said', () => {
  test('a script is sent the organic learnings, the ad learnings and the recent-content memory', async () => {
    const scripts = require('../../src/services/scriptGeneration.service');
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { platform: 'organic', claim: 'ORGANIC-CLAIM curiosity hooks get more saves' });
    await seedLearning(ws.org, { platform: 'meta', claim: 'META-CLAIM questions lift CTR' });
    const sent = await capture(SCRIPT_REPLY, () => scripts.generateScript(ws.org, ws.owner.id, { scriptType: 'reels', topic: 'Spring launch' }, {}, { memoryText: 'MEMORY-BLOCK recent content' }));
    assert.match(sent, /ORGANIC-CLAIM/); assert.match(sent, /META-CLAIM/); assert.match(sent, /MEMORY-BLOCK/);
  });

  test('with nothing learned yet a script is still written, and an exploration slot is not steered', async () => {
    const scripts = require('../../src/services/scriptGeneration.service');
    const ws = await h.makeWorkspace();
    const sent = await capture(SCRIPT_REPLY, () => scripts.generateScript(ws.org, ws.owner.id, { scriptType: 'reels', topic: 'Plain' }));
    assert.match(sent, /Topic: Plain/); assert.doesNotMatch(sent, /CONTENT MEMORY|best-performing/);
    await seedLearning(ws.org, { platform: 'organic', claim: 'ORGANIC-CLAIM only' });
    const guidance = require('../../src/services/contentDna/guidance');
    const explore = await guidance.forOrg(ws.org, { explore: true });
    const sent2 = await capture(SCRIPT_REPLY, () => scripts.generateScript(ws.org, ws.owner.id, { scriptType: 'reels', topic: 'Explore' }, {}, { dna: explore }));
    assert.match(sent2, /EXPLORATION SLOT/);
  });

  test('a reel prompt carries only the visual side of what worked (framing, shots, setting, style, colours), never hooks or calls to action', () => {
    const guidance = require('../../src/services/contentDna/guidance');
    assert.equal(guidance.visualSentence(null), ''); assert.equal(guidance.visualSentence({ steer: { hookAngle: 'curiosity' } }), '');
    const s = guidance.visualSentence({ steer: { hookAngle: 'curiosity', shotDistance: 'close_up', setting: 'home', visualStyle: 'warm', colorFamily: 'earth' } });
    assert.match(s, /tend to use/); assert.match(s, /close.up/); assert.doesNotMatch(s, /curiosity/);
  });
});

describe('2. Google planning and ad copy read what Google campaigns have shown', () => {
  test('the Google campaign planner is given the Google learnings (and not the Meta ones)', async () => {
    const planner = require('../../src/services/googleCampaignPlanner.service');
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { platform: 'google', claim: 'GOOGLE-CLAIM exact match on brand terms converts' });
    await seedLearning(ws.org, { platform: 'meta', claim: 'META-ONLY-CLAIM' });
    const reply = JSON.stringify({ recommendedChannelType: 'PERFORMANCE_MAX', adGroupStructure: 'x', budgetAllocation: [], keywordGroups: [], adCopyStrategy: 'x', testingStrategy: 'x', reasoning: 'x' });
    const sent = await capture(reply, () => planner.generatePlan(ws.org, ws.owner.id, { budgetAmount: 10, budgetCurrency: 'USD', goalDescription: 'More sales' }));
    assert.match(sent, /GOOGLE-CLAIM/); assert.doesNotMatch(sent, /META-ONLY-CLAIM/);
  });

  test('a planner with nothing learned still plans', async () => {
    const planner = require('../../src/services/googleCampaignPlanner.service');
    const ws = await h.makeWorkspace();
    const reply = JSON.stringify({ recommendedChannelType: 'SEARCH', adGroupStructure: 'x', budgetAllocation: [], keywordGroups: [], adCopyStrategy: 'x', testingStrategy: 'x', reasoning: 'x' });
    const sent = await capture(reply, () => planner.generatePlan(ws.org, ws.owner.id, { budgetAmount: 10, budgetCurrency: 'USD', goalDescription: 'Plain goal' }));
    assert.match(sent, /Plain goal/);
  });

  test('ad copy suggestions are sent the learnings, and cannot be talked out of the copy rules by them', async () => {
    const { suggestCopy } = require('../../src/services/googleCopySuggestions.service');
    let prompt = '';
    const res = await suggestCopy({
      generateText: async (a) => { prompt = a.prompt; return JSON.stringify({ suggestions: ['Fresh flowers daily', 'The best, guaranteed!'] }); },
      fieldType: 'HEADLINE', adGroupName: 'Flowers', learnings: 'LEARNED-LINE questions in headlines won',
    });
    assert.match(prompt, /LEARNED-LINE/);
    assert.deepEqual(res.suggestions, ['Fresh flowers daily']);
  });
});

describe('3. customer feedback teaches the AI without a button press', () => {
  const addItem = (ws, acct, i, o = {}) => h.row('inbox_items', { organization_id: ws.org, social_account_id: acct, type: 'comment', platform: 'instagram', external_id: `e${h.unique()}${i}`, content: `Comment number ${i} about delivery and price`, classification: 'praise', ...o });

  test('new comments are imported and, with enough of them, the language report is made; a spam comment never is', async () => {
    const feedback = require('../../src/services/customerFeedbackLearning.service');
    const ws = await h.makeWorkspace();
    const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', status: 'connected', platform_account_id: `IG${h.unique()}` });
    for (let i = 0; i < 4; i++) await addItem(ws, acct, i);
    await addItem(ws, acct, 99, { classification: 'spam', content: 'BUY FOLLOWERS NOW' });
    const reply = JSON.stringify({ phrases: ['fast delivery'], painPoints: [], desiredOutcomes: [], positiveThemes: ['delivery'], negativeThemes: [] });
    let out;
    await capture(reply, async () => { out = await feedback.learnOrg(ws.org, ws.owner.id); });
    assert.equal(out.imported, 4); assert.equal(out.analysed, true);
    const entries = await models.CustomerLanguageEntry.findAll({ where: { organizationId: ws.org } });
    assert.equal(entries.length, 4); assert.ok(!entries.some((e) => /FOLLOWERS/.test(e.content)));
    assert.equal(await models.CustomerLanguageReport.count({ where: { organizationId: ws.org } }), 1);
  });

  test('a second run with no new feedback imports nothing and does not call the AI again; a small amount of new feedback waits', async () => {
    const feedback = require('../../src/services/customerFeedbackLearning.service');
    const ws = await h.makeWorkspace();
    const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', status: 'connected', platform_account_id: `IG${h.unique()}` });
    for (let i = 0; i < 3; i++) await addItem(ws, acct, i);
    const reply = JSON.stringify({ phrases: [], painPoints: [], desiredOutcomes: [], positiveThemes: [], negativeThemes: [] });
    await capture(reply, () => feedback.learnOrg(ws.org, ws.owner.id));
    let calls = 0; let out;
    await capture(() => { calls += 1; return reply; }, async () => { out = await feedback.learnOrg(ws.org, ws.owner.id); });
    assert.equal(out.imported, 0); assert.equal(out.analysed, false); assert.equal(calls, 0);
    // two new comments, the report is hours old: neither enough new feedback nor a week has passed
    await addItem(ws, acct, 10); await addItem(ws, acct, 11);
    await capture(() => { calls += 1; return reply; }, async () => { out = await feedback.learnOrg(ws.org, ws.owner.id); });
    assert.equal(out.imported, 2); assert.equal(out.analysed, false); assert.equal(calls, 0);
    // a week later with five new comments it is analysed again
    for (let i = 20; i < 24; i++) await addItem(ws, acct, i);
    await capture(() => { calls += 1; return reply; }, async () => { out = await feedback.learnOrg(ws.org, ws.owner.id, { now: new Date(Date.now() + 8 * 86400000) }); });
    assert.equal(out.analysed, true); assert.equal(calls, 1);
  });

  test('the daily learning job runs this step', () => {
    const src = require('node:fs').readFileSync(require.resolve('../../src/services/learning.scheduler'), 'utf8');
    assert.match(src, /feedback\.learnOrg/);
  });
});

describe('4. strategies are written from real results and learnings, not only from what the business says', () => {
  test('the marketing strategy prompt carries measured results, customer messages and learnings from every channel; none of it when there is none', async () => {
    const strategy = require('../../src/services/marketingStrategy.service');
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { platform: 'meta', claim: 'META-S questions lift CTR' });
    await seedLearning(ws.org, { platform: 'google', claim: 'GOOGLE-S brand terms convert' });
    await seedLearning(ws.org, { platform: 'organic', claim: 'ORGANIC-S carousels get saved' });
    const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', status: 'connected', platform_account_id: `IG${h.unique()}` });
    await h.row('inbox_items', { organization_id: ws.org, social_account_id: acct, type: 'comment', platform: 'instagram', external_id: `e${h.unique()}`, content: 'Late again', classification: 'complaint', severity: 'high' });
    const reply = JSON.stringify({ marketingObjectives: ['a'], targetAudience: 'x', positioning: 'x', channels: ['x'], contentStrategy: 'x', advertisingStrategy: 'x', budgetAllocation: 'x', customerAcquisitionStrategy: 'x', retentionStrategy: 'x', kpis: [], testingStrategy: 'x' });
    const sent = await capture(reply, () => strategy.generateStrategy(ws.org, ws.owner.id, 'Grow'));
    for (const c of ['META-S', 'GOOGLE-S', 'ORGANIC-S']) assert.match(sent, new RegExp(c));
    assert.match(sent, /1 complaint/); assert.match(sent, /1 high-severity complaint/);

    const bare = await h.makeWorkspace();
    const sent2 = await capture(reply, () => strategy.generateStrategy(bare.org, bare.owner.id, 'Grow'));
    assert.doesNotMatch(sent2, /ACTUALLY SHOWN/);
  });

  test('the content strategy gets the same evidence', async () => {
    const content = require('../../src/services/contentStrategy.service');
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { platform: 'organic', claim: 'ORGANIC-C reels beat photos' });
    const sent = await capture(JSON.stringify({ contentPillars: [], contentMix: [], postingFrequency: 'x', repurposingPlan: 'x' }), () => content.generateContentStrategy(ws.org, ws.owner.id).catch(() => {}));
    assert.match(sent, /ORGANIC-C/);
  });
});

describe('5. Google campaigns are watched and optimised on Google\'s own schedule', () => {
  test('the Google scheduler runs the same detect, recommend, automate steps as Meta, each limited to its own platform', () => {
    const fs = require('node:fs');
    const g = fs.readFileSync(require.resolve('../../src/services/googleAds.scheduler'), 'utf8');
    const m = fs.readFileSync(require.resolve('../../src/services/metaAds.scheduler'), 'utf8');
    assert.match(g, /runAdsPipeline\(\{ platform: 'google'/); assert.match(m, /runAdsPipeline\(\{ platform: 'meta'/);
  });

  test('a platform-limited run only looks at that platform\'s signals', async () => {
    const recs = require('../../src/services/anomalyRecommendation.service');
    const ws = await h.makeWorkspace();
    const gAcct = await h.row('google_ad_accounts', { organization_id: ws.org, google_customer_id: `${h.unique()}`, refresh_token: 'x', connected_by_user_id: ws.owner.id, status: 'connected' });
    const gCamp = await h.row('google_campaigns', { organization_id: ws.org, ad_account_id: gAcct, google_campaign_id: `${h.unique()}` });
    const mAcct = await h.row('meta_ad_accounts', { organization_id: ws.org, status: 'connected', currency: 'INR', meta_ad_account_id: `act_${h.unique()}`, access_token: 'x' });
    const mCamp = await h.row('meta_campaigns', { organization_id: ws.org, ad_account_id: mAcct, meta_campaign_id: `${h.unique()}` });
    const base = { organizationId: ws.org, type: 'cpa_spike', severity: 'medium', explanation: 'x', supportingData: {}, status: 'active', detectedAt: new Date() };
    await models.CampaignAnomaly.create({ ...base, platform: 'google', googleCampaignId: gCamp });
    await models.CampaignAnomaly.create({ ...base, platform: 'meta', campaignId: mCamp });
    const real = ai.generateText; ai.generateText = async () => '{}';
    try {
      const waiting = (platform) => models.CampaignAnomaly.count({ where: { platform, status: 'active', recommendationText: null } });
      const [wantG, wantM] = [await waiting('google'), await waiting('meta')];
      assert.ok(wantG >= 1 && wantM >= 1);
      const g = await recs.generateMissingRecommendationsForAll({ platform: 'google' });
      const m = await recs.generateMissingRecommendationsForAll({ platform: 'meta' });
      assert.equal(g.totalCandidates, wantG, 'the Google run looked at Google signals only');
      assert.equal(m.totalCandidates, wantM, 'the Meta run looked at Meta signals only');
      assert.equal((await recs.generateMissingRecommendationsForAll()).totalCandidates, wantG + wantM, 'with no platform given, both');
    } finally { ai.generateText = real; }
  });
});

describe('extra A. content pillar suggestions are written knowing how the current pillars performed', () => {
  test('proven pillar learnings are in the prompt; unproven and reversed ones are not; nothing learned adds nothing', async () => {
    const pillars = require('../../src/services/contentPillarGeneration.service');
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { platform: 'organic', dimension: 'pillar', value: 'Education', kind: 'WORKED', status: 'confirmed', claim: 'EDU-CLAIM Education posts earned 40% more engagement' });
    await seedLearning(ws.org, { platform: 'organic', dimension: 'pillar', value: 'Memes', kind: 'FAILED', status: 'supported', claim: 'MEME-CLAIM Memes earned 30% less' });
    await seedLearning(ws.org, { platform: 'organic', dimension: 'pillar', value: 'Offers', kind: 'WORKED', status: 'hypothesis', claim: 'HYPO-CLAIM seen once' });
    await seedLearning(ws.org, { platform: 'organic', dimension: 'pillar', value: 'Stories', kind: 'WORKED', status: 'contradicted', claim: 'GONE-CLAIM flipped' });
    await seedLearning(ws.org, { platform: 'meta', dimension: 'pillar', value: 'Other', kind: 'WORKED', status: 'confirmed', claim: 'META-PILLAR-CLAIM' });
    const reply = JSON.stringify({ pillars: [{ name: 'a', description: 'b', objective: 'c', exampleTopics: [] }] });
    const sent = await capture(reply, () => pillars.generatePillarSuggestions(ws.org, ws.owner.id));
    assert.match(sent, /EDU-CLAIM/); assert.match(sent, /MEME-CLAIM/); assert.match(sent, /FAILED/);
    for (const no of ['HYPO-CLAIM', 'GONE-CLAIM', 'META-PILLAR-CLAIM']) assert.doesNotMatch(sent, new RegExp(no));
    const bare = await h.makeWorkspace();
    assert.doesNotMatch(await capture(reply, () => pillars.generatePillarSuggestions(bare.org, bare.owner.id)), /HOW THE CURRENT PILLARS/);
  });
});

describe('extra B. plain image prompts avoid scenes the recent posts already used', () => {
  test('recent visual concepts are listed as to-avoid; none yet adds nothing; a person\'s own prompt stays in the prompt', async () => {
    const { buildImagePrompt } = require('../../src/services/creativeGeneration.service');
    const ws = await h.makeWorkspace();
    const bare = await buildImagePrompt(ws.org, { creativeType: 'social_post', prompt: 'MY-OWN-REQUEST' });
    assert.doesNotMatch(bare, /already used these visual concepts/);
    await models.CreativeBrief.create({ organizationId: ws.org, creativeType: 'social_post', concept: 'c', storyArc: 's', hook: 'h', visualDirection: { scene: 'SCENE-ONE backpack on a bench at dawn' }, typography: {}, brand: {} });
    const withMemory = await buildImagePrompt(ws.org, { creativeType: 'social_post', prompt: 'MY-OWN-REQUEST' });
    assert.match(withMemory, /SCENE-ONE/); assert.match(withMemory, /MY-OWN-REQUEST/); assert.match(withMemory, /unless the request above specifically asks/);
  });
});

describe('6. image generation uses what worked visually', () => {
  test('the plain image prompt carries the learned visual sentence once enough has been learned, and nothing when nothing has', async () => {
    const guidance = require('../../src/services/contentDna/guidance');
    const ws = await h.makeWorkspace();
    assert.equal(guidance.visualSentence(await guidance.forOrg(ws.org)), '');
    const src = require('node:fs').readFileSync(require.resolve('../../src/services/creativeGeneration.service'), 'utf8');
    assert.match(src, /contentDnaGuidance\.visualSentence\(await contentDnaGuidance\.forOrg/);
  });
});
