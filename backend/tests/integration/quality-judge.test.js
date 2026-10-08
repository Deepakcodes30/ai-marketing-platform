const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const axios = require('axios');
const ai = require('../../src/services/ai');
const imageProvider = require('../../src/services/image');
const storage = require('../../src/services/storage');
const env = require('../../src/config/env');
const contentBatch = require('../../src/services/contentBatch.service');
const carouselGeneration = require('../../src/services/carouselGeneration.service');
const R = require('../../src/services/qualityJudge/rubrics');

let srv; let masterPng; let photoPng;
before(async () => {
  srv = await start();
  photoPng = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).png().toBuffer();
  const w = 1536; const hh = 1024; const raw = Buffer.alloc(w * hh * 3);
  for (let y = 0; y < hh; y += 1) for (let x = 0; x < w; x += 1) { const o = (y * w + x) * 3; raw[o] = Math.round((x / w) * 255); raw[o + 1] = 120; raw[o + 2] = Math.round((y / hh) * 255); }
  masterPng = await sharp(raw, { raw: { width: w, height: hh, channels: 3 } }).png().toBuffer();
});
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, img: imageProvider.generateImage, save: storage.saveFile, get: axios.get, err: console.error, quality: { ...env.quality } };
afterEach(() => { ai.generateText = real.gen; imageProvider.generateImage = real.img; storage.saveFile = real.save; axios.get = real.get; console.error = real.err; Object.assign(env.quality, real.quality); });

const DESC = 'Waterproof laptop backpack with padded straps and a hidden charger pocket for frequent business travelers.';
const workspace = async (over = {}) => {
  const ws = await h.makeWorkspace({ description: DESC, ...over });
  await h.row('brand_profiles', { organization_id: ws.org, brand_colors: JSON.stringify(['#0B6E4F', '#F7F3E8']), visual_style: 'warm minimal' });
  return ws;
};

// A scripted AI: routes by what is being asked, records every call.
const metricsJson = (scores = {}, base = 7) => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: scores[k] ?? base, reason: `reason ${k}`, fix: `fix ${k}` }])) });
const visualJson = (base = 8, scores = {}) => JSON.stringify({ metrics: { visual_quality: { score: scores.visual_quality ?? base, reason: 'r', fix: 'f vq' }, composition: { score: scores.composition ?? base, reason: 'r', fix: 'f c' }, brand_consistency: { score: base, reason: 'r', fix: 'f b' }, readability: { score: base, reason: 'r', fix: 'f r' }, mobile_suitability: { score: base, reason: 'r', fix: 'f m' }, product_accuracy: null } });
const log = { captions: [], judge: [], hook: [], visual: [], plan: [] };
const script = ({ judge = () => metricsJson(), captions, hook = () => JSON.stringify({ hook: 'A sharper hook' }), plan, visual = () => visualJson(), review } = {}) => {
  Object.values(log).forEach((a) => { a.length = 0; });
  ai.generateText = async (a) => {
    const op = a.operation || '';
    if (op === 'contentQualityJudge') { log.judge.push(a); const r = judge(a, log.judge.length); if (r instanceof Error) throw r; return r; }
    if (op === 'carouselVisualJudge') { log.visual.push(a); return visual(a, log.visual.length); }
    if (op === 'hookRewrite') { log.hook.push(a); return hook(a); }
    if (op === 'socialPostReview') return review ? review(a) : JSON.stringify({ issues: [], score: 5, metrics: { visual_quality: 9, composition: 9, brand_consistency: 9 } });
    if (/social media copywriter/.test(a.system || '')) { log.captions.push(a); const n = log.captions.length; return captions ? captions(a, n) : JSON.stringify({ captions: [{ platform: 'instagram', text: `Caption version ${n}`, hashtags: ['#travel'] }] }); }
    if (/carousel|ONE Instagram/.test(a.system || '')) { log.plan.push(a); return plan(a, log.plan.length); }
    return 'not json'; // anything else (video planning) falls back to its own defaults
  };
};

// ---------------------------------------------------------------- batch posts: hook + captions
describe('posts in a batch: generate -> judge -> improve -> generate again', () => {
  const entry = (over = {}) => ({ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'static_post', topic: 'Why capacity is the wrong way to choose a bag', objective: 'authority', hook: 'Your bag is badly balanced', cta: 'Shop the pack', contentConcept: 'Weight distribution beats volume.', hashtags: ['#travel'], bestTime: '09:00', ...over });
  const run = async (ws, over) => {
    const batch = await h.models.ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: 1, platforms: ['instagram'], startDate: '2026-11-03', status: 'generating' });
    await contentBatch.generateBatchItem(ws.org, ws.owner.id, batch.id, entry(over), ['instagram'], null, []);
    const item = await h.models.ContentBatchItem.findOne({ where: { batchId: batch.id } });
    const captions = await h.models.Caption.findAll({ where: { contentBatchItemId: item.id } });
    const hook = item.hookId ? await h.models.Hook.findByPk(item.hookId) : null;
    const evals = await h.models.QualityEvaluation.findAll({ where: { organizationId: ws.org, subjectType: 'batch_item', subjectId: item.id } });
    return { item, captions, hook, evals };
  };
  const weak = { hook_strength: 4, specificity: 5, value: 6 };

  test('a draft that passes is kept as it is; one evaluation is recorded', async () => {
    const ws = await workspace(); script({ judge: () => metricsJson({}, 8.5) });
    const r = await run(ws);
    assert.equal(log.captions.length, 1); assert.equal(log.judge.length, 1); assert.equal(log.hook.length, 0);
    assert.equal(r.hook.text, 'Your bag is badly balanced'); assert.equal(r.captions[0].text, 'Caption version 1');
    assert.equal(r.evals.length, 1); assert.deepEqual({ k: r.evals[0].kind, v: r.evals[0].verdict, rounds: r.evals[0].rounds }, { k: 'content', v: 'strong', rounds: 0 });
    assert.equal(r.item.status, 'ready');
  });
  test('a weak draft: the hook is rewritten, the captions are regenerated with the editor\'s notes, and the better one is kept', async () => {
    const ws = await workspace();
    script({ judge: (a, n) => (n === 1 ? metricsJson(weak, 7) : metricsJson({}, 8)) });
    const r = await run(ws);
    assert.equal(log.judge.length, 2); assert.equal(log.hook.length, 1); assert.equal(log.captions.length, 2);
    assert.match(log.hook[0].prompt, /Hook strength \(4\/10\): fix hook_strength/); assert.match(log.hook[0].prompt, /Your bag is badly balanced/);
    assert.match(log.captions[1].prompt, /EDITOR'S NOTES ON THE PREVIOUS DRAFT/); assert.match(log.captions[1].prompt, /Hook strength \(4\/10\)/); assert.match(log.captions[1].prompt, /A sharper hook/);
    assert.ok(!/EDITOR'S NOTES/.test(log.captions[0].prompt));
    assert.equal(r.hook.text, 'A sharper hook'); assert.equal(r.captions[0].text, 'Caption version 2'); assert.equal(r.captions[0].hookId, r.hook.id);
    assert.deepEqual({ v: r.evals[0].verdict, rounds: r.evals[0].rounds, hist: r.evals[0].history.map((x) => x.verdict) }, { v: 'acceptable', rounds: 1, hist: ['reject', 'acceptable'] });
    assert.ok(!/Quality judge/.test(r.item.errorMessage || ''));
  });
  test('the hook is left alone when the hook was not the problem', async () => {
    const ws = await workspace(); script({ judge: (a, n) => (n === 1 ? metricsJson({ cta: 4, value: 5, storytelling: 5 }, 8) : metricsJson({}, 8)) });
    const r = await run(ws);
    assert.equal(log.hook.length, 0); assert.equal(r.hook.text, 'Your bag is badly balanced'); assert.equal(log.captions.length, 2);
  });
  test('it gives up at the round limit, keeps the best draft, and tells the person', async () => {
    const ws = await workspace(); const scores = [5, 6.5, 6]; // second draft is the best, third is worse
    script({ judge: (a, n) => metricsJson({}, scores[n - 1]), hook: () => JSON.stringify({ hook: 'Hook two' }) });
    const r = await run(ws);
    assert.equal(log.judge.length, 3); assert.equal(log.captions.length, 3);
    assert.equal(r.captions[0].text, 'Caption version 2'); assert.equal(r.evals[0].rounds, 2); assert.equal(r.evals[0].overall, 6.5); assert.equal(r.evals[0].verdict, 'improve');
    assert.match(r.item.errorMessage, /Quality judge: improve \(6\.5\/10\) after 2 improvement round/);
    assert.equal(r.item.status, 'ready');
  });
  test('an improvement round that makes things worse is not used', async () => {
    const ws = await workspace(); script({ judge: (a, n) => metricsJson({}, n === 1 ? 7 : 5.5) });
    const r = await run(ws);
    assert.equal(r.captions[0].text, 'Caption version 1'); assert.equal(r.evals[0].overall, 7);
  });
  test('the round limit is configurable, and 0 means judge and record only', async () => {
    const ws = await workspace(); env.quality.maxImproveRounds = 0; script({ judge: () => metricsJson({}, 5) });
    const r = await run(ws);
    assert.equal(log.judge.length, 1); assert.equal(log.captions.length, 1); assert.equal(r.evals.length, 1); assert.equal(r.evals[0].verdict, 'reject');
    const ws2 = await workspace(); env.quality.maxImproveRounds = 1; script({ judge: () => metricsJson({}, 5) });
    await run(ws2); assert.equal(log.judge.length, 2);
  });
  test('a judge that cannot answer never blocks the post: no evaluation, no note', async () => {
    const ws = await workspace(); console.error = () => {}; script({ judge: () => 'rubbish' });
    const r = await run(ws);
    assert.equal(r.captions.length, 1); assert.equal(r.evals.length, 0); assert.equal(r.item.status, 'ready'); assert.ok(!/Quality judge/.test(r.item.errorMessage || ''));
    script({ judge: () => new Error('down') });
    const r2 = await run(ws); assert.equal(r2.captions.length, 1); assert.equal(r2.evals.length, 0);
  });
  test('turned off, nothing is judged', async () => {
    const ws = await workspace(); env.quality.enabled = false; script({ judge: () => metricsJson({}, 3) });
    const r = await run(ws);
    assert.equal(log.judge.length, 0); assert.equal(r.evals.length, 0); assert.equal(r.captions[0].text, 'Caption version 1');
  });
  test('words the brand avoids cap the score even if the model loved the copy', async () => {
    const ws = await workspace();
    await h.row('brand_voice_profiles', { organization_id: ws.org, words_to_avoid: JSON.stringify(['cheapest']) });
    script({ judge: () => metricsJson({}, 9), captions: () => JSON.stringify({ captions: [{ platform: 'instagram', text: 'The cheapest pack around', hashtags: [] }] }) });
    const r = await run(ws);
    assert.equal(r.evals[0].metrics.metrics.brand_alignment.score, 5); assert.equal(r.evals[0].metrics.metrics.brand_alignment.basis, 'checked');
    assert.ok(r.evals[0].overall < 9, 'the cap pulls the overall down');
  });
});

// ---------------------------------------------------------------- carousels
describe('carousels: plan judged and improved, frames judged', () => {
  const slide = (role, over = {}) => ({ role, headline: `${role} headline`, body: 'A short supporting line.', visual: 'what the frame shows', layout: 'statement', transition: 'shape_continues', ...over });
  const planOf = (headline = 'Your bag is badly balanced') => ({
    archetype: 'storytelling', concept: 'Balance beats capacity', format: 'educational_story', visualTheme: 'premium editorial',
    designSystem: { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'rings' },
    slides: [slide('hook', { layout: 'photo_full', headline }), slide('problem'), slide('insight'), slide('proof', { layout: 'quote' }), slide('tip'), slide('cta', { layout: 'cta_card', transition: 'none', headline: 'Follow for more' })],
  });
  const world = () => {
    const saved = new Map(); const imgCalls = [];
    storage.saveFile = async (b, { filename }) => { const url = `https://img.example.test/${filename}`; saved.set(url, b); return { url }; };
    axios.get = async () => ({ data: photoPng });
    imageProvider.generateImage = async (o) => { imgCalls.push(o); return masterPng; };
    return { saved, imgCalls };
  };
  const gen = (ws, data) => carouselGeneration.generateCarousel(ws.org, ws.owner.id, data);
  const evalsOf = (ws, c) => h.models.QualityEvaluation.findAll({ where: { organizationId: ws.org, subjectType: 'carousel', subjectId: c.id }, order: [['id', 'ASC']] });

  test('a weak first plan is replanned with the editor\'s notes; the stronger plan is the one built', async () => {
    const ws = await workspace(); world();
    script({ plan: (a, n) => JSON.stringify(planOf(n === 1 ? 'First headline' : 'Second headline')), judge: (a, n) => (n === 1 ? metricsJson({ hook_strength: 4 }, 7) : metricsJson({}, 8.6)), visual: () => visualJson(8) });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.plan.length, 2); assert.match(log.plan[1].prompt, /EDITOR'S NOTES ON YOUR PREVIOUS PLAN/); assert.match(log.plan[1].prompt, /Hook strength \(4\/10\)/);
    assert.ok(!/EDITOR'S NOTES/.test(log.plan[0].prompt));
    assert.equal(c.coverHeadline, 'Second headline');
    assert.equal(c.plan.quality.content.verdict, 'strong'); assert.equal(c.plan.quality.content.rounds, 1);
    const ev = await evalsOf(ws, c); assert.deepEqual(ev.map((e) => e.kind), ['content', 'creative']);
    assert.match(log.judge[0].prompt, /Frame 1 \(hook\): hook headline|First headline/);
  });
  test('a plan that never passes ships with a warning, the best one kept', async () => {
    const ws = await workspace(); world();
    script({ plan: (a, n) => JSON.stringify(planOf(`Headline ${n}`)), judge: (a, n) => metricsJson({}, [5, 6, 5.5][n - 1]), visual: () => visualJson(8) });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.plan.length, 3); assert.equal(c.coverHeadline, 'Headline 2'); assert.equal(c.status, 'completed');
    assert.ok(c.plan.warnings.some((w) => /Quality judge: the copy scored 6\/10 \(reject\) after 2 improvement round/.test(w)));
  });
  test('the frames are judged from one contact sheet; low scores re-roll the backdrop once and the better render is kept', async () => {
    const ws = await workspace(); const { imgCalls } = world();
    script({ plan: () => JSON.stringify(planOf()), judge: () => metricsJson({}, 8.5), visual: (a, n) => (n === 1 ? visualJson(5.5) : visualJson(8.5)) });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling' });
    assert.equal(log.visual.length, 2); assert.equal(imgCalls.length, 2);
    assert.equal(log.visual[0].images.length, 1); assert.equal(log.visual[0].images[0].mimeType, 'image/jpeg');
    assert.equal(c.plan.quality.visual.rounds, 1); assert.equal(c.plan.quality.visual.verdict, 'strong'); assert.equal(c.plan.continuity.mode, 'master');
    const metrics = (await evalsOf(ws, c)).find((e) => e.kind === 'creative').metrics.metrics;
    assert.equal(metrics.carousel_continuity.basis, 'measured'); assert.ok(metrics.carousel_continuity.score >= 9);
  });
  test('the re-roll happens once at most, and a worse re-roll is discarded', async () => {
    const ws = await workspace(); const { imgCalls } = world();
    script({ plan: () => JSON.stringify(planOf()), judge: () => metricsJson({}, 8.5), visual: (a, n) => visualJson(n === 1 ? 6 : 5) });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling' });
    assert.equal(log.visual.length, 2); assert.equal(imgCalls.length, 2); assert.equal(c.plan.quality.visual.overall, c.plan.quality.visual.history[0].overall); assert.ok(c.plan.quality.visual.history[0].overall > c.plan.quality.visual.history[1].overall);
    assert.ok(c.plan.warnings.some((w) => /Quality judge: the frames scored/.test(w)));
  });
  test('without a generated backdrop there is nothing to re-roll: the frames are judged and recorded', async () => {
    const ws = await workspace(); const { imgCalls } = world();
    script({ plan: () => JSON.stringify(planOf()), judge: () => metricsJson({}, 8.5), visual: () => visualJson(5) });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.visual.length, 1); assert.equal(imgCalls.length, 0); assert.equal(c.plan.quality.visual.verdict, 'reject');
  });
  test('judge failures and the off switch never stop a carousel', async () => {
    const ws = await workspace(); world(); console.error = () => {};
    script({ plan: () => JSON.stringify(planOf()), judge: () => 'rubbish', visual: () => 'rubbish' });
    const c = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(c.status, 'completed'); assert.equal(c.plan.quality, undefined); assert.equal((await evalsOf(ws, c)).length, 0);
    env.quality.enabled = false; script({ plan: () => JSON.stringify(planOf()) });
    const off = await gen(ws, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.judge.length + log.visual.length, 0); assert.equal(off.status, 'completed');
  });
});

// ---------------------------------------------------------------- post pictures
describe('post pictures are judged too', () => {
  const creativeGeneration = require('../../src/services/creativeGeneration.service');
  let scene;
  before(async () => { scene = await sharp({ create: { width: 1080, height: 1080, channels: 3, background: '#20242c' } }).composite([{ input: await sharp({ create: { width: 300, height: 300, channels: 3, background: '#d9c9a0' } }).png().toBuffer(), left: 640, top: 380 }]).png().toBuffer(); });
  const briefDraft = () => ({ concept: 'c', storyArc: 's', hook: 'h', subline: '', visualDirection: { scene: 'an airport', textZone: { position: 'left', sizePercent: 35 }, style: 'a', composition: 'b', lighting: 'c', background: 'd', camera: 'e', visualMotif: 'f', texture: 'g', graphicElements: [] }, typography: { headlineStyle: 'bold sans', bodyStyle: 'light', alignment: 'left' } });
  const post = (ws, prompt, opts = {}) => creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt, includeLogo: false }, [{ buffer: Buffer.from('img'), mimeType: 'image/png', mimetype: 'image/png' }], { composeBrief: true, concept: { topic: prompt }, overlay: { headline: 'Built for the 6am flight' }, candidates: 1, ...opts });
  const setup = (impl) => { const prompts = []; storage.saveFile = async (b, { filename }) => ({ url: `https://img.example.test/${filename}` }); axios.get = async () => ({ data: scene }); imageProvider.generateImage = async (o) => { prompts.push(o.prompt); return impl ? impl(prompts.length) : scene; }; return prompts; };
  const briefAi = (review) => script({ review, plan: () => '', judge: () => metricsJson() });
  const withBrief = () => { const orig = ai.generateText; ai.generateText = async (a) => (/art director writing a creative brief/.test(a.system || '') ? JSON.stringify(briefDraft()) : orig(a)); };

  test('the verdict, the scores and their basis are stored on the creative and in the evaluations table', async () => {
    const ws = await workspace(); setup(); briefAi(); withBrief();
    const [c] = await post(ws, 'Post one');
    const j = c.quality.judge;
    assert.equal(j.verdict, 'strong'); assert.equal(j.passed, true); assert.equal(c.quality.passed, true); assert.match(c.quality.hash, /^[0-9a-f]{16}$/);
    assert.equal(j.metrics.readability.basis, 'measured'); assert.equal(j.metrics.visual_quality.basis, 'model'); assert.equal(j.metrics.visual_differentiation.basis, 'no_history');
    const rows = await h.models.QualityEvaluation.findAll({ where: { organizationId: ws.org, subjectType: 'creative', subjectId: c.id } });
    assert.equal(rows.length, 1); assert.equal(rows[0].kind, 'creative'); assert.equal(rows[0].overall, j.overall);
  });
  test('a weak picture is improved: the next attempt is told, by fixed sentences, what scored low; the better attempt is kept', async () => {
    const ws = await workspace(); const prompts = setup(); withBrief();
    briefAi((a) => (a.prompt && prompts.length <= 1 ? JSON.stringify({ issues: [], score: 3, metrics: { visual_quality: 5, composition: 5, brand_consistency: 5 } }) : JSON.stringify({ issues: [], score: 5, metrics: { visual_quality: 9, composition: 9, brand_consistency: 9 } })));
    withBrief();
    const [c] = await post(ws, 'Post two');
    assert.equal(prompts.length, 2); assert.match(prompts[1], /sharp focus, clean detail/); assert.match(prompts[1], /one clear focal point/); assert.match(prompts[1], /on-brand/);
    assert.deepEqual(c.quality.judge.history.map((x) => x.verdict), ['improve', 'strong']); assert.equal(c.quality.attempts, 2);
  });
  test('it stops after the allowed rounds with the best attempt and a "not passed" verdict', async () => {
    const ws = await workspace(); const prompts = setup(); withBrief();
    briefAi(() => JSON.stringify({ issues: [], score: 3, metrics: { visual_quality: 2, composition: 2, brand_consistency: 2 } })); withBrief();
    const [c] = await post(ws, 'Post three');
    assert.equal(prompts.length, 3); assert.equal(c.quality.passed, false); assert.ok(c.quality.issues.some((i) => /^judge_(reject|improve)$/.test(i))); assert.equal(c.quality.judge.passed, false);
    env.quality.maxImproveRounds = 0; const p2 = setup(); withBrief();
    await post(ws, 'Post four'); assert.equal(p2.length, 1);
  });
  test('a picture that looks like the business\'s recent ones scores low on differentiation, and is asked to look different', async () => {
    const ws = await workspace(); const prompts = setup(); briefAi(); withBrief();
    await post(ws, 'Earlier post');
    prompts.length = 0; briefAi(); withBrief();
    const [again] = await post(ws, 'A different post');
    assert.ok(again.quality.judge.metrics.visual_differentiation.score <= 1); assert.equal(again.quality.judge.metrics.visual_differentiation.basis, 'measured');
    assert.ok(prompts.length >= 2); assert.match(prompts[1], /fresh angle, setting and lighting/);
  });
  test('candidates of the same post are not compared with each other', async () => {
    const ws = await workspace(); setup(); briefAi(); withBrief();
    const made = await post(ws, 'One post three candidates', { candidates: 3 });
    assert.equal(made.length, 3); assert.ok(made.every((c) => c.quality.judge.metrics.visual_differentiation.basis === 'no_history' && c.quality.passed));
  });
  test('with the judge off the earlier behaviour holds: no verdict, no hash', async () => {
    const ws = await workspace(); env.quality.enabled = false; setup(); briefAi(); withBrief();
    const [c] = await post(ws, 'Post five');
    assert.equal(c.quality.judge, undefined); assert.equal(c.quality.hash, undefined); assert.equal(c.quality.passed, true);
  });
});

// ---------------------------------------------------------------- endpoints
describe('quality endpoints', () => {
  const draft = { topic: 'Packing light', hook: 'You pack too much', cta: 'Shop now', captions: [{ platform: 'instagram', text: 'Pack less. Travel better.', hashtags: ['#travel'] }] };
  const post = (ws, body, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/quality/judge`, { token, body });
  test('judge a draft someone wrote: scores, fixes and verdict, and it is stored', async () => {
    const ws = await workspace(); script({ judge: () => metricsJson({ cta: 5 }, 7.5) });
    const r = await post(ws, draft);
    assert.equal(r.status, 201); const s = r.json.data.sheet;
    assert.equal(s.metrics.cta.score, 5); assert.equal(s.metrics.cta.fix, 'fix cta'); assert.ok(['improve', 'acceptable'].includes(s.verdict)); assert.equal(s.overall, r.json.data.evaluation.overall);
    const list = await srv.call('GET', `/organizations/${ws.org}/quality/evaluations?subjectType=manual`, { token: ws.owner.token });
    assert.equal(list.json.data.evaluations.length, 1);
  });
  test('validation, roles, tenancy and the plan gate', async () => {
    const ws = await workspace(); const other = await workspace(); const viewer = await ws.withRole('viewer'); script();
    assert.equal((await post(ws, { ...draft, captions: [] })).status, 422);
    assert.equal((await post(ws, { ...draft, captions: [{ platform: 'myspace', text: 'x' }] })).status, 422);
    assert.equal((await post(ws, { topic: 'x', captions: draft.captions })).status, 422);
    assert.equal((await post(ws, draft, viewer.token)).status, 403);
    assert.equal((await post(ws, draft, other.owner.token)).status, 404);
    const gated = await h.makeWorkspace({ plan_id: null });
    assert.equal((await post(gated, draft)).status, 403);
  });
  test('a judge that cannot answer is a 502, not a made-up score', async () => {
    const ws = await workspace(); console.error = () => {}; script({ judge: () => 'rubbish' });
    assert.equal((await post(ws, draft)).status, 502);
    assert.equal(await h.models.QualityEvaluation.count({ where: { organizationId: ws.org } }), 0);
  });
  test('listing is filtered, scoped to the workspace, open to viewers, and capped', async () => {
    const ws = await workspace(); const other = await workspace(); const viewer = await ws.withRole('viewer');
    const row = (org, over) => h.models.QualityEvaluation.create({ organizationId: org, subjectType: 'carousel', subjectId: 1, kind: 'content', overall: 7, verdict: 'acceptable', rounds: 0, metrics: {}, history: [], ...over });
    await row(ws.org, {}); await row(ws.org, { verdict: 'reject', overall: 5 }); await row(ws.org, { kind: 'creative', subjectType: 'creative', subjectId: 9 }); await row(other.org, {});
    const get = (q, token = viewer.token) => srv.call('GET', `/organizations/${ws.org}/quality/evaluations${q}`, { token });
    assert.equal((await get('')).json.data.evaluations.length, 3);
    assert.equal((await get('?verdict=reject')).json.data.evaluations.length, 1);
    assert.equal((await get('?kind=creative')).json.data.evaluations.length, 1);
    assert.equal((await get('?subjectType=carousel&subjectId=1')).json.data.evaluations.length, 2);
    assert.equal((await get('?limit=1')).json.data.evaluations.length, 1);
    assert.equal((await get('?verdict=amazing')).status, 422);
    assert.equal((await get('', other.owner.token)).status, 404);
  });
  test('the rubric and thresholds are published', async () => {
    const ws = await workspace();
    const r = await srv.call('GET', `/organizations/${ws.org}/quality/rubric`, { token: ws.owner.token });
    assert.deepEqual(r.json.data.thresholds, { reject: 6.5, improve: 7.5, acceptable: 8.5 });
    assert.equal(r.json.data.content.length, 8); assert.equal(r.json.data.creative.length, 8);
  });
});
