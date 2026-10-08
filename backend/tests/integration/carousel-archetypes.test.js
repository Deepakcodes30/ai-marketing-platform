const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const axios = require('axios');
const ai = require('../../src/services/ai');
const storage = require('../../src/services/storage');
const imageProvider = require('../../src/services/image');
const env = require('../../src/config/env');
const carouselGeneration = require('../../src/services/carouselGeneration.service');

let srv; let photoPng; let masterPng;
before(async () => {
  srv = await start();
  photoPng = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).png().toBuffer();
  // a smooth horizontal gradient master, 3:2, so continuity across a seam is measurable
  const w = 1536; const hh = 1024; const raw = Buffer.alloc(w * hh * 3);
  for (let y = 0; y < hh; y += 1) for (let x = 0; x < w; x += 1) { const o = (y * w + x) * 3; raw[o] = Math.round((x / w) * 255); raw[o + 1] = 120; raw[o + 2] = Math.round((y / hh) * 255); }
  masterPng = await sharp(raw, { raw: { width: w, height: hh, channels: 3 } }).png().toBuffer();
});
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText; const realSave = storage.saveFile; const realGet = axios.get; const realImg = imageProvider.generateImage; const realTimeout = env.image.masterTimeoutMs; const realError = console.error;
afterEach(() => { ai.generateText = realGenerate; storage.saveFile = realSave; axios.get = realGet; imageProvider.generateImage = realImg; env.image.masterTimeoutMs = realTimeout; console.error = realError; });

const slide = (role, over = {}) => ({ role, headline: `${role} headline`, body: 'A short supporting line.', visual: 'what the frame shows', layout: 'statement', transition: 'shape_continues', ...over });
const plan = (over = {}) => ({
  concept: 'Balance beats capacity', format: 'educational_story', visualTheme: 'premium editorial',
  designSystem: { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'rings' },
  slides: [slide('hook', { layout: 'photo_full', transition: 'swipe_cue' }), slide('problem'), slide('insight', { layout: 'photo_split' }), slide('proof', { layout: 'quote' }), slide('tip', { layout: 'statement' }), slide('cta', { layout: 'cta_card', transition: 'none' })],
  ...over,
});
const LAYOUTS = {
  editorial: ['photo_full', 'statement', 'photo_split', 'quote', 'statement', 'cta_card'],
  storytelling: ['photo_full', 'statement', 'statement', 'quote', 'statement', 'cta_card'],
  contrarian: ['poster', 'statement', 'poster', 'statement', 'poster', 'cta_card'],
  comparison: ['statement', 'split_compare', 'statement', 'statement', 'statement', 'cta_card'],
  founder_pov: ['photo_full', 'quote', 'statement', 'statement', 'statement', 'cta_card'],
};
const planFor = (arch, over = {}) => {
  const base = plan();
  const slides = base.slides.map((s, i) => {
    const layout = LAYOUTS[arch][i]; const o = { ...s, layout, transition: layout === 'cta_card' ? 'none' : 'shape_continues' };
    if (layout === 'split_compare') o.compare = { leftLabel: 'Capacity', leftText: 'Bigger bag, more weight', rightLabel: 'Balance', rightText: 'Less strain per kilo' };
    return o;
  });
  return { ...base, archetype: arch, slides, ...over };
};
const calls = [];
const aiSays = (...answers) => { calls.length = 0; ai.generateText = async (a) => { if (a.operation === 'contentQualityJudge' || a.operation === 'carouselVisualJudge') return '{}'; calls.push(a); const x = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof x === 'string' ? x : JSON.stringify(x); }; };
const saved = new Map();
const stubWorld = () => { saved.clear(); storage.saveFile = async (b, { filename }) => { const url = `https://img.example.test/${filename}`; saved.set(url, b); return { url }; }; axios.get = async () => ({ data: photoPng }); };
const imgCalls = [];
const imageSays = (impl) => { imgCalls.length = 0; imageProvider.generateImage = async (o) => { imgCalls.push(o); return impl(o); }; };
const workspace = async () => { const ws = await h.makeWorkspace({ description: 'Waterproof laptop backpack for business travelers.' }); await h.row('brand_profiles', { organization_id: ws.org, brand_colors: JSON.stringify(['#0B6E4F', '#F7F3E8']) }); return ws; };
const gen = (ws, data) => carouselGeneration.generateCarousel(ws.org, ws.owner.id, data);
const opp = (ws, archetype) => h.models.ContentOpportunity.create({ organizationId: ws.org, contentType: 'problem_solution', audience: 'travelers', painPoint: 'shoulders ache after a day with a laptop', insight: 'weight distribution beats capacity', angle: `angle ${h.unique()}`, desiredEmotion: 'surprise', businessObjective: 'build authority', format: 'carousel', archetype, fingerprint: h.unique() + h.unique() });
const edge = async (buf, x, y0 = 200, y1 = 800) => { const { data, info } = await sharp(buf).extract({ left: x, top: y0, width: 1, height: y1 - y0 }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return [...data].reduce((a, v, i) => (i % info.channels === 0 ? a + v : a), 0) / (y1 - y0); };

describe('who chooses the archetype', () => {
  test('the opportunity decides, an explicit choice beats it, and the choice is stored', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng);
    const o = await opp(ws, 'editorial');
    aiSays(planFor('editorial', { archetype: 'contrarian' }));
    const c = await gen(ws, { topic: 'Why capacity is wrong', opportunityId: o.id });
    assert.equal(c.plan.archetype, 'editorial'); assert.equal(c.archetype, 'editorial');
    assert.match(calls[0].system, /ARCHETYPE \(already chosen/); assert.match(calls[0].system, /editorial/);
    aiSays(planFor('comparison'));
    const c2 = await gen(ws, { topic: 'Why capacity is wrong', opportunityId: o.id, archetype: 'comparison' });
    assert.equal(c2.plan.archetype, 'comparison');
  });
  test('with nobody choosing, the planner picks one from the list', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng);
    aiSays(planFor('founder_pov'));
    const c = await gen(ws, { topic: 'Why I stopped selling big bags' });
    assert.equal(c.plan.archetype, 'founder_pov');
    assert.match(calls[0].system, /founder_pov/); assert.match(calls[0].system, /contrarian/);
  });
  test('over HTTP an unknown archetype is refused', async () => {
    const ws = await workspace(); stubWorld(); aiSays(planFor('contrarian'));
    const r = await srv.call('POST', `/organizations/${ws.org}/carousels/generate`, { token: ws.owner.token, body: { topic: 'Why capacity is wrong', archetype: 'baroque' } });
    assert.equal(r.status, 422);
    const ok = await srv.call('POST', `/organizations/${ws.org}/carousels/generate`, { token: ws.owner.token, body: { topic: 'Why capacity is wrong', archetype: 'contrarian', useGeneratedBackdrop: false } });
    assert.equal(ok.status, 201); assert.equal(ok.json.data.carousel.archetype, 'contrarian');
  });
  test('different archetypes really produce different looking carousels', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng);
    aiSays(planFor('editorial')); const ed = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'editorial', useGeneratedBackdrop: false });
    const edLayouts = ed.plan.slides.map((s) => s.layout).join();
    aiSays(planFor('contrarian')); const con = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'contrarian', useGeneratedBackdrop: false });
    const conLayouts = con.plan.slides.map((s) => s.layout).join();
    assert.notEqual(edLayouts, conLayouts);
    assert.ok(con.plan.slides.every((s) => ['poster', 'statement', 'cta_card'].includes(s.layout)));
    assert.equal(con.plan.designSystem.typography, 'condensed_impact');
    assert.equal(ed.plan.designSystem.typography, 'editorial_serif');
  });
});

describe('the continuous background (master composition)', () => {
  test('a backdrop archetype asks the provider once for an exact 3:2 picture with no text and no product, and slices it', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng); aiSays(planFor('storytelling'));
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling' });
    assert.equal(imgCalls.length, 1);
    assert.equal(imgCalls[0].aspectRatio, '3:2'); assert.equal(imgCalls[0].exactAspect, true); assert.deepEqual(imgCalls[0].referenceImages, []); assert.equal(imgCalls[0].operation, 'carouselMaster');
    assert.match(imgCalls[0].prompt, /Do NOT include any text/);
    const k = c.plan.continuity;
    assert.equal(k.mode, 'master'); assert.deepEqual(k.grid, { cols: 3, rows: 2 }); assert.equal(k.exactAspect, true);
    assert.equal(k.totalSeams, 5); assert.equal(k.continuousSeams, 4); assert.equal(k.seams.length, 5);
    assert.equal(c.status, 'completed');
    assert.equal(c.slides.length, 5);
  });
  test('neighbouring frames in a row meet at the edge; the row wrap is the only break', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng);
    // statement frames sit on the master, so the edge is the picture itself
    aiSays(planFor('storytelling', { slides: planFor('storytelling').slides.map((s, i) => (['photo_full', 'quote'].includes(s.layout) ? { ...s, layout: 'statement' } : s)) }));
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling' });
    const urls = [c.coverImageUrl, ...c.slides.map((s) => s.imageUrl)];
    const bufs = urls.map((u) => saved.get(u));
    const gap = async (a, b) => Math.abs((await edge(bufs[a], 1079)) - (await edge(bufs[b], 0)));
    const within = Math.max(await gap(0, 1), await gap(1, 2), await gap(3, 4), await gap(4, 5));
    const wrap = await gap(2, 3);
    assert.ok(within < 4, `within-row gap ${within}`);
    assert.ok(wrap > within + 15, `row wrap ${wrap} should break`);
  });
  test('every way the picture can fail still gives a finished carousel with the shared graphics and a warning', async () => {
    const cases = {
      'provider error': async () => { throw new Error('quota'); },
      'not an image': async () => Buffer.from('definitely not an image'),
      'too small': async () => sharp({ create: { width: 64, height: 64, channels: 3, background: '#fff' } }).png().toBuffer(),
    };
    for (const [name, impl] of Object.entries(cases)) {
      const ws = await workspace(); stubWorld(); imageSays(impl); aiSays(planFor('editorial')); console.error = () => {};
      const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'editorial' });
      assert.equal(c.status, 'completed', name); assert.equal(c.plan.continuity.mode, 'graphics', name); assert.equal(c.plan.continuity.reason, 'backdrop_unavailable', name);
      assert.match(c.plan.warnings.join(), /background picture was not available/, name);
      assert.equal(c.slides.length, 5, name);
    }
  });
  test('a picture that takes too long is given up on', async () => {
    const ws = await workspace(); stubWorld(); aiSays(planFor('editorial')); console.error = () => {};
    env.image.masterTimeoutMs = 50; imageSays(() => new Promise((r) => setTimeout(() => r(masterPng), 400)));
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'editorial' });
    assert.equal(c.status, 'completed'); assert.equal(c.plan.continuity.mode, 'graphics');
  });
  test('archetypes that do not use a backdrop do not call the image provider, unless asked; backdrop ones can opt out', async () => {
    const ws = await workspace(); stubWorld(); imageSays(async () => masterPng);
    aiSays(planFor('contrarian')); let c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'contrarian' });
    assert.equal(imgCalls.length, 0); assert.equal(c.plan.continuity.mode, 'graphics');
    aiSays(planFor('contrarian')); c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'contrarian', useGeneratedBackdrop: true });
    assert.equal(imgCalls.length, 1); assert.equal(c.plan.continuity.mode, 'master');
    imgCalls.length = 0; aiSays(planFor('editorial')); c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'editorial', useGeneratedBackdrop: false });
    assert.equal(imgCalls.length, 0); assert.equal(c.plan.continuity.mode, 'graphics');
  });
});

describe('opportunities choose the archetype', () => {
  const opportunities = require('../../src/services/contentOpportunity.service');
  const DESC = 'Waterproof laptop backpack with padded straps and a hidden charger pocket for frequent business travelers.';
  const item = (over = {}) => ({ evidence: ['waterproof laptop backpack with padded straps'], contentType: 'educational', audience: 'frequent business travelers', painPoint: 'backpacks get uncomfortable with a laptop', insight: 'weight distribution beats capacity', angle: `angle ${h.unique()}`, desiredEmotion: 'surprise', businessObjective: 'build authority', format: 'carousel', archetype: 'list', ...over });
  const run = async (ws, items) => { ai.generateText = async () => JSON.stringify({ opportunities: items }); return opportunities.generateOpportunities(ws.org, ws.owner.id, { count: items.length }); };
  test('the archetype is stored; an invalid one is replaced by the best fit, and data needs real numbers', async () => {
    const ws = await h.makeWorkspace({ description: DESC });
    const r = await run(ws, [item({ archetype: 'list' }), item({ archetype: 'sparkly', contentType: 'myth_busting' }), item({ archetype: 'data', contentType: 'educational' })]);
    const byArch = r.opportunities.map((o) => o.archetype);
    assert.equal(byArch[0], 'list'); assert.equal(byArch[1], 'contrarian'); assert.notEqual(byArch[2], 'data');
    assert.ok(r.adjusted.archetype_missing_or_invalid >= 1); assert.ok(r.adjusted.data_without_numbers >= 1);
    const row = await h.models.ContentOpportunity.findByPk(r.opportunities[0].id);
    assert.equal(row.archetype, 'list');
  });
  test('one archetype cannot take over a batch', async () => {
    const ws = await h.makeWorkspace({ description: DESC });
    const r = await run(ws, [item(), item(), item(), item()]);
    const n = r.opportunities.filter((o) => o.archetype === 'list').length;
    assert.ok(n <= 2, `list used ${n} times`);
    assert.ok(r.adjusted.archetype_rebalanced >= 2);
  });
});
