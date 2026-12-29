// Which assets may go into an ad, how they are ranked, and what the AI is shown. There is no approval step: any finished picture or video can be used.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');
const b = require('../../src/services/campaignBuilder.service');
const selection = require('../../src/services/adAssetSelection.service');
const profiles = require('../../src/services/creativeAssetProfile.service');
const { Creative, Carousel, Video, CreativeAssetProfile, Product, CampaignDraftAd, CampaignDraftAdSet } = h.models;

let srv; let meta;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, quality: { ...env.quality } };
afterEach(() => { ai.generateText = real.gen; Object.assign(env.quality, real.quality); if (meta) meta.restore(); meta = null; });

// A finished image with a given standing. `quality` is what the quality judge would have recorded.
let n = 0;
const image = async (org, { quality = 'passed', score = 8, reviewed = false, aspect = '1:1', productName = null, url } = {}) => {
  n += 1;
  const c = await Creative.create({ organizationId: org, creativeType: 'social_post', prompt: `picture ${n}`, aspectRatio: aspect, status: 'completed', quality: { review: { status: 'ok', accepted: true, issues: [], score: 5 } }, imageUrl: url || `https://img.example.test/p${n}.png`, productName, reviewed });
  if (quality !== 'unjudged') {
    await h.models.QualityEvaluation.create({ organizationId: org, subjectType: 'creative', subjectId: c.id, kind: 'creative', overall: score, verdict: quality === 'failed' ? 'reject' : 'acceptable', rubricVersion: 'test', metrics: { passed: quality === 'passed', metrics: {}, weakest: [] } });
    await profiles.refresh('creative', c);
  }
  return c;
};
const profileOf = (org, id, type = 'creative') => CreativeAssetProfile.findOne({ where: { organizationId: org, assetType: type, assetId: id } });

describe('eligibility', () => {
  test('every finished asset is usable whatever its quality check said; only one that was never finished is out', async () => {
    const ws = await h.makeWorkspace();
    const passed = await image(ws.org, { quality: 'passed' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7 });
    const unchecked = await image(ws.org, { quality: 'unjudged' });
    const failedCheck = await image(ws.org, { quality: 'failed', score: 4 });
    const neverMade = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'failed' });
    const a = await selection.assess(ws.org, {});
    const ids = a.eligible.map((e) => e.assetId);
    for (const c of [passed, review, unchecked, failedCheck]) assert.ok(ids.includes(c.id), `picture ${c.id} can be used`);
    assert.ok(!ids.includes(neverMade.id));
    assert.ok(a.eligible.every((e) => e.eligible === true));
  });

  test('assessOne: a finished asset has no block and no warning; an unfinished or missing one is blocked', async () => {
    const ws = await h.makeWorkspace();
    const fine = await image(ws.org, { quality: 'needs_review', score: 6 });
    const pending = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'pending' });
    const st = await selection.assessOne(ws.org, 'creative', fine.id, {});
    assert.equal(st.blocked, null); assert.equal(st.warning, null);
    const no = await selection.assessOne(ws.org, 'creative', pending.id, {});
    assert.match(no.blocked, /never finished/i);
    assert.equal(await selection.assessOne(ws.org, 'creative', 999999999, {}), null);
  });

  test('there is no approval API any more', async () => {
    assert.equal(selection.setApproval, undefined);
    const ws = await h.makeWorkspace();
    const c = await image(ws.org, {});
    const srv2 = await start();
    try {
      const r = await srv2.call('PUT', `/organizations/${ws.org}/ad-assets/creative/${c.id}/approval`, { token: ws.owner.token, body: { approval: 'approved' } });
      assert.equal(r.status, 404);
    } finally { await srv2.close(); }
  });
});

describe('ranking and placement', () => {
  test('the asset made for the campaign product outranks a better-scored one about another product', async () => {
    const ws = await h.makeWorkspace();
    const roam = await Product.create({ organizationId: ws.org, name: 'Roam Backpack', description: 'd', price: 10 });
    const other = await Product.create({ organizationId: ws.org, name: 'Lamp', description: 'd', price: 10 });
    const mine = await image(ws.org, { score: 7.6, productName: 'Roam Backpack' });
    const wrong = await image(ws.org, { score: 9.5, productName: 'Lamp' });
    await mine.update({ sourceProductId: roam.id }); await wrong.update({ sourceProductId: other.id });
    await profiles.refresh('creative', await Creative.findByPk(mine.id)); await profiles.refresh('creative', await Creative.findByPk(wrong.id));
    const a = await selection.assess(ws.org, { productName: 'Roam Backpack', goalText: 'Sell more backpacks' });
    assert.equal(a.eligible[0].assetId, mine.id);
    assert.ok(a.eligible[0].why.some((w) => /Made for Roam Backpack/.test(w)));
    assert.ok(a.eligible.find((e) => e.assetId === wrong.id).why.some((w) => /different product/.test(w)));
  });

  test('Reels needs a vertical video, Stories a vertical video or image and never a carousel', async () => {
    const ws = await h.makeWorkspace();
    const square = await image(ws.org, { aspect: '1:1' });
    const tall = await image(ws.org, { aspect: '9:16' });
    const reels = await selection.assess(ws.org, { placement: 'REELS' });
    assert.equal(reels.eligible.length, 0);
    assert.equal(reels.excluded.find((e) => e.assetId === tall.id).code, 'placement');
    const story = await selection.assess(ws.org, { placement: 'STORY' });
    assert.deepEqual(story.eligible.map((e) => e.assetId), [tall.id]);
    assert.equal(story.excluded.find((e) => e.assetId === square.id).code, 'placement');
  });

  test('an AI-reel video is vertical in its profile; a slideshow is square', async () => {
    const ws = await h.makeWorkspace();
    const reel = await Video.create({ organizationId: ws.org, generationMethod: 'ai_reel', videoStyle: 'cinematic', status: 'completed', videoUrl: 'https://v.example.test/a.mp4', qualityStatus: 'passed' });
    const slide = await Video.create({ organizationId: ws.org, generationMethod: 'slideshow', videoStyle: 'cinematic', status: 'completed', videoUrl: 'https://v.example.test/b.mp4', qualityStatus: 'passed' });
    assert.equal((await profileOf(ws.org, reel.id, 'video')).aspectRatio, '9:16');
    assert.equal((await profileOf(ws.org, slide.id, 'video')).aspectRatio, '1:1');
    const reels = await selection.assess(ws.org, { placement: 'REELS' });
    assert.deepEqual(reels.eligible.map((e) => e.assetId), [reel.id]);
  });
});

describe('the Meta campaign builder', () => {
  const answer = (pick, extra = {}) => JSON.stringify({
    name: 'Sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO',
    decisionReasoning: { objectiveWhy: 'o', audienceWhy: 'a', creativeWhy: 'The picture says what the goal says.', budgetWhy: 'b', risks: [] },
    adSets: [{ name: 'Cold', allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
      ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: pick.type || 'creative', creativeSourceId: pick.id, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
    ...extra,
  });
  const build = async (ws, basics, over = {}) => {
    const end = new Date(Date.now() + 10 * 86400000).toISOString();
    return b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more backpacks', budgetType: 'DAILY', budgetAmount: 30000, specialAdCategory: 'NONE', endDate: end, adsPerAdSet: 1, ...over });
  };
  const setup = async () => {
    const ws = await h.makeWorkspace();
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
    await Creative.update({ reviewed: false }, { where: { id: basics.creative } });
    await CreativeAssetProfile.destroy({ where: { organizationId: ws.org } });
    return { ws, basics };
  };

  test('the AI is shown the finished assets, described by what they say and show - and what it picks is recorded with the reason', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed', score: 8.8 });
    const unchecked = await image(ws.org, { quality: 'unjudged' });
    await (await Creative.findByPk(good.id)).update({ overlay: { headline: 'Rain-proof your commute' } });
    await profiles.refresh('creative', await Creative.findByPk(good.id));
    let seen = '';
    ai.generateText = async ({ system, prompt }) => { if (/building a concrete/i.test(system || '')) { seen = prompt; return answer({ id: good.id }); } return '[]'; };
    const draft = await build(ws, basics);
    assert.match(seen, new RegExp(`creative #${good.id} `));
    assert.match(seen, new RegExp(`creative #${unchecked.id} `), 'an unchecked picture is offered too');
    assert.match(seen, /Rain-proof your commute/);
    assert.match(seen, /quality score: 8\.8\/10/);
    assert.doesNotMatch(seen, /approv/i);
    const ad = await CampaignDraftAd.findOne({ where: { id: draft.adSets[0].ads[0].id } });
    assert.equal(ad.creativeSelection.source, 'ai');
    assert.match(ad.creativeSelection.aiReason, /picture says what the goal says/);
    assert.ok(ad.creativeSelection.reasons.length > 0);
  });

  test('an AI that names an asset it was not offered (one that was never finished) is refused', async () => {
    const { ws, basics } = await setup();
    await image(ws.org, { quality: 'passed' });
    const neverMade = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'failed' });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: neverMade.id }) : '[]');
    await assert.rejects(() => build(ws, basics), (e) => e.statusCode === 502 && /does not exist/i.test(e.message));
  });

  test('nothing finished at all: the error says to turn on new creatives or use Creative Studio - and never mentions approval', async () => {
    const { ws, basics } = await setup();
    await Creative.destroy({ where: { id: basics.creative } }); // the one the workspace starts with
    ai.generateText = async () => '[]';
    await assert.rejects(() => build(ws, basics), (e) => e.code === 'NO_ELIGIBLE_ASSETS' && /Generate new creatives/.test(e.message) && /Creative Studio/.test(e.message) && !/approv/i.test(e.message));
  });

  test('a picture whose quality check said "review" or "failed" can still be picked by a person; one never finished cannot', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7 });
    const failedCheck = await image(ws.org, { quality: 'failed', score: 3 });
    const neverMade = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'failed' });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: good.id }) : '[]');
    const draft = await build(ws, basics);
    const adId = draft.adSets[0].ads[0].id;
    const swap = (id) => srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/ads/${adId}/creative`, { token: ws.owner.token, body: { creativeSourceType: 'creative', creativeSourceId: id } });
    for (const c of [review, failedCheck]) {
      const r = await swap(c.id);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.data.ad.selectionWarning, undefined);
      assert.equal((await CampaignDraftAd.findByPk(adId)).creativeSelection.source, 'person');
    }
    const bad = await swap(neverMade.id);
    assert.equal(bad.status, 404);
    // the picker lists them plainly: no approval standing
    const list = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/available-creatives`, { token: ws.owner.token });
    const found = list.json.data.creatives.find((c) => c.id === review.id);
    assert.ok(found); assert.equal(found.standing, undefined);
    assert.ok(!list.json.data.creatives.some((c) => c.id === neverMade.id));
  });

  test('an asset that stopped being usable after the draft was made stops the approval before anything is created on Meta', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed' });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: good.id }) : '[]');
    const draft = await build(ws, basics);
    await good.update({ status: 'failed' });
    await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), (e) => e.code === 'ASSET_NOT_ELIGIBLE' && /Nothing was created on Meta/.test(e.message));
    assert.equal(meta.counts().campaigns, 0);
  });
});

describe('the Google Performance Max image pick', () => {
  const google = require('../../src/services/googleCampaignBuilder.service');
  test('without a choice, the best images of each shape are used and each pick is recorded', async () => {
    const ws = await h.makeWorkspace();
    const strong = await image(ws.org, { quality: 'passed', score: 9, aspect: '1:1' });
    const weak = await image(ws.org, { quality: 'passed', score: 7.6, aspect: '1:1' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const wide = await image(ws.org, { quality: 'passed', score: 8, aspect: '16:9' });
    const picked = await google.pickAssetGroupCreatives(ws.org, {});
    assert.deepEqual(picked.square.map((c) => c.id), [strong.id, weak.id, review.id].slice(0, picked.square.length));
    assert.equal(picked.square[0].id, strong.id);
    assert.deepEqual(picked.landscape.map((c) => c.id), [wide.id]);
    assert.equal(picked.selection.square[0].source, 'automatic');
    assert.ok(picked.selection.square[0].reasons.length > 0);
    assert.equal(picked.autoSelected, true);
  });

  test('a person may choose any finished image; one never finished is refused', async () => {
    const ws = await h.makeWorkspace();
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const neverMade = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'failed' });
    const ok = await google.pickAssetGroupCreatives(ws.org, { squareCreativeIds: [review.id], landscapeCreativeIds: [] });
    assert.deepEqual(ok.square.map((c) => c.id), [review.id]);
    assert.equal(ok.selection.square[0].source, 'person');
    await assert.rejects(() => google.pickAssetGroupCreatives(ws.org, { squareCreativeIds: [neverMade.id] }), (e) => e.statusCode === 400 || e.statusCode === 404);
  });

  test('the image list for the picker lists finished images plainly (no approval labels) and leaves out unfinished ones', async () => {
    const ws = await h.makeWorkspace();
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const neverMade = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'x', aspectRatio: '1:1', status: 'failed' });
    const list = await google.listEligibleCreatives(ws.org, ws.owner.id);
    const found = list.square.find((c) => c.id === review.id);
    assert.ok(found); assert.equal(found.standing, undefined);
    assert.ok(!list.square.some((c) => c.id === neverMade.id));
  });
});
