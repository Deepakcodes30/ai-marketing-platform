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


describe('generic posts are regenerated', () => {
  const entry = (over = {}) => ({ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'static_post', topic: 'Why capacity is the wrong way to choose a bag', objective: 'authority', hook: 'Did you know your bag is badly balanced?', cta: 'Shop the pack', contentConcept: 'Weight distribution beats volume.', hashtags: ['#travel'], bestTime: '09:00', ...over });
  const run = async (ws, over) => {
    const batch = await h.models.ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: 1, platforms: ['instagram'], startDate: '2026-11-03', status: 'generating' });
    await contentBatch.generateBatchItem(ws.org, ws.owner.id, batch.id, entry(over), ['instagram'], null, []);
    const item = await h.models.ContentBatchItem.findOne({ where: { batchId: batch.id } });
    const captions = await h.models.Caption.findAll({ where: { contentBatchItemId: item.id } });
    const hook = item.hookId ? await h.models.Hook.findByPk(item.hookId) : null;
    const evals = await h.models.QualityEvaluation.findAll({ where: { organizationId: ws.org, subjectType: 'batch_item', subjectId: item.id } });
    return { item, captions, hook, evals };
  };
  const strong = (extra) => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])), ...extra });

  test('"Did you know" copy scoring 9 everywhere is still sent back: the hook is rewritten with the phrase named, captions regenerated, the clean draft kept', async () => {
    const ws = await workspace(); script({ judge: () => strong() });
    const r = await run(ws);
    assert.equal(log.judge.length, 2); assert.equal(log.hook.length, 1); assert.equal(log.captions.length, 2);
    assert.match(log.hook[0].prompt, /Anti-generic \(hook\): "Did you know"/);
    assert.match(log.captions[1].prompt, /EDITOR'S NOTES ON THE PREVIOUS DRAFT/); assert.match(log.captions[1].prompt, /Anti-generic \(hook\)/);
    assert.equal(r.hook.text, 'A sharper hook'); assert.equal(r.captions[0].text, 'Caption version 2');
    const ev = r.evals[0]; assert.equal(ev.rounds, 1); assert.equal(ev.verdict, 'strong');
    assert.equal(ev.metrics.generic.generic, false);
  });
  test('the judge prompt asks the model for its generic opinion, and the model saying "generic" alone triggers regeneration', async () => {
    const ws = await workspace(); script({ judge: (a, n) => strong(n === 1 ? { generic: { score: 9, reason: 'Could be any bag brand' } } : { generic: { score: 1, reason: 'specific' } }) });
    const r = await run(ws, { hook: 'The strap that stopped my numb shoulder' });
    assert.match(log.judge[0].system, /generic AI marketing copy/);
    assert.equal(log.judge.length, 2); assert.match(log.captions[1].prompt, /could be about any business/);
    assert.equal(log.hook.length, 0, 'the verdict names no phrase in the hook, so only the captions are redone');
    assert.equal(r.evals[0].rounds, 1);
  });
  test('a hook that repeats a recent one is regenerated, and the recent hooks were shown to the check', async () => {
    const ws = await workspace(); script({ judge: () => strong() });
    await h.models.Hook.create({ organizationId: ws.org, topic: 'old', hookType: 'pain', text: 'The strap that stopped my numb shoulder', source: 'ai_generated' });
    const r = await run(ws, { hook: 'The strap that stopped my numb shoulder!' });
    assert.equal(log.hook.length, 1); assert.match(log.hook[0].prompt, /Anti-generic \(hook\)/); assert.equal(r.hook.text, 'A sharper hook');
  });
  test('another business\'s hooks are never used as history', async () => {
    const ws = await workspace(); const other = await workspace(); script({ judge: () => strong() });
    await h.models.Hook.create({ organizationId: other.org, topic: 'old', hookType: 'pain', text: 'The strap that stopped my numb shoulder', source: 'ai_generated' });
    await run(ws, { hook: 'The strap that stopped my numb shoulder' });
    assert.equal(log.hook.length, 0); assert.equal(log.judge.length, 1);
  });
  test('an invented statistic in a caption is sent back; the same figure in the business facts is allowed', async () => {
    const ws = await workspace();
    script({ judge: () => strong(), captions: (a, n) => JSON.stringify({ captions: [{ platform: 'instagram', text: n === 1 ? 'Cuts back pain by 97.4% in a week.' : 'Two layers of foam on the straps.', hashtags: ['#travel'] }] }) });
    const r = await run(ws, { hook: 'The strap that stopped my numb shoulder' });
    assert.equal(log.captions.length, 2); assert.match(log.captions[1].prompt, /unsupported|"97.4%"/); assert.equal(r.captions[0].text, 'Two layers of foam on the straps.');
    const ws2 = await workspace({ description: `${DESC} Customers report 97.4% less back pain.` });
    script({ judge: () => strong(), captions: () => JSON.stringify({ captions: [{ platform: 'instagram', text: 'Cuts back pain by 97.4% in a week.', hashtags: [] }] }) });
    await run(ws2, { hook: 'The strap that stopped my numb shoulder' });
    assert.equal(log.captions.length, 1);
  });
  test('copy that stays generic through every round ships (best kept) and says so', async () => {
    const ws = await workspace(); script({ judge: () => strong(), hook: () => JSON.stringify({ hook: 'Here are 5 ways to pack lighter' }) });
    const r = await run(ws);
    assert.equal(log.judge.length, 3); assert.match(r.item.errorMessage || '', /generic AI marketing copy|Quality judge/);
    assert.equal(r.evals[0].metrics.generic.generic, true); assert.equal(r.evals[0].metrics.generic.message, 'This sounds like generic AI marketing copy.');
  });
  test('ANTI_GENERIC=false turns it off, QUALITY_JUDGE stays on', async () => {
    const ws = await workspace(); env.quality.antiGeneric = false; script({ judge: () => strong() });
    const r = await run(ws);
    assert.equal(log.judge.length, 1); assert.equal(log.hook.length, 0); assert.equal(r.evals[0].verdict, 'strong'); assert.equal(r.evals[0].metrics.generic || null, null);
  });
});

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

  test('a generic carousel hook is replanned with the phrase named, and the clean plan is built', async () => {
    const ws = await workspace(); world();
    script({ plan: (a, n) => JSON.stringify(planOf(n === 1 ? 'Here are 5 ways to pack lighter' : 'The strap that stopped my numb shoulder')), judge: () => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])) }), visual: () => visualJson(8) });
    const c = await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.plan.length, 2); assert.match(log.plan[1].prompt, /Anti-generic \(hook\): "Here are 5 ways"/);
    assert.equal(c.coverHeadline, 'The strap that stopped my numb shoulder'); assert.equal(c.plan.quality.content.passed, true);
    assert.ok(!(c.plan.warnings || []).some((w) => /generic/.test(w)));
  });
  test('a carousel that stays generic ships with the message as a warning', async () => {
    const ws = await workspace(); world();
    script({ plan: () => JSON.stringify(planOf('Did you know bags are heavy?')), judge: () => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])) }), visual: () => visualJson(8) });
    const c = await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.ok(c.plan.warnings.some((w) => /This sounds like generic AI marketing copy/.test(w)));
    assert.equal(c.plan.quality.content.generic.generic, true);
  });
  test('the previous carousel cover headline counts as history', async () => {
    const ws = await workspace(); world();
    await h.models.Carousel.create({ organizationId: ws.org, topic: 'old', coverHeadline: 'The strap that stopped my numb shoulder', cta: 'x', archetype: 'storytelling', plan: {}, engineVersion: 2, status: 'completed' });
    script({ plan: (a, n) => JSON.stringify(planOf(n === 1 ? 'The strap that stopped my numb shoulder' : 'Why your hips should carry the load')), judge: () => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])) }), visual: () => visualJson(8) });
    const c = await carouselGeneration.generateCarousel(ws.org, ws.owner.id, { topic: 'Why capacity is wrong', archetype: 'storytelling', useGeneratedBackdrop: false });
    assert.equal(log.plan.length, 2); assert.equal(c.coverHeadline, 'Why your hips should carry the load');
  });
});

describe('manual judging shows the message', () => {
  test('a pasted generic draft comes back with the message, the findings and a non-passing verdict', async () => {
    const ws = await workspace();     script({ judge: () => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])) }) });
    const res = await srv.call('POST', `/organizations/${ws.org}/quality/judge`, { token: ws.owner.token, body: { topic: 'Bags', hook: 'Did you know bags are heavy?', captions: [{ platform: 'instagram', text: 'Unlock your potential. Follow for more!' }] } });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const sheet = res.json.data.sheet; assert.equal(sheet.generic.message, 'This sounds like generic AI marketing copy.'); assert.equal(sheet.passed, false);
    assert.ok(sheet.generic.findings.some((f) => f.code === 'did_you_know'));
  });
});
