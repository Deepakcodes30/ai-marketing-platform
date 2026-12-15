const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');
const R = require('../../src/services/qualityJudge/rubrics');
const contentBatch = require('../../src/services/contentBatch.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { gen: ai.generateText, err: console.error, quality: { ...env.quality } };
afterEach(() => { ai.generateText = real.gen; console.error = real.err; Object.assign(env.quality, real.quality); });

const metricsJson = (base = 8.5) => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: base, reason: `r ${k}`, fix: `fix ${k}` }])) });
const log = { captions: [], judge: [], hooks: [] };
// text: what the writer returns for the captions; judge: the judge's answer (a function, or an Error to make it unavailable)
const script = ({ text = () => 'The Roam Backpack keeps your laptop dry.', judge = () => metricsJson(), hooks } = {}) => {
  Object.values(log).forEach((a) => { a.length = 0; });
  ai.generateText = async (a) => {
    const op = a.operation || '';
    if (op === 'contentQualityJudge') { log.judge.push(a); const r = judge(a, log.judge.length); if (r instanceof Error) throw r; return r; }
    if (/social media copywriter/.test(a.system || '')) { log.captions.push(a); return JSON.stringify({ captions: [{ platform: 'instagram', text: text(a, log.captions.length), hashtags: ['#travel'] }] }); }
    if (/generating attention-grabbing hooks/.test(a.system || '')) { log.hooks.push(a); return JSON.stringify({ hooks: hooks || [{ type: 'curiosity', text: 'Is your laptop really safe?' }, { type: 'benefit', text: 'Get 40% off the Roam Backpack today' }] }); }
    return 'not json';
  };
};

const setup = async () => {
  const ws = await h.makeWorkspace({ description: 'Travel gear for frequent flyers.', currency: 'INR' });
  const productA = await h.models.Product.create({ organizationId: ws.org, name: 'Roam Backpack', description: 'Waterproof laptop backpack.', price: 1999, features: ['Padded straps'], benefits: ['Keeps gear dry'], images: ['https://x.test/a.png'] });
  const productB = await h.models.Product.create({ organizationId: ws.org, name: 'City Tote', description: 'Everyday tote.', price: 899, features: ['Canvas'], benefits: ['Light'], images: [] });
  const primary = await h.models.Persona.create({ organizationId: ws.org, name: 'Frequent flyer', isPrimary: true, goals: ['Travel light'] });
  const student = await h.models.Persona.create({ organizationId: ws.org, name: 'Student', goals: ['Save money'] });
  const pillar = await h.models.ContentPillar.create({ organizationId: ws.org, name: 'Education', objective: 'teach' });
  return { ws, productA, productB, primary, student, pillar };
};
const gen = (ws, body) => srv.call('POST', `/organizations/${ws.org}/captions/generate`, { token: ws.owner.token, body: { topic: 'Spring travel launch', platforms: ['instagram'], ...body } });

describe('manual Create Content: structured request -> context pack -> one quality pipeline', () => {
  test('the chosen product, audience and pillar reach the writer as facts; nothing else from the catalogue does', async () => {
    const { ws, productA, productB, student, pillar } = await setup(); script();
    const r = await gen(ws, { productId: productA.id, personaId: student.id, pillarId: pillar.id, objective: 'conversion', tone: 'Playful', cta: 'Shop now', direction: 'mention the monsoon' });
    assert.equal(r.status, 200, r.text);
    const prompt = log.captions[0].prompt;
    assert.match(prompt, /Product to feature: Roam Backpack/); assert.match(prompt, /Padded straps/); assert.doesNotMatch(prompt, /City Tote/);
    assert.match(prompt, /Audience: Student/); assert.doesNotMatch(prompt, /Frequent flyer/);
    assert.match(prompt, /Content pillar: Education/); assert.match(prompt, /Goal: drive sales or sign-ups/); assert.match(prompt, /Tone: Playful/); assert.match(prompt, /mention the monsoon/);
    assert.match(log.captions[0].system, /Never invent them/);
    assert.deepEqual({ p: r.json.data.provenance.selection.productId, a: r.json.data.provenance.selection.personaId, pl: r.json.data.provenance.selection.pillarId }, { p: productA.id, a: student.id, pl: pillar.id });
  });
  test('with no choices, the main audience is used and no product is forced', async () => {
    const { ws, primary } = await setup(); script();
    const r = await gen(ws, { topic: 'Five packing tips' });
    const prompt = log.captions[0].prompt;
    assert.match(prompt, /No product is selected for this piece/); assert.doesNotMatch(prompt, /Roam Backpack|City Tote/);
    assert.equal(r.json.data.provenance.selection.personaId, primary.id); assert.equal(r.json.data.provenance.audienceSpecificity, 'primary');
  });
  test('an id from another workspace is refused with a readable message, not silently dropped', async () => {
    const a = await setup(); const b = await setup(); script();
    const r = await gen(a.ws, { productId: b.productA.id });
    assert.equal(r.status, 404); assert.match(r.json.error.message, /selected product no longer exists/);
  });
  test('a product with facts missing is reported to the person, and the writer is not asked to invent them', async () => {
    const { ws, productB } = await setup(); script();
    const r = await gen(ws, { productId: productB.id });
    const note = r.json.data.notes.find((n) => n.code === 'PRODUCT_FACTS_MISSING');
    assert.ok(note); assert.ok(note.missing.includes('photos')); assert.match(note.message, /City Tote has no photos/);
  });

  test('judged and acceptable: status passed, with the rubric version and judge model stored', async () => {
    const { ws } = await setup(); script({ judge: () => metricsJson(8.5) });
    const r = await gen(ws, {});
    const q = r.json.data.quality;
    assert.equal(q.status, 'passed'); assert.equal(q.judged, true); assert.equal(q.rubricVersion, R.RUBRIC_VERSION); assert.match(q.judgeModel, /:/);
    const ev = await h.models.QualityEvaluation.findByPk(q.evaluationId);
    assert.equal(ev.rubricVersion, R.RUBRIC_VERSION); assert.ok(ev.judgeModel); assert.equal(ev.subjectType, 'manual_post');
    assert.ok(r.json.data.captions[0].qualityToken);
  });
  test('the judge cannot run: the copy is marked unjudged, never "passed"', async () => {
    const { ws } = await setup(); script({ judge: () => new Error('down') }); console.error = () => {};
    const r = await gen(ws, {});
    assert.equal(r.json.data.quality.status, 'unjudged'); assert.equal(r.json.data.quality.judged, false);
    assert.match(r.json.data.quality.reasons.join(' '), /could not run/);
  });
  test('with the judge switched off the copy is unjudged, with the reason', async () => {
    const { ws } = await setup(); script(); env.quality.enabled = false;
    const r = await gen(ws, {});
    assert.equal(r.json.data.quality.status, 'unjudged'); assert.equal(r.json.data.quality.reason, 'disabled'); assert.equal(log.judge.length, 0);
  });
  test('a weak draft that stays weak is "needs_review" with the judge\'s reasons', async () => {
    const { ws } = await setup(); script({ judge: () => metricsJson(6.8) });
    const r = await gen(ws, {});
    assert.equal(r.json.data.quality.status, 'needs_review'); assert.ok(r.json.data.quality.reasons.length > 0);
  });
  test('copy that invents a discount is "failed" even when the judge loves it; the writer is told to remove it first', async () => {
    const { ws } = await setup(); script({ text: () => 'Get 40% off the Roam Backpack today only!', judge: () => metricsJson(9) });
    const r = await gen(ws, {});
    const q = r.json.data.quality;
    assert.equal(q.status, 'failed'); assert.ok(q.claims.blocked.some((c) => c.type === 'discount'));
    assert.ok(log.captions.length > 1, 'it was sent back for another attempt'); assert.match(log.captions[1].prompt, /Remove or rewrite/);
  });
  test('a discount the person wrote in their own brief is theirs to claim', async () => {
    const { ws } = await setup(); script({ text: () => 'Diwali sale: 20% off the Roam Backpack.', judge: () => metricsJson(9) });
    const r = await gen(ws, { direction: 'Diwali sale: 20% off' });
    assert.equal(r.json.data.quality.status, 'passed', JSON.stringify(r.json.data.quality));
  });
  test('an unsupported claim is repaired when the judge is down: the second attempt is clean', async () => {
    const { ws } = await setup(); console.error = () => {};
    script({ judge: () => new Error('down'), text: (a, n) => (n === 1 ? 'Free returns for 90 days!' : 'The Roam Backpack keeps your laptop dry.') });
    const r = await gen(ws, {});
    assert.equal(r.json.data.quality.status, 'unjudged'); assert.deepEqual(r.json.data.quality.claims.blocked, []);
  });

  test('hooks that promise something unsupported are flagged before the person picks one', async () => {
    const { ws, productA } = await setup(); script();
    const r = await srv.call('POST', `/organizations/${ws.org}/hooks/generate`, { token: ws.owner.token, body: { topic: 'Roam Backpack launch', productId: productA.id } });
    assert.equal(r.status, 200, r.text);
    const [clean, flagged] = r.json.data.hooks;
    assert.equal(clean.unsupportedClaims, undefined); assert.ok(flagged.unsupportedClaims.some((c) => c.type === 'discount'));
  });
});

describe('the verdict follows the text: saving, editing, approving', () => {
  const generate = async (ctx, over = {}) => { script(over); const r = await gen(ctx.ws, {}); return r.json.data; };
  const save = (ws, captions) => srv.call('POST', `/organizations/${ws.org}/captions/bulk-create`, { token: ws.owner.token, body: { captions: captions.map((c) => ({ platform: c.platform, text: c.text, hashtags: c.hashtags, qualityToken: c.qualityToken })) } });
  const account = async (ws) => ({ id: await h.row('social_accounts', { organization_id: ws.org, platform: 'facebook', status: 'connected', platform_account_id: `PG${h.unique()}`, connected_by_user_id: ws.owner.id }) });

  test('text saved exactly as generated keeps its status; edited text must be read again; text with no token has no status', async () => {
    const ctx = await setup(); const data = await generate(ctx, { judge: () => metricsJson(8.5) });
    const same = await save(ctx.ws, data.captions);
    assert.equal(same.json.data.captions[0].qualityStatus, 'passed'); assert.equal(same.json.data.captions[0].generationProvenance.pipeline, 'post_copy.v2');
    const edited = await save(ctx.ws, [{ ...data.captions[0], text: `${data.captions[0].text} Edited by me.` }]);
    assert.equal(edited.json.data.captions[0].qualityStatus, 'needs_review'); assert.equal(edited.json.data.captions[0].generationProvenance.editedAfterCheck, true);
    const withCta = await srv.call('POST', `/organizations/${ctx.ws.org}/captions/bulk-create`, { token: ctx.ws.owner.token, body: { captions: [{ platform: 'instagram', hashtags: data.captions[0].hashtags, qualityToken: data.captions[0].qualityToken, generatedText: data.captions[0].text, appendedCta: 'Shop now', text: `${data.captions[0].text}\n\nShop now` }] } });
    assert.equal(withCta.json.data.captions[0].qualityStatus, 'passed', 'adding only the call to action does not unsettle the verdict');
    const forged = await save(ctx.ws, [{ ...data.captions[0], qualityToken: `${data.captions[0].qualityToken}x` }]);
    assert.equal(forged.json.data.captions[0].qualityStatus ?? null, null);
    const mine = await save(ctx.ws, [{ platform: 'instagram', text: 'Written by me' }]);
    assert.equal(mine.json.data.captions[0].qualityStatus ?? null, null);
  });
  test('editing a checked caption to add a promise it cannot back fails it', async () => {
    const ctx = await setup(); const data = await generate(ctx, { judge: () => metricsJson(8.5) });
    const edited = await save(ctx.ws, [{ ...data.captions[0], text: 'The Roam Backpack is now 50% off, guaranteed.' }]);
    assert.equal(edited.json.data.captions[0].qualityStatus, 'failed');
  });
  test('a failed post cannot be approved until it is edited; the edit re-checks it', async () => {
    const ctx = await setup(); const acct = await account(ctx.ws);
    const caption = await h.models.Caption.create({ organizationId: ctx.ws.org, platform: 'facebook', text: 'Get 70% off today', hashtags: [], source: 'ai_generated', qualityStatus: 'failed', generationProvenance: { selection: { productId: ctx.productA.id }, ownWords: '' } });
    const made = await srv.call('POST', `/organizations/${ctx.ws.org}/social-posts/from-caption/${caption.id}`, { token: ctx.ws.owner.token, body: { socialAccountId: acct.id } });
    assert.equal(made.status, 201, made.text); const post = made.json.data.post;
    assert.equal(post.qualityStatus, 'failed'); assert.equal(post.generationProvenance.selection.productId, ctx.productA.id);
    const blocked = await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${post.id}/approve`, { token: ctx.ws.owner.token });
    assert.equal(blocked.status, 422); assert.equal(blocked.json.error.code, 'QUALITY_BLOCKED');
    const still = await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${post.id}`, { token: ctx.ws.owner.token, body: { caption: 'Get 60% off today' } });
    assert.equal(still.json.data.post.qualityStatus, 'failed');
    const fixed = await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${post.id}`, { token: ctx.ws.owner.token, body: { caption: 'The Roam Backpack keeps your laptop dry.' } });
    assert.equal(fixed.json.data.post.qualityStatus, 'needs_review');
    const ok = await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${post.id}/approve`, { token: ctx.ws.owner.token });
    assert.equal(ok.status, 200, ok.text);
  });
  test('a caption marked failed only because of what sat next to it (older batches) is posted as "needs a read" and can be approved', async () => {
    const ctx = await setup(); const acct = await account(ctx.ws);
    const caption = await h.models.Caption.create({ organizationId: ctx.ws.org, platform: 'facebook', text: 'The Roam Backpack keeps your laptop dry.', hashtags: [], source: 'ai_generated', qualityStatus: 'failed', generationProvenance: { quality: { verdict: 'revise', reasons: ['"50% off" is a discount that is not in the product facts.'] } } });
    const made = await srv.call('POST', `/organizations/${ctx.ws.org}/social-posts/from-caption/${caption.id}`, { token: ctx.ws.owner.token, body: { socialAccountId: acct.id } });
    assert.equal(made.status, 201, made.text); assert.equal(made.json.data.post.qualityStatus, 'needs_review');
    assert.equal((await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${made.json.data.post.id}/approve`, { token: ctx.ws.owner.token })).status, 200);
  });
  test('posts without a status (written by a person, or made before this existed) approve exactly as before', async () => {
    const ctx = await setup(); const acct = await account(ctx.ws);
    const mk = await srv.call('POST', `/organizations/${ctx.ws.org}/social-posts`, { token: ctx.ws.owner.token, body: { socialAccountId: acct.id, caption: 'Hello' } });
    assert.equal(mk.status, 201, mk.text); assert.equal(mk.json.data.post.qualityStatus, null);
    const ok = await srv.call('PATCH', `/organizations/${ctx.ws.org}/social-posts/${mk.json.data.post.id}/approve`, { token: ctx.ws.owner.token });
    assert.equal(ok.status, 200);
  });
});

describe('batch generation uses the very same pipeline', () => {
  const entry = (over = {}) => ({ date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'static_post', topic: 'Why capacity is the wrong way to choose a bag', objective: 'authority', hook: 'Your bag is badly balanced', cta: 'Shop the pack', contentConcept: 'Balance beats size', ...over });
  const run = async (ctx, over) => {
    script(over); console.error = () => {};
    const batch = await h.models.ContentBatch.create({ organizationId: ctx.ws.org, createdByUserId: ctx.ws.owner.id, requestedCount: 1, platforms: ['instagram'], startDate: '2026-11-03', status: 'generating' });
    await contentBatch.generateBatchItem(ctx.ws.org, ctx.ws.owner.id, batch.id, entry(), ['instagram'], null, []);
    const item = await h.models.ContentBatchItem.findOne({ where: { batchId: batch.id } });
    return { item, captions: await h.models.Caption.findAll({ where: { contentBatchItemId: item.id } }) };
  };
  test('batch copy is stamped with a quality status and where it came from', async () => {
    const ctx = await setup(); const r = await run(ctx, { judge: () => metricsJson(8.5) });
    assert.equal(r.captions[0].qualityStatus, 'passed'); assert.equal(r.captions[0].generationProvenance.source, 'batch'); assert.ok(r.captions[0].qualityEvaluationId);
    assert.match(log.captions[0].prompt, /This request/);
  });
  test('a batch caption that promises something unsupported is failed, noted on the item, and cannot be scheduled until edited', async () => {
    const ctx = await setup(); const r = await run(ctx, { text: () => 'Get 40% off this bag today only!', judge: () => metricsJson(9) });
    assert.equal(r.captions[0].qualityStatus, 'failed'); assert.match(r.item.errorMessage, /Quality check: blocked/);
    const acct = await h.row('social_accounts', { organization_id: ctx.ws.org, platform: 'instagram', status: 'connected', platform_account_id: `PG${h.unique()}`, connected_by_user_id: ctx.ws.owner.id });
    await assert.rejects(() => contentBatch.approveAndSchedule(ctx.ws.org, ctx.ws.owner.id, r.item.id, { scheduledAt: new Date(Date.now() + 86400000), accountsByPlatform: { instagram: acct } }), (e) => e.code === 'QUALITY_BLOCKED' && /instagram caption/.test(e.message));
  });
});
