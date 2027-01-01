// Phase 4: a picture per slide. Providers and storage are stubbed; what is checked is what would be asked of them and what is saved.
const h = require('../helpers/db');
const { fakeStorage, restoreStorage } = require('../helpers/storage');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const service = require('../../src/services/carouselGeneration.service');
const gate = require('../../src/services/assetGate.service');
const approvals = require('../../src/services/assetApproval.service');
const stale = require('../../src/services/staleGeneration.service');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');

const real = { img: imageProvider.generateImage, gen: ai.generateText, get: axios.get, q: env.quality.enabled };
afterEach(() => { imageProvider.generateImage = real.img; restoreStorage(); ai.generateText = real.gen; axios.get = real.get; env.quality.enabled = real.q; });
after(() => h.sequelize.close());

const slide = (role, layout, i) => ({ role, layout, headline: `Headline number ${i}`, body: `A short body for frame ${i}.`, visual: `Scene ${i}: a different place ${i}`, transition: 'swipe_cue' });
const PLAN = (archetype) => ({
  concept: 'A cold drink for every part of a summer day', format: 'story', visualTheme: 'bright summer light', archetype,
  designSystem: { primaryColor: '#B00020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: [slide('hook', 'photo_full', 1), slide('problem', 'photo_full', 2), slide('solution', 'photo_split', 3), slide('example', 'closeup', 4), slide('cta', 'photo_full', 5)],
});

const world = async (archetype = 'product_led') => {
  const ws = await h.makeWorkspace();
  await h.models.Product.create({ organizationId: ws.org, name: 'Cola', category: 'beverage', images: ['https://img.example.test/cola.png'] });
  const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#c11' } }).png().toBuffer();
  const sent = []; let failNext = () => false; let n = 0;
  env.quality.enabled = false;
  imageProvider.generateImage = async (req) => { sent.push(req); if (failNext(req, sent.length)) throw new Error('provider down'); return png; };
  const kept = fakeStorage(async (b, { folder, filename }) => { n += 1; return { url: `https://files.example.test/${folder}/${n}-${filename}` }; });
  axios.get = async () => ({ data: png, headers: { 'content-type': 'image/png' } });
  ai.generateText = async (a) => (a.operation === 'socialPostReview' ? JSON.stringify({ issues: [], score: 5 }) : JSON.stringify(PLAN(archetype)));
  const make = (over = {}) => service.generateCarousel(ws.org, ws.owner.id, { topic: 'Summer with Cola', productName: 'Cola', archetype, ...over });
  return { ws, sent, make, kept, fail: (fn) => { failNext = fn; } };
};
const urls = (c) => [c.coverImageUrl, ...c.slides.map((s) => s.imageUrl)];

describe('a picture per slide', () => {
  test('a product-led carousel makes five different requests, each with the product photo as identity', async () => {
    const w = await world();
    const c = await w.make();
    assert.equal(c.status, 'completed', c.errorMessage);
    assert.equal(w.sent.length, 5);
    assert.equal(new Set(w.sent.map((r) => r.prompt)).size, 5);
    for (const r of w.sent) { assert.match(r.referenceImages[0].label, /PRODUCT IDENTITY/); assert.match(r.prompt, /PRODUCT PLACEMENT:/); }
    const board = c.plan.storyboard;
    assert.equal(new Set(board.map((s) => s.placement)).size, 5, 'no placement repeats');
    assert.equal(new Set(board.map((s) => s.view)).size, 5);
    assert.equal(new Set(board.map((s) => s.setting)).size, 5);
    assert.equal(new Set(urls(c)).size, 5);
    assert.equal(c.plan.continuity.mode, 'graphics');
    assert.equal((await gate.statesFor(w.ws.org, 'carousel', c.id)).length, 5);
  });

  test('a graphic-led carousel keeps the continuous background', async () => {
    const w = await world('editorial');
    ai.generateText = async (a) => (a.operation === 'socialPostReview' ? '{"issues":[],"score":5}' : JSON.stringify({ ...PLAN('editorial'), slides: PLAN('editorial').slides.map((s, i) => ({ ...s, layout: i === 4 ? 'cta_card' : i === 0 ? 'photo_full' : i % 2 ? 'quote' : 'statement' })) }));
    const c = await w.make();
    assert.equal(c.status, 'completed', c.errorMessage);
    assert.equal(c.plan.slideImagery, undefined);
    assert.equal(w.sent.length, 1); assert.ok(!w.sent[0].referenceImages?.length);
  });

  test('regenerating one slide changes only that file, drops only its approval, and is capped', async () => {
    const w = await world();
    const c = await w.make();
    const before = urls(c);
    const states = await gate.statesFor(w.ws.org, 'carousel', c.id);
    const credits = async () => (await h.sequelize.query('SELECT * FROM credit_ledger WHERE organization_id = ?', { replacements: [w.ws.org] }).catch(() => [[]]))[0].length;
    const spent = await credits();
    const after_ = await service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, 's2', 'make it a beach');
    assert.equal(w.sent.length, 6); assert.match(w.sent[5].prompt, /make it a beach/);
    const now = urls(after_);
    assert.deepEqual(now.map((u, i) => u === before[i]), [true, true, false, true, true]);
    const next = await gate.statesFor(w.ws.org, 'carousel', c.id);
    assert.deepEqual(next.map((x) => x.version), [1, 1, 2, 1, 1]);
    assert.equal(next[1].versionId, states[1].versionId);
    assert.equal(await credits(), spent);
    await service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, 's2');
    await assert.rejects(() => service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, 's2'), (e) => e.code === 'REGENERATION_LIMIT');
    assert.ok(approvals);
  });

  test('a failed regeneration changes nothing and does not use up an attempt', async () => {
    const w = await world();
    const c = await w.make(); const before = urls(c);
    w.fail(() => true);
    await assert.rejects(() => service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, 'cover'), (e) => e.code === 'AI_PROVIDER_ERROR');
    await c.reload();
    assert.deepEqual(urls(c), before); assert.equal(c.plan.regenerations.cover, 0);
  });

  test('one failed picture is retried, then drawn without cropping the product; all failed means a failed carousel', async () => {
    const w = await world();
    w.fail((req) => /frame 2 of 5/.test(req.prompt));
    const c = await w.make();
    assert.equal(c.status, 'completed'); assert.equal(w.sent.length, 6);
    assert.equal(c.slides[0].layout, 'statement'); assert.ok(c.plan.warnings.some((x) => /slide 2: its picture/.test(x)));
    w.fail(() => true);
    assert.equal((await w.make()).status, 'failed');
  });

  test('the previewed storyboard is what gets drawn; an edited one is refused', async () => {
    const w = await world();
    const params = { topic: 'Summer with Cola', productName: 'Cola', archetype: 'product_led' };
    const preview = await service.previewStoryboard(w.ws.org, w.ws.owner.id, params);
    assert.equal(w.sent.length, 0); assert.equal(preview.plan.storyboard.length, 5);
    const approvedPlan = JSON.stringify(preview.plan);
    const c = await w.make({ approvedPlan, storyboardSignature: preview.signature });
    assert.equal(c.status, 'completed', c.errorMessage); assert.deepEqual(c.plan.storyboard.map(({ pictureSize, ...shot }) => shot), preview.plan.storyboard); // pictureSize is recorded at generation
    assert.ok(c.plan.storyboard.every((shot) => shot.pictureSize === '256x256'));
    await assert.rejects(() => w.make({ approvedPlan: approvedPlan.replace('Headline number 1', 'Free for everyone'), storyboardSignature: preview.signature }), /no longer matches/);
  });

  test('rows left pending by an interrupted server are marked failed; recent ones are left alone', async () => {
    const w = await world();
    const make = () => h.models.Carousel.create({ organizationId: w.ws.org, topic: 'stuck', status: 'pending' });
    const old = await make(); const fresh = await make();
    await h.sequelize.query('UPDATE carousels SET updated_at = ? WHERE id = ?', { replacements: [new Date(Date.now() - 3 * stale.STALE_MS).toISOString().slice(0, 19).replace('T', ' '), old.id] });
    await stale.recoverStale();
    await old.reload(); await fresh.reload();
    assert.deepEqual([old.status, fresh.status], ['failed', 'pending']);
  });
});

describe('reference roles in a carousel', () => {
  const file = async (name) => ({ buffer: await sharp({ create: { width: 32, height: 32, channels: 3, background: name === 'can' ? '#c11' : name === 'person' ? '#da9' : '#19c' } }).png().toBuffer(), mimetype: 'image/png', originalname: `${name}.png` });
  const roleNames = (req) => req.referenceImages.map((r) => /is ([A-Z ]+)\./.exec(r.label)[1]);
  const run = async (w, roles, names, over = {}) => service.generateCarousel(w.ws.org, w.ws.owner.id, { topic: 'Summer with Cola', archetype: 'product_led', referenceRoles: roles, ...over }, await Promise.all(names.map(file)));

  test('product, model and style each reach the pictures they belong to, with the same person on several slides', async () => {
    const w = await world();
    const c = await run(w, ['product_identity', 'model_identity', 'brand_style'], ['can', 'person', 'style']);
    assert.equal(c.status, 'completed', c.errorMessage);
    for (const r of w.sent) { assert.equal(roleNames(r)[0], 'PRODUCT IDENTITY'); assert.ok(roleNames(r).includes('BRAND STYLE ONLY')); }
    const withPerson = w.sent.filter((r) => roleNames(r).includes('MODEL IDENTITY'));
    assert.ok(withPerson.length >= 2 && withPerson.length < w.sent.length, `${withPerson.length}`);
    for (const r of withPerson) assert.match(r.prompt, /Interaction: the person in the MODEL IDENTITY picture/);
    assert.deepEqual(c.plan.references.map((x) => x.role), ['model_identity', 'brand_style']);
    const i = c.plan.storyboard.findIndex((s) => s.person && s.index > 0);
    await service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, c.slides[i - 1].id);
    assert.ok(roleNames(w.sent.at(-1)).includes('MODEL IDENTITY'), 'regeneration keeps the same person');
  });

  test('a carousel deleted while it is being made leaves none of its uploaded photos behind', async () => {
    const w = await world(); let during = 0;
    const draw = imageProvider.generateImage;
    imageProvider.generateImage = async (r) => { if (!during) { during = w.kept.size; await h.models.Carousel.destroy({ where: { organizationId: w.ws.org } }); } return draw(r); };
    await run(w, ['product_identity', 'model_identity'], ['can', 'person']);
    assert.deepEqual([during, w.kept.size], [2, 0]);
  });

  test('a selected product stays the identity when only guiding pictures are uploaded; layout guides the cover only', async () => {
    const w = await world();
    const c = await run(w, 'scene,layout', ['place', 'grid'], { productName: 'Cola' });
    assert.equal(c.status, 'completed', c.errorMessage);
    for (const r of w.sent) assert.equal(roleNames(r)[0], 'PRODUCT IDENTITY');
    assert.equal(w.sent.filter((r) => roleNames(r).includes('LAYOUT ONLY')).length, 1);
  });

  test('what does not fit on a slide is recorded, never the product', async () => {
    const w = await world();
    const c = await run(w, ['model_identity', 'brand_style', 'layout'], ['person', 'style', 'grid'], { productName: 'Cola' });
    const cover = c.plan.storyboard[0];
    assert.equal(cover.uses[0], 'product_identity');
    assert.deepEqual(cover.leftOut.map((x) => x.role), cover.uses.includes('model_identity') ? ['layout'] : []);
  });

  test('guiding pictures without any product are refused, and unused ones are said so', async () => {
    const w = await world();
    const bare = await world();
    await h.models.Product.destroy({ where: { organizationId: bare.ws.org } });
    await assert.rejects(() => run(bare, ['model_identity'], ['person']), /cannot define the product/);
    assert.equal(bare.sent.length, 0);
    const c = await run(w, ['product_identity', 'brand_style'], ['can', 'style'], { slideImagery: 'background' });
    assert.ok(c.plan.warnings.some((x) => /reference picture\(s\) not used/.test(x)));
  });
});


describe('bad slides are not passed', () => {
  test('a slide whose picture failed needs review even though its drawn stand-in reviews cleanly', async () => {
    const w = await world();
    w.fail((req) => /frame 2 of 5/.test(req.prompt));
    const vision = ai.capabilities.vision; ai.capabilities.vision = true;
    try {
      const c = await w.make();
      const states = await gate.statesFor(w.ws.org, 'carousel', c.id);
      assert.deepEqual(states.map((x) => x.state), ['passed', 'needs_review', 'passed', 'passed', 'passed']);
      assert.ok(states[1].reasons.includes('picture_missing'));
      await assert.rejects(() => gate.assertEligible(w.ws.org, [{ sourceType: 'carousel', sourceId: c.id }]), (e) => e.code === 'ASSET_NOT_APPROVED');
    } finally { ai.capabilities.vision = vision; }
  });

  test('a weak carousel-wide score holds every slide for review', async () => {
    const w = await world();
    env.quality.enabled = true;
    const base = ai.generateText; const vision = ai.capabilities.vision; ai.capabilities.vision = true;
    const metrics = Object.fromEntries(['visual_quality', 'composition', 'brand_consistency', 'readability', 'mobile_suitability', 'product_accuracy'].map((k) => [k, { score: 2, reason: 'weak', fix: 'fix it' }]));
    ai.generateText = async (a) => (a.operation === 'carouselVisualJudge' ? JSON.stringify({ metrics }) : a.operation === 'contentQualityJudge' ? '{}' : base(a));
    try {
      const c = await w.make();
      assert.equal(c.status, 'completed', c.errorMessage);
      const states = await gate.statesFor(w.ws.org, 'carousel', c.id);
      assert.deepEqual([...new Set(states.map((x) => x.state))], ['needs_review']);
      assert.ok(states.every((x) => x.reasons.includes('carousel_design_weak')));
    } finally { ai.capabilities.vision = vision; }
  });
});
