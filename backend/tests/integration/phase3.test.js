// Phase 3: content ideas inside Create, one profile per generated asset, and the video-specific review.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');
const storage = require('../../src/services/storage');
const profiles = require('../../src/services/creativeAssetProfile.service');
const videoService = require('../../src/services/videoGeneration.service');
const { Carousel, Creative, Video, Script, ContentOpportunity, CreativeBrief, CreativeAssetProfile, QualityEvaluation } = h.models;

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, save: storage.saveFile, quality: { ...env.quality } };
afterEach(() => { ai.generateText = real.gen; storage.saveFile = real.save; Object.assign(env.quality, real.quality); });

const setup = async () => {
  const ws = await h.makeWorkspace({ description: 'Travel gear for frequent flyers.', currency: 'INR' });
  const product = await h.models.Product.create({ organizationId: ws.org, name: 'Roam Backpack', description: 'Waterproof laptop backpack.', price: 1999, features: ['Padded straps'], benefits: ['Keeps gear dry'], images: [] });
  return { ws, product };
};
const opp = (ws, o = {}) => ContentOpportunity.create({
  organizationId: ws.org, contentType: 'problem_solution', audience: 'Frequent flyers', painPoint: 'Laptops get wet in sudden rain', insight: 'Waterproofing matters more than size', angle: 'The rainy-commute stress test',
  desiredEmotion: 'relief', businessObjective: 'Drive backpack sales', format: 'carousel', evidence: ['Waterproof laptop backpack'], productName: 'Roam Backpack', fingerprint: `fp-${h.unique()}`, status: 'suggested', ...o,
});

describe('a content idea chosen in Create reaches the writer and the stored provenance', () => {
  const caption = (ws, body) => srv.call('POST', `/organizations/${ws.org}/captions/generate`, { token: ws.owner.token, body: { topic: 'Spring travel launch', platforms: ['instagram'], ...body } });
  const writer = (seen) => { ai.generateText = async (a) => { if (/social media copywriter/.test(a.system || '')) { seen.push(a); return JSON.stringify({ captions: [{ platform: 'instagram', text: 'The Roam Backpack keeps your laptop dry.', hashtags: [] }] }); } throw new Error('judge off'); }; };

  test('the angle, insight and evidence are in the prompt; the idea is recorded and spent', async () => {
    const { ws } = await setup(); const o = await opp(ws); const seen = []; writer(seen); env.quality.enabled = false;
    const r = await caption(ws, { opportunityId: o.id });
    assert.equal(r.status, 200, r.text);
    assert.match(seen[0].prompt, /Content idea the person chose/); assert.match(seen[0].prompt, /rainy-commute stress test/); assert.match(seen[0].prompt, /Waterproof laptop backpack/);
    assert.equal(r.json.data.provenance.opportunity.id, o.id); assert.deepEqual(r.json.data.provenance.opportunity.evidence, ['Waterproof laptop backpack']); assert.equal(r.json.data.provenance.selection.opportunityId, o.id);
    assert.equal((await o.reload()).status, 'used');
  });
  test('an idea\'s product is used when no product was chosen', async () => {
    const { ws, product } = await setup(); const o = await opp(ws); const seen = []; writer(seen); env.quality.enabled = false;
    const r = await caption(ws, { opportunityId: o.id });
    assert.equal(r.json.data.provenance.selection.productId, product.id); assert.match(seen[0].prompt, /Padded straps/);
  });
  test('another workspace\'s idea is refused with a readable message', async () => {
    const a = await setup(); const b = await setup(); const foreign = await opp(b.ws); const seen = []; writer(seen);
    const r = await caption(a.ws, { opportunityId: foreign.id });
    assert.equal(r.status, 404); assert.match(r.json.error.message, /content idea no longer exists/);
  });
  test('ideas can be asked for about a product or pillar by id, and only this workspace\'s own', async () => {
    const a = await setup(); const b = await setup(); let prompt = '';
    ai.generateText = async (x) => { prompt = x.prompt; return JSON.stringify({ opportunities: [{ contentType: 'problem_solution', audience: 'Frequent flyers', painPoint: 'Wet laptops in rain', insight: 'Waterproof beats size', angle: 'Rain test on a commute', desiredEmotion: 'relief', businessObjective: 'Sell the backpack', format: 'carousel', archetype: 'educational', evidence: ['Waterproof laptop backpack'] }] }); };
    const ok = await srv.call('POST', `/organizations/${a.ws.org}/content-opportunities/generate`, { token: a.ws.owner.token, body: { count: 1, productId: a.product.id } });
    assert.equal(ok.status, 201, ok.text); assert.match(prompt, /Focus on this product: Roam Backpack/); assert.equal(ok.json.data.opportunities[0].productName, 'Roam Backpack');
    const foreign = await srv.call('POST', `/organizations/${a.ws.org}/content-opportunities/generate`, { token: a.ws.owner.token, body: { count: 1, productId: b.product.id } });
    assert.equal(foreign.status, 404);
  });
});

describe('a script is reviewed before any video is made', () => {
  test('the generate response carries the structural review', async () => {
    const { ws } = await setup();
    ai.generateText = async () => JSON.stringify({ hook: 'Have you ever wondered why most backpacks fall apart after one single season of regular travel', scenes: [{ visual: 'Bag', voiceover: 'Meet the Roam Backpack', duration: '0-3s' }, { visual: 'Rain', voiceover: 'Free shipping and a lifetime guarantee', duration: '3-6s' }], cta: 'Shop now', estimatedLength: '20 seconds' });
    const r = await srv.call('POST', `/organizations/${ws.org}/scripts/generate`, { token: ws.owner.token, body: { topic: 'Roam Backpack rain test', scriptType: 'reels' } });
    assert.equal(r.status, 200, r.text);
    const rev = r.json.data.review; assert.equal(rev.status, 'failed'); assert.ok(rev.claims.blocked.length >= 1); assert.ok(rev.reasons.length >= 1); assert.equal(rev.notChecked.length, 2);
  });
  test('a script saved from an idea keeps it, and cannot point at another workspace\'s idea', async () => {
    const a = await setup(); const b = await setup(); const o = await opp(a.ws); const foreign = await opp(b.ws);
    const body = { scriptType: 'reels', topic: 'Rain test', hook: 'Stop scrolling', scenes: [{ visual: 'Bag', voiceover: 'Meet the bag', duration: '0-3s' }], cta: 'Shop now' };
    const ok = await srv.call('POST', `/organizations/${a.ws.org}/scripts`, { token: a.ws.owner.token, body: { ...body, opportunityId: o.id } });
    assert.equal(ok.status, 201, ok.text); assert.equal(ok.json.data.script.opportunityId, o.id);
    assert.equal((await srv.call('POST', `/organizations/${a.ws.org}/scripts`, { token: a.ws.owner.token, body: { ...body, opportunityId: foreign.id } })).status, 404);
  });
});

describe('a script saved from the AI preview is recorded as AI-generated', () => {
  test('the source the app sends is kept, an unknown source is refused, and no source still means manual', async () => {
    const a = await setup();
    const body = { scriptType: 'reels', topic: 'Rain test', hook: 'Stop scrolling', scenes: [{ visual: 'Bag', voiceover: 'Meet the bag', duration: '0-3s' }], cta: 'Shop now' };
    const call = (extra) => srv.call('POST', `/organizations/${a.ws.org}/scripts`, { token: a.ws.owner.token, body: { ...body, ...extra } });
    const ai = await call({ source: 'ai_generated' }); assert.equal(ai.status, 201, ai.text); assert.equal(ai.json.data.script.source, 'ai_generated');
    const plain = await call({}); assert.equal(plain.status, 201, plain.text); assert.equal(plain.json.data.script.source, 'manual');
    assert.equal((await call({ source: 'something_else' })).status, 422);
  });
});

describe('a finished video is reviewed, measured and profiled', () => {
  test('real ffmpeg render: the first frame is the hook, the review is stored, the idea is spent, a profile exists', async () => {
    const { ws, product } = await setup(); const o = await opp(ws);
    const saved = []; storage.saveFile = async (buf, { folder, filename }) => { saved.push({ folder, size: buf.length }); return { url: `/uploads/${folder}/${filename}` }; };
    const script = await Script.create({ organizationId: ws.org, scriptType: 'reels', topic: 'Roam Backpack rain test', hook: 'Rain ruins laptops', scenes: [{ visual: 'The Roam Backpack in rain', voiceover: 'The Roam Backpack stays dry in a downpour', duration: '0-4s' }, { visual: 'Padded straps close up', voiceover: 'Padded straps keep it comfortable', duration: '4-8s' }], cta: 'Shop now', opportunityId: o.id, source: 'manual' });
    const shots = videoService.buildShotsFromScript(script);
    assert.equal(shots[0].visual, 'Rain ruins laptops'); assert.equal(shots[shots.length - 1].visual, 'Shop now');
    const video = await videoService.generateVideo(ws.org, ws.owner.id, { scriptId: script.id, includeVoiceover: false, includeCaptions: true });
    assert.equal(video.status, 'completed', video.errorMessage);
    const v = await Video.findByPk(video.id);
    assert.ok(['passed', 'needs_review'].includes(v.qualityStatus), v.qualityStatus); assert.equal(v.quality.reviewKind, 'automatic'); assert.ok(v.quality.measured.durationSec > 3); assert.equal(v.quality.measured.hasAudio, false);
    assert.equal(v.opportunityId, o.id); assert.equal(v.productId, product.id);
    assert.equal((await o.reload()).status, 'used');
    const p = await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'video', assetId: v.id } });
    assert.ok(p); assert.equal(p.hook, 'Rain ruins laptops'); assert.equal(p.productId, product.id); assert.equal(p.opportunityId, o.id); assert.equal(p.qualityStatus, v.qualityStatus); assert.equal(p.funnelStage, 'consideration');
  });
});

describe('creative asset profiles', () => {
  test('a completed carousel gets a profile that carries its product, idea, hook and quality', async () => {
    const { ws, product } = await setup(); const o = await opp(ws);
    const c = await Carousel.create({ organizationId: ws.org, topic: 'Rain test', coverHeadline: 'Does it survive a monsoon?', sourceProductId: product.id, opportunityId: o.id, archetype: 'editorial', slides: [{ heading: 'a', body: 'b', role: 'proof' }], plan: { concept: 'A rain stress test', claims: { blocked: [], warnings: [] } }, status: 'pending' });
    assert.equal(await CreativeAssetProfile.count({ where: { organizationId: ws.org, assetType: 'carousel', assetId: c.id } }), 0, 'nothing to profile while it is still being made');
    await c.update({ status: 'completed' });
    const p = await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'carousel', assetId: c.id } });
    assert.equal(p.productId, product.id); assert.equal(p.opportunityId, o.id); assert.equal(p.hook, 'Does it survive a monsoon?'); assert.equal(p.angle, 'The rainy-commute stress test'); assert.equal(p.objective, 'Drive backpack sales'); assert.equal(p.funnelStage, 'consideration');
    assert.deepEqual(p.placements, ['feed', 'carousel_card', 'display']); assert.equal(p.qualityStatus, 'unjudged'); assert.equal(p.approvalStatus, 'unreviewed');
  });
  test('the weakest check decides, an unverified claim needs a person, a failed asset is failed', async () => {
    const { ws } = await setup();
    const c = await Carousel.create({ organizationId: ws.org, topic: 'T', coverHeadline: 'H', slides: [], plan: {}, status: 'completed' });
    await QualityEvaluation.create({ organizationId: ws.org, subjectType: 'carousel', subjectId: c.id, kind: 'content', overall: 8.4, verdict: 'accept', rounds: 0, metrics: { passed: true, metrics: {}, weakest: [] }, history: [] });
    await QualityEvaluation.create({ organizationId: ws.org, subjectType: 'carousel', subjectId: c.id, kind: 'creative', overall: 5.5, verdict: 'improve', rounds: 1, metrics: { passed: false, metrics: { product_accuracy: { score: 4, fix: 'Show the real bag' } }, weakest: ['product_accuracy'] }, history: [] });
    let p = await profiles.refresh('carousel', c);
    assert.equal(p.qualityStatus, 'needs_review'); assert.equal(Number(p.qualityScore), 5.5); assert.equal(p.productAccuracy.score, 4);
    await QualityEvaluation.create({ organizationId: ws.org, subjectType: 'carousel', subjectId: c.id, kind: 'creative', overall: 8.8, verdict: 'accept', rounds: 0, metrics: { passed: true, metrics: {}, weakest: [] }, history: [] });
    assert.equal((await profiles.refresh('carousel', c)).qualityStatus, 'passed');
    await c.update({ plan: { claims: { blocked: [{ type: 'discount', text: '50% off' }], warnings: [] } } });
    assert.equal((await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'carousel', assetId: c.id } })).qualityStatus, 'needs_review');
    await c.update({ status: 'failed' });
    assert.equal((await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'carousel', assetId: c.id } })).qualityStatus, 'failed');
  });
  test('a creative takes its idea from its brief; marking it reviewed approves it; a rejected score fails it', async () => {
    const { ws, product } = await setup(); const o = await opp(ws);
    const brief = await CreativeBrief.create({ organizationId: ws.org, opportunityId: o.id, creativeType: 'social_post', aspectRatio: '9:16', concept: 'Rain on a commute', storyArc: 'wet to dry', hook: 'Dry in any storm', visualDirection: { scene: 'a rainy platform' }, typography: {}, brand: {} });
    const cr = await Creative.create({ organizationId: ws.org, creativeType: 'social_post', prompt: 'p', aspectRatio: '9:16', productName: 'Roam Backpack', creativeBriefId: brief.id, imageUrl: 'https://img.example.test/a.png', status: 'completed', reviewed: false });
    let p = await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'creative', assetId: cr.id } });
    assert.equal(p.productId, product.id); assert.equal(p.opportunityId, o.id); assert.equal(p.hook, 'Dry in any storm'); assert.deepEqual(p.placements, ['story', 'reel']); assert.match(p.visualSummary, /Rain on a commute/); assert.equal(p.approvalStatus, 'unreviewed');
    await cr.update({ reviewed: true });
    assert.equal((await CreativeAssetProfile.findOne({ where: { id: p.id } })).approvalStatus, 'approved');
    await QualityEvaluation.create({ organizationId: ws.org, subjectType: 'creative', subjectId: cr.id, kind: 'creative', overall: 3, verdict: 'reject', rounds: 2, metrics: { passed: false, metrics: {}, weakest: [] }, history: [] });
    assert.equal((await profiles.refresh('creative', cr)).qualityStatus, 'failed');
  });
  test('older assets get a profile on demand, only completed ones, only this workspace\'s', async () => {
    const a = await setup(); const b = await setup();
    await Carousel.bulkCreate([{ organizationId: a.ws.org, topic: 'old', coverHeadline: 'Old one', slides: [], status: 'completed' }, { organizationId: a.ws.org, topic: 'pending', slides: [], status: 'pending' }, { organizationId: b.ws.org, topic: 'other', slides: [], status: 'completed' }]);
    assert.equal(await CreativeAssetProfile.count({ where: { organizationId: a.ws.org } }), 0);
    assert.equal(await profiles.ensureProfiles(a.ws.org), 1);
    assert.equal(await profiles.ensureProfiles(a.ws.org), 0, 'a second pass makes nothing new');
    assert.deepEqual((await profiles.list(a.ws.org)).map((p) => p.hook), ['Old one']);
    assert.equal((await profiles.list(b.ws.org)).length, 0);
  });
  test('deleting an asset removes its profile; a profile refresh never overwrites recorded performance', async () => {
    const { ws } = await setup();
    const c = await Carousel.create({ organizationId: ws.org, topic: 'T', coverHeadline: 'H', slides: [], status: 'completed' });
    const p = await CreativeAssetProfile.findOne({ where: { organizationId: ws.org, assetType: 'carousel', assetId: c.id } });
    await p.update({ performance: { ctr: 1.8 } });
    await c.update({ coverHeadline: 'H2', status: 'completed', plan: { concept: 'x' } });
    assert.deepEqual((await p.reload()).performance, { ctr: 1.8 });
    await c.destroy();
    assert.equal(await CreativeAssetProfile.count({ where: { id: p.id } }), 0);
  });
});
