// Phase 4: which assets may go into an ad, how they are ranked, what the AI is shown, and a person's approve / reject decision.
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
  const c = await Creative.create({ organizationId: org, creativeType: 'social_post', prompt: `picture ${n}`, aspectRatio: aspect, status: 'completed', imageUrl: url || `https://img.example.test/p${n}.png`, productName, reviewed });
  if (quality !== 'unjudged') {
    await h.models.QualityEvaluation.create({ organizationId: org, subjectType: 'creative', subjectId: c.id, kind: 'creative', overall: score, verdict: quality === 'failed' ? 'reject' : 'acceptable', rubricVersion: 'test', metrics: { passed: quality === 'passed', metrics: {}, weakest: [] } });
    await profiles.refresh('creative', c);
  }
  return c;
};
const profileOf = (org, id, type = 'creative') => CreativeAssetProfile.findOne({ where: { organizationId: org, assetType: type, assetId: id } });

describe('eligibility', () => {
  test('passed is usable automatically; needs review and not-checked are held back with a reason; failed and rejected are never usable', async () => {
    const ws = await h.makeWorkspace();
    const passed = await image(ws.org, { quality: 'passed' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7 });
    const unchecked = await image(ws.org, { quality: 'unjudged' });
    const failed = await image(ws.org, { quality: 'failed', score: 4 });
    const a = await selection.assess(ws.org, {});
    const byId = (id) => [...a.eligible, ...a.excluded].find((e) => e.assetId === id);
    assert.equal(byId(passed.id).eligible, true);
    assert.equal(byId(review.id).code, 'needs_review');
    assert.match(byId(review.id).reason, /needs your review/i);
    assert.equal(byId(unchecked.id).code, 'unjudged');
    assert.equal(byId(failed.id).code, 'failed');
    assert.deepEqual(a.eligible.map((e) => e.assetId), [passed.id]);
  });

  test('a person approving an asset that needs review lets it in; rejecting a passed one keeps it out; a failed one cannot be approved', async () => {
    const ws = await h.makeWorkspace();
    const review = await image(ws.org, { quality: 'needs_review', score: 7 });
    const passed = await image(ws.org, { quality: 'passed' });
    const failed = await image(ws.org, { quality: 'failed', score: 4 });
    const path = (t, id) => `/organizations/${ws.org}/ad-assets/${t}/${id}/approval`;
    let r = await srv.call('PATCH', path('creative', review.id), { token: ws.owner.token, body: { status: 'approved' } });
    assert.equal(r.status, 200); assert.equal(r.json.data.asset.eligible, true); assert.equal(r.json.data.asset.code, 'approved');
    assert.equal((await Creative.findByPk(review.id)).reviewed, true); // Creative Studio's own mark follows
    r = await srv.call('PATCH', path('creative', passed.id), { token: ws.owner.token, body: { status: 'rejected' } });
    assert.equal(r.json.data.asset.eligible, false); assert.equal(r.json.data.asset.code, 'rejected');
    r = await srv.call('PATCH', path('creative', failed.id), { token: ws.owner.token, body: { status: 'approved' } });
    assert.equal(r.status, 400); assert.match(r.json.error.message, /failed its quality check/i);
    const a = await selection.assess(ws.org, {});
    assert.deepEqual(a.eligible.map((e) => e.assetId), [review.id]);
    // taking the decision back returns the asset to its quality-based standing
    r = await srv.call('PATCH', path('creative', passed.id), { token: ws.owner.token, body: { status: 'unreviewed' } });
    assert.equal(r.json.data.asset.eligible, true);
  });

  test('the decision survives a refresh but not a regenerated picture', async () => {
    const ws = await h.makeWorkspace();
    const c = await image(ws.org, { quality: 'needs_review', score: 7, url: 'https://img.example.test/v1.png' });
    await selection.setApproval(ws.org, ws.owner.id, 'creative', c.id, 'approved');
    await c.update({ prompt: 'a touch-up that keeps the same file' });
    await profiles.refresh('creative', await Creative.findByPk(c.id));
    assert.equal((await profileOf(ws.org, c.id)).approvalStatus, 'approved');
    await (await Creative.findByPk(c.id)).update({ imageUrl: 'https://img.example.test/v2.png', reviewed: false });
    const after2 = await profileOf(ws.org, c.id);
    assert.equal(after2.approvalStatus, 'unreviewed', 'new content needs a new decision');
    assert.equal(after2.decidedAt, null);
  });

  test('only members who can edit may decide; another workspace cannot touch the asset', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace();
    const c = await image(ws.org, { quality: 'needs_review', score: 7 });
    const r = await srv.call('PATCH', `/organizations/${other.org}/ad-assets/creative/${c.id}/approval`, { token: other.owner.token, body: { status: 'approved' } });
    assert.equal(r.status, 404);
    const bad = await srv.call('PATCH', `/organizations/${ws.org}/ad-assets/creative/${c.id}/approval`, { token: ws.owner.token, body: { status: 'maybe' } });
    assert.equal(bad.status, 422);
    const none = await srv.call('PATCH', `/organizations/${ws.org}/ad-assets/creative/${c.id}/approval`, { body: { status: 'approved' } });
    assert.equal(none.status, 401);
  });

  test('with the quality judge switched off nothing is held back for being unchecked; with approval required, only approved assets count', async () => {
    const ws = await h.makeWorkspace();
    const unchecked = await image(ws.org, { quality: 'unjudged' });
    const passed = await image(ws.org, { quality: 'passed' });
    env.quality.enabled = false;
    assert.ok((await selection.assess(ws.org, {})).eligible.some((e) => e.assetId === unchecked.id));
    env.quality.enabled = true;
    await selection.setApproval(ws.org, ws.owner.id, 'creative', unchecked.id, 'approved');
    const strict = await selection.assess(ws.org, { requireApproved: true });
    assert.deepEqual(strict.eligible.map((e) => e.assetId), [unchecked.id]);
    assert.equal(strict.excluded.find((e) => e.assetId === passed.id).code, 'needs_approval');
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

  test('the AI is shown only eligible assets, described by what they say and show - and what it picks is recorded with the reason', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed', score: 8.8 });
    const failed = await image(ws.org, { quality: 'failed', score: 3 });
    await selection.setApproval(ws.org, ws.owner.id, 'creative', basics.creative, 'rejected');
    const rejectedId = basics.creative;
    await (await Creative.findByPk(good.id)).update({ overlay: { headline: 'Rain-proof your commute' } });
    await profiles.refresh('creative', await Creative.findByPk(good.id));
    let seen = '';
    ai.generateText = async ({ system, prompt }) => { if (/building a concrete/i.test(system || '')) { seen = prompt; return answer({ id: good.id }); } return '[]'; };
    const draft = await build(ws, basics);
    assert.match(seen, new RegExp(`creative #${good.id} `));
    assert.match(seen, /Rain-proof your commute/);
    assert.match(seen, /quality: passed 8\.8\/10/);
    assert.doesNotMatch(seen, new RegExp(`creative #${failed.id}\\b`));
    assert.doesNotMatch(seen, new RegExp(`creative #${rejectedId}\\b`));
    const ad = await CampaignDraftAd.findOne({ where: { id: draft.adSets[0].ads[0].id } });
    assert.equal(ad.creativeSelection.source, 'ai');
    assert.equal(ad.creativeSelection.qualityStatus, 'passed');
    assert.match(ad.creativeSelection.aiReason, /picture says what the goal says/);
    assert.ok(ad.creativeSelection.reasons.length > 0);
  });

  test('an AI that names an asset it was not offered is refused, whatever the asset is', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed' });
    const failed = await image(ws.org, { quality: 'failed', score: 3 });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: failed.id }) : '[]');
    await assert.rejects(() => build(ws, basics), (e) => e.statusCode === 502 && /does not exist/i.test(e.message));
    assert.ok(good.id);
  });

  test('nothing usable: the error says how many need approval and where to go', async () => {
    const { ws, basics } = await setup();
    await image(ws.org, { quality: 'needs_review', score: 7 });
    await image(ws.org, { quality: 'failed', score: 3 });
    ai.generateText = async () => '[]';
    await assert.rejects(() => build(ws, basics), (e) => e.code === 'NO_ELIGIBLE_ASSETS' && /need your approval/.test(e.message) && /failed the quality check/.test(e.message) && /Library/.test(e.message));
  });

  test('approving what needed review makes the campaign buildable', async () => {
    const { ws, basics } = await setup();
    const c = await image(ws.org, { quality: 'needs_review', score: 7 });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: c.id }) : '[]');
    await assert.rejects(() => build(ws, basics), (e) => e.code === 'NO_ELIGIBLE_ASSETS');
    await selection.setApproval(ws.org, ws.owner.id, 'creative', c.id, 'approved');
    const draft = await build(ws, basics);
    assert.equal(draft.adSets[0].ads[0].creativeSourceId, c.id);
  });

  test('a person can hand-pick an asset that only needs review (with a warning) but not a failed or rejected one', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7 });
    const failed = await image(ws.org, { quality: 'failed', score: 3 });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: good.id }) : '[]');
    const draft = await build(ws, basics);
    const adId = draft.adSets[0].ads[0].id;
    const swap = (id) => srv.call('PATCH', `/organizations/${ws.org}/campaign-drafts/ads/${adId}/creative`, { token: ws.owner.token, body: { creativeSourceType: 'creative', creativeSourceId: id } });
    let r = await swap(review.id);
    assert.equal(r.status, 200); assert.match(r.json.data.ad.selectionWarning, /needs your review/i);
    assert.equal((await CampaignDraftAd.findByPk(adId)).creativeSelection.source, 'person');
    r = await swap(failed.id);
    assert.equal(r.status, 400); assert.equal(r.json.error.code, 'ASSET_NOT_ELIGIBLE');
    // the picker lists standings and leaves out what can never be used
    const list = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/available-creatives`, { token: ws.owner.token });
    const ids = list.json.data.creatives.map((c) => c.id);
    assert.ok(ids.includes(review.id)); assert.ok(!ids.includes(failed.id));
    assert.equal(list.json.data.creatives.find((c) => c.id === review.id).standing.code, 'needs_review');
  });

  test('an asset rejected after the draft was made stops the approval before anything is created on Meta', async () => {
    const { ws, basics } = await setup();
    const good = await image(ws.org, { quality: 'passed' });
    ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? answer({ id: good.id }) : '[]');
    const draft = await build(ws, basics);
    await selection.setApproval(ws.org, ws.owner.id, 'creative', good.id, 'rejected');
    await assert.rejects(() => b.approveDraft(ws.org, ws.owner.id, draft.id), (e) => e.code === 'ASSET_NOT_ELIGIBLE' && /Nothing was created on Meta/.test(e.message));
    assert.equal(meta.counts().campaigns, 0);
  });
});

describe('the Google Performance Max image pick', () => {
  const google = require('../../src/services/googleCampaignBuilder.service');
  test('without a choice, the best eligible images of each shape are used and each pick is recorded; held-back ones are reported', async () => {
    const ws = await h.makeWorkspace();
    const strong = await image(ws.org, { quality: 'passed', score: 9, aspect: '1:1' });
    const weak = await image(ws.org, { quality: 'passed', score: 7.6, aspect: '1:1' });
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const failed = await image(ws.org, { quality: 'failed', score: 3, aspect: '16:9' });
    const wide = await image(ws.org, { quality: 'passed', score: 8, aspect: '16:9' });
    const picked = await google.pickAssetGroupCreatives(ws.org, {});
    assert.deepEqual(picked.square.map((c) => c.id), [strong.id, weak.id]);
    assert.deepEqual(picked.landscape.map((c) => c.id), [wide.id]);
    assert.equal(picked.selection.square[0].source, 'automatic');
    assert.ok(picked.selection.square[0].reasons.length > 0);
    assert.ok(picked.excluded.some((e) => e.assetId === review.id && e.code === 'needs_review'));
    assert.ok(picked.excluded.some((e) => e.assetId === failed.id && e.code === 'failed'));
    assert.equal(picked.autoSelected, true);
  });

  test('a person may choose an image that needs review, but not a rejected or failed one', async () => {
    const ws = await h.makeWorkspace();
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const rejected = await image(ws.org, { quality: 'passed', aspect: '1:1' });
    await selection.setApproval(ws.org, ws.owner.id, 'creative', rejected.id, 'rejected');
    const ok = await google.pickAssetGroupCreatives(ws.org, { squareCreativeIds: [review.id], landscapeCreativeIds: [] });
    assert.deepEqual(ok.square.map((c) => c.id), [review.id]);
    assert.equal(ok.selection.square[0].source, 'person');
    await assert.rejects(() => google.pickAssetGroupCreatives(ws.org, { squareCreativeIds: [rejected.id] }), (e) => e.code === 'ASSET_NOT_ELIGIBLE');
  });

  test('the image list for the picker leaves out what can never be used and labels what needs approval', async () => {
    const ws = await h.makeWorkspace();
    const review = await image(ws.org, { quality: 'needs_review', score: 7, aspect: '1:1' });
    const failed = await image(ws.org, { quality: 'failed', score: 3, aspect: '1:1' });
    const list = await google.listEligibleCreatives(ws.org, ws.owner.id);
    assert.ok(list.square.some((c) => c.id === review.id && c.standing.code === 'needs_review'));
    assert.ok(!list.square.some((c) => c.id === failed.id));
  });
});
