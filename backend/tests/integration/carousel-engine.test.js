const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const sharp = require('sharp');
const axios = require('axios');
const ai = require('../../src/services/ai');
const storage = require('../../src/services/storage');
const carouselGeneration = require('../../src/services/carouselGeneration.service');

let srv; let photoPng;
before(async () => {
  srv = await start();
  photoPng = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).png().toBuffer();
});
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText; const realSave = storage.saveFile; const realGet = axios.get; const realError = console.error;
afterEach(() => { ai.generateText = realGenerate; storage.saveFile = realSave; axios.get = realGet; console.error = realError; });

const slide = (role, over = {}) => ({ role, headline: `${role} headline`, body: 'A short supporting line.', visual: 'what the frame shows', layout: 'statement', transition: 'shape_continues', ...over });
const plan = (over = {}) => ({
  concept: 'Balance beats capacity', format: 'educational_story', visualTheme: 'premium editorial',
  designSystem: { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'rings' },
  slides: [slide('hook', { layout: 'photo_full', transition: 'swipe_cue', headline: 'Your bag is badly balanced' }), slide('problem'), slide('insight', { layout: 'photo_split' }), slide('step', { layout: 'numbered' }), slide('proof', { layout: 'quote' }), slide('cta', { layout: 'cta_card', transition: 'none', headline: 'Follow for more' })],
  ...over,
});
const calls = [];
// `calls` are the planner's calls; the Quality Judge's calls (covered in carousel-quality.test.js) get an unusable answer here, so they are skipped
const aiSays = (...answers) => {
  calls.length = 0;
  ai.generateText = async (args) => {
    if (args.operation === 'contentQualityJudge' || args.operation === 'carouselVisualJudge' || args.operation === 'socialPostReview') return '{}';
    calls.push(args); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === 'string' ? a : JSON.stringify(a);
  };
};
const saved = new Map();
const stubWorld = ({ photo = true } = {}) => {
  saved.clear();
  storage.saveFile = async (buffer, { filename }) => { const url = `https://img.example.test/${filename}`; saved.set(url, buffer); return { url }; };
  axios.get = async () => { if (!photo) throw new Error('unreachable'); return { data: photoPng }; };
};
const workspace = async ({ brand = true } = {}) => {
  const ws = await h.makeWorkspace({ description: 'Waterproof laptop backpack for business travelers.' });
  if (brand) await h.row('brand_profiles', { organization_id: ws.org, brand_colors: JSON.stringify(['#0B6E4F', '#F7F3E8']) });
  return ws;
};
const product = (ws, images = ['https://img.example.test/p.png']) => h.row('products', { organization_id: ws.org, name: `Pack ${h.unique()}`, images: JSON.stringify(images) }).then(async (id) => (await h.models.Product.findByPk(id)).name);
const hash = (b) => crypto.createHash('sha1').update(b).digest('hex');
const gen = (ws, data, userId) => carouselGeneration.generateCarousel(ws.org, userId || ws.owner.id, data);

describe('the new carousel engine', () => {
  test('plans one story, stores the whole plan and draws every frame from it', async () => {
    const ws = await workspace(); const name = await product(ws); stubWorld(); aiSays(plan());
    const c = await gen(ws, { topic: 'Why capacity is the wrong way to choose a bag', productName: name });
    assert.equal(c.status, 'completed'); assert.equal(c.engineVersion, 2);
    assert.equal(c.plan.concept, 'Balance beats capacity'); assert.equal(c.plan.slides.length, 6);
    assert.deepEqual(c.plan.slides.map((s) => s.role), ['hook', 'problem', 'insight', 'step', 'proof', 'cta']);
    assert.equal(c.plan.designSystem.primaryColor, '#0B6E4F'); assert.equal(c.plan.designSystem.colorSources.primary, 'brand');
    // the contract other code relies on
    assert.equal(c.coverHeadline, 'Your bag is badly balanced'); assert.equal(c.cta, 'Follow for more');
    assert.equal(c.slides.length, 5); assert.equal(c.slides[4].isCta, true); assert.ok(c.slides.slice(0, 4).every((s) => !s.isCta));
    assert.deepEqual(c.slides.map((s) => s.role), ['problem', 'insight', 'step', 'proof', 'cta']);
    const urls = [c.coverImageUrl, ...c.slides.map((s) => s.imageUrl)];
    assert.equal(urls.length, 6); assert.equal(new Set(urls).size, 6);
    for (const u of urls) { const m = await sharp(saved.get(u)).metadata(); assert.deepEqual([m.width, m.height], [1080, 1080]); }
    assert.equal(new Set(urls.map((u) => hash(saved.get(u)))).size, 6);
    assert.equal(c.sourceProductId !== null, true);
    assert.deepEqual(c.slides.map((s) => s.layout), ['statement', 'photo_split', 'numbered', 'quote', 'cta_card']);
  });
  test('the photo runs through the carousel, not just the cover', async () => {
    const ws = await workspace(); const name = await product(ws);
    stubWorld(); aiSays(plan());
    const withPhoto = await gen(ws, { topic: 'Why capacity is wrong', productName: name });
    const splitFrame = saved.get(withPhoto.slides[1].imageUrl); // read before the next run clears the store
    stubWorld(); aiSays(plan());
    const without = await gen(ws, { topic: 'Why capacity is wrong' });
    assert.equal(withPhoto.slides[1].layout, 'photo_split'); assert.equal(without.slides[1].layout, 'statement');
    assert.match(without.plan.warnings.join(), /needs a product photo/);
    const [r, , b] = [...(await sharp(splitFrame).extract({ left: 540, top: 100, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    assert.ok(b > r + 40, 'the blue photo is showing in the photo half');
  });
  test('an uploaded reference image is the photo that runs through the slides (no product needed, and it wins over a product photo)', async () => {
    const ws = await workspace();
    const redPng = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#CC2222' } }).png().toBuffer();
    stubWorld(); aiSays(plan());
    const c = await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Why capacity is wrong' }, [{ buffer: redPng, mimetype: 'image/png', originalname: 'ref.png' }]);
    assert.equal(c.status, 'completed'); assert.match(calls[0].prompt, /photo IS available/);
    assert.equal(c.slides[1].layout, 'photo_split'); assert.equal(c.sourceProductId, null);
    const [r, , b] = [...(await sharp(saved.get(c.slides[1].imageUrl)).extract({ left: 540, top: 100, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    assert.ok(r > b + 40, 'the red upload is showing, not the blue product photo');
    const name = await product(ws); stubWorld(); aiSays(plan());
    const both = await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Why capacity is wrong', productName: name }, [{ buffer: redPng, mimetype: 'image/png', originalname: 'ref.png' }]);
    const [r2, , b2] = [...(await sharp(saved.get(both.slides[1].imageUrl)).extract({ left: 540, top: 100, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    assert.ok(r2 > b2 + 40, 'the upload wins over the product photo'); assert.equal(both.sourceProductId, null);
  });
  test('over HTTP the generate route takes the upload as a multipart reference image and still takes plain JSON', async () => {
    const ws = await workspace(); stubWorld(); aiSays(plan());
    const form = new FormData(); form.append('topic', 'Why capacity is wrong'); form.append('useProductPhoto', 'true');
    form.append('referenceImages', new Blob([photoPng], { type: 'image/png' }), 'ref.png');
    const withFile = await srv.call('POST', `/organizations/${ws.org}/carousels/generate`, { token: ws.owner.token, raw: form });
    assert.equal(withFile.status, 201, withFile.text.slice(0, 200));
    assert.equal(withFile.json.data.carousel.slides[1].layout, 'photo_split');
    aiSays(plan());
    const plain = await srv.call('POST', `/organizations/${ws.org}/carousels/generate`, { token: ws.owner.token, body: { topic: 'Why capacity is wrong' } });
    assert.equal(plain.status, 201, plain.text.slice(0, 200));
  });
  test('the old flag name still works, and turning the photo off is honoured and told to the AI', async () => {
    const ws = await workspace(); const name = await product(ws);
    stubWorld(); aiSays(plan());
    await gen(ws, { topic: 'Why capacity is wrong', productName: name, useProductPhotoForCover: false });
    assert.match(calls[0].prompt, /No product photo is available/);
    stubWorld(); aiSays(plan());
    await gen(ws, { topic: 'Why capacity is wrong', productName: name, useProductPhoto: false, useProductPhotoForCover: true });
    assert.match(calls[0].prompt, /No product photo is available/);
    stubWorld(); aiSays(plan());
    await gen(ws, { topic: 'Why capacity is wrong', productName: name, useProductPhotoForCover: true });
    assert.match(calls[0].prompt, /photo IS available/);
  });
  test('a product with no photos, or an unreachable photo, still gives a finished carousel and says why', async () => {
    const ws = await workspace(); const bare = await product(ws, []); stubWorld(); aiSays(plan());
    const a = await gen(ws, { topic: 'Why capacity is wrong', productName: bare });
    assert.equal(a.status, 'completed'); assert.match(calls[0].prompt, /No product photo is available/); assert.equal(a.sourceProductId, null);
    const name = await product(ws); stubWorld({ photo: false }); aiSays(plan());
    const b = await gen(ws, { topic: 'Why capacity is wrong', productName: name });
    assert.equal(b.status, 'completed'); assert.match(b.plan.warnings.join(), /could not be reached/); assert.equal(b.coverImageUrl !== null, true);
  });
  test('an unusable first plan is asked for again with a FIXED description of the problem, never the model\'s own words', async () => {
    const ws = await workspace(); stubWorld();
    const bad = plan({ concept: 'CANARY-concept-text', slides: plan().slides.slice(1) }); // no hook first
    aiSays(bad, plan());
    const c = await gen(ws, { topic: 'Why capacity is wrong' });
    assert.equal(c.status, 'completed'); assert.equal(calls.length, 2);
    assert.match(calls[1].prompt, /previous answer was rejected/); assert.match(calls[1].prompt, /first slide must have role "hook"/);
    assert.ok(!calls[1].prompt.includes('CANARY'));
    assert.ok(!calls[0].prompt.includes('previous answer'));
  });
  test('unparseable text is retried once too', async () => {
    const ws = await workspace(); stubWorld(); aiSays('not json at all', plan());
    assert.equal((await gen(ws, { topic: 'Why capacity is wrong' })).status, 'completed'); assert.equal(calls.length, 2);
  });
  test('two bad answers in a row: a clean 502, nothing stored, nothing leaked to the logs', async () => {
    const ws = await workspace(); stubWorld();
    const lines = []; console.error = (...a) => lines.push(a.join(' '));
    aiSays(plan({ concept: 'CANARY-secret-concept', slides: plan().slides.slice(1) }));
    await assert.rejects(gen(ws, { topic: 'Why capacity is wrong' }), (e) => e.statusCode === 502 && e.code === 'AI_PARSE_ERROR');
    assert.equal(calls.length, 2);
    assert.equal((await h.models.Carousel.count({ where: { organizationId: ws.org } })), 0);
    assert.ok(!lines.join('\n').includes('CANARY')); assert.match(lines.join('\n'), /invalid_shape/);
  });
  test('provider failure is a 502 after ONE call (it is not retried)', async () => {
    const ws = await workspace(); stubWorld(); calls.length = 0;
    ai.generateText = async () => { calls.push(1); throw new Error('provider down'); };
    await assert.rejects(gen(ws, { topic: 'Why capacity is wrong' }), (e) => e.code === 'AI_PROVIDER_ERROR');
    assert.equal(calls.length, 1); assert.equal((await h.models.Carousel.count({ where: { organizationId: ws.org } })), 0);
  });
  test('a rendering failure marks the carousel failed but keeps the plan', async () => {
    const ws = await workspace(); stubWorld(); aiSays(plan());
    storage.saveFile = async () => { throw new Error('disk full'); };
    const lines = []; console.error = (...a) => lines.push(a.join(' '));
    const c = await gen(ws, { topic: 'Why capacity is wrong' });
    assert.equal(c.status, 'failed'); assert.match(c.errorMessage, /disk full/); assert.equal(c.plan.concept, 'Balance beats capacity');
  });
  test('hostile text in the plan is drawn as text and cannot stop the carousel', async () => {
    const ws = await workspace(); stubWorld();
    const slides = plan().slides; slides[1] = { ...slides[1], headline: '<script>alert(1)</script> & "x"', body: '</text><image href="http://evil.test/x.png"/>' };
    aiSays(plan({ slides }));
    const c = await gen(ws, { topic: 'Why capacity is wrong' });
    assert.equal(c.status, 'completed');
  });
  test('a content opportunity feeds the story and is marked used; another workspace\'s is refused first', async () => {
    const ws = await workspace(); const other = await workspace(); stubWorld();
    const mk = (w) => h.models.ContentOpportunity.create({ organizationId: w.org, contentType: 'problem_solution', audience: 'frequent business travelers', painPoint: 'shoulders ache after a day with a laptop', insight: 'weight distribution beats capacity', angle: `angle ${h.unique()}`, desiredEmotion: 'surprise', businessObjective: 'build authority', format: 'carousel', fingerprint: h.unique() + h.unique() });
    const mine = await mk(ws); const foreign = await mk(other);
    aiSays(plan());
    await assert.rejects(gen(ws, { topic: 'Why capacity is wrong', opportunityId: foreign.id }), (e) => e.statusCode === 404);
    assert.equal(calls.length, 0); assert.equal((await h.models.Carousel.count({ where: { organizationId: ws.org } })), 0);
    const c = await gen(ws, { topic: 'Why capacity is wrong', opportunityId: mine.id });
    assert.match(calls[0].prompt, /shoulders ache after a day/); assert.match(calls[0].prompt, /weight distribution beats capacity/);
    assert.equal(c.opportunityId, mine.id); assert.equal((await h.models.ContentOpportunity.findByPk(mine.id)).status, 'used');
  });
  test('the prompt carries the topic, the business context and the rules; it no longer asks for the old text-slide format', async () => {
    const ws = await workspace(); stubWorld(); aiSays(plan());
    await gen(ws, { topic: 'Why capacity is wrong' });
    assert.match(calls[0].prompt, /Why capacity is wrong/); assert.match(calls[0].prompt, /Waterproof laptop backpack/);
    assert.match(calls[0].system, /ONE Instagram carousel/); assert.match(calls[0].system, /designSystem/); assert.match(calls[0].system, /transition/);
    assert.ok(!/coverHeadline|text\/argument-style/.test(calls[0].system));
  });
  test('what social posting reads still works: cover first, then the frames, one image per planned slide', async () => {
    const ws = await workspace(); stubWorld(); aiSays(plan());
    const c = await gen(ws, { topic: 'Why capacity is wrong' });
    const urls = [c.coverImageUrl, ...(c.slides || []).map((s) => s.imageUrl)].filter(Boolean);
    assert.equal(urls.length, c.plan.slides.length);
  });
  test('carousels made before the new engine are still listed', async () => {
    const ws = await workspace();
    await h.row('carousels', { organization_id: ws.org, topic: 'Old one', status: 'completed', cover_headline: 'Old', slides: JSON.stringify([{ heading: 'a', body: 'b', imageUrl: 'https://x.test/a.png' }]) });
    const r = await srv.call('GET', `/organizations/${ws.org}/carousels`, { token: ws.owner.token });
    assert.equal(r.status, 200); assert.equal(r.json.data.carousels[0].engineVersion, 1); assert.equal(r.json.data.carousels[0].plan, null);
  });
});

describe('carousel endpoint', () => {
  const post = (ws, body, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/carousels/generate`, { token, body });
  test('generates end to end over HTTP', async () => {
    const ws = await workspace(); stubWorld(); aiSays(plan());
    const r = await post(ws, { topic: 'Why capacity is wrong', extra: 'ignored' });
    assert.equal(r.status, 201); assert.equal(r.json.data.carousel.status, 'completed'); assert.equal(r.json.data.carousel.plan.slides.length, 6);
  });
  test('validation, roles, tenancy and the plan gate', async () => {
    const ws = await workspace(); const other = await workspace(); const viewer = await ws.withRole('viewer'); stubWorld(); aiSays(plan());
    assert.equal((await post(ws, { topic: 'abc' })).status, 422);
    assert.equal((await post(ws, { topic: 'Why capacity is wrong', opportunityId: 'x' })).status, 422);
    assert.equal((await post(ws, { topic: 'Why capacity is wrong', useProductPhoto: 'maybe' })).status, 422);
    assert.equal((await post(ws, { topic: 'Why capacity is wrong' }, viewer.token)).status, 403);
    assert.equal((await post(ws, { topic: 'Why capacity is wrong' }, other.owner.token)).status, 404);
    const gated = await h.makeWorkspace({ plan_id: null });
    assert.equal((await post(gated, { topic: 'Why capacity is wrong' })).status, 403);
    assert.equal((await post(ws, { topic: 'Why capacity is wrong', opportunityId: 99999999 })).status, 404);
  });
});

describe('carousel image quality states', () => {
  test('the cover and every slide are reviewed and get their own state', async () => {
    const ws = await workspace(); const name = await product(ws); stubWorld(); aiSays(plan());
    const planner = ai.generateText; const had = ai.capabilities.vision; ai.capabilities.vision = true;
    ai.generateText = async (args) => (args.operation === 'socialPostReview' ? JSON.stringify({ issues: [], score: 5 }) : planner(args));
    try {
      const c = await gen(ws, { topic: 'Why capacity is wrong', productName: name });
      const states = await require('../../src/services/assetGate.service').statesFor(ws.org, 'carousel', c.id);
      assert.equal(states.length, c.slides.length + 1);
      assert.deepEqual([...new Set(states.map((x) => `${x.state}:${x.version}`))], ['passed:1']);
    } finally { ai.capabilities.vision = had; }
  });
});
