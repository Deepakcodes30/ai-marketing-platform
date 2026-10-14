const h = require('../helpers/db');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const models = require('../../src/models');
const { guardProviderCall, AiProviderError } = require('../../src/utils/aiLog.util');
const { runAs, runWithRequestId } = require('../../src/utils/requestContext.util');
const meter = require('../../src/services/metering/aiMeter.service');
const rateCard = require('../../src/services/metering/rateCard');
const { buildReport } = require('../../src/services/metering/aiCostReport');

const { AiUsageEvent } = models;
const saved = [];
const stub = (obj, key, fn) => { saved.push([obj, key, obj[key]]); obj[key] = fn; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ratecard-'));
const writeRates = (models_) => { const f = path.join(tmp, `r${Math.random().toString(36).slice(2)}.json`); fs.writeFileSync(f, JSON.stringify({ currency: 'USD', models: models_ })); env.metering.rateCardPath = f; rateCard.reset(); };

before(() => { env.metering.enabled = true; });
after(async () => { env.metering.enabled = false; env.metering.rateCardPath = null; rateCard.reset(); await h.sequelize.close(); });
beforeEach(async () => { await AiUsageEvent.destroy({ where: {} }); writeRates({}); });
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } env.metering.enabled = true; });

const call = (meta, usage, { fail } = {}) => guardProviderCall({ kind: 'text', provider: 'anthropic', model: 'm1', operation: 'testOp', ...meta }, async (report) => { if (usage) report(usage); if (fail) throw new Error('provider said no with a secret prompt'); return 'result'; });
const rows = async () => { await meter.flush(); return AiUsageEvent.findAll({ order: [['id', 'ASC']], raw: true }); };

describe('every paid provider call is recorded, numbers only', () => {
  test('a successful call stores its real units, the feature that asked, and nothing else', async () => {
    assert.equal(await call({}, { inputTokens: 1200, outputTokens: 300, cachedTokens: 200 }), 'result');
    const [r] = await rows();
    assert.deepEqual([r.kind, r.operation, r.provider, r.model, r.status, r.inputTokens, r.outputTokens, r.cachedTokens], ['text', 'testOp', 'anthropic', 'm1', 'ok', 1200, 300, 200]);
    assert.ok(r.durationMs >= 0);
    assert.equal(Object.keys(r).some((k) => /prompt|output_text|content|body/.test(k)), false, 'no column could hold content');
  });
  test('a failed call is recorded as an error and still throws the same safe error (no provider text)', async () => {
    await assert.rejects(() => call({}, null, { fail: true }), (e) => e instanceof AiProviderError && !/secret prompt/.test(e.message));
    const [r] = await rows();
    assert.equal(r.status, 'error');
  });
  test('image, video and speech units are recorded under their own kinds', async () => {
    await call({ kind: 'image', provider: 'gemini', model: 'img' }, { images: 1, inputTokens: 50, outputTokens: 1290 });
    await call({ kind: 'video', provider: 'fal', model: 'vid' }, { videos: 1 });
    const out = await rows();
    assert.deepEqual(out.map((r) => [r.kind, r.images, r.videos]), [['image', 1, null], ['video', null, 1]]);
  });
  test('recording never breaks the call: a database failure while recording is swallowed', async () => {
    stub(AiUsageEvent, 'create', async () => { throw new Error('db down'); });
    const origErr = console.error; const lines = []; console.error = (l) => lines.push(String(l));
    try { assert.equal(await call({}, { inputTokens: 1 }), 'result'); await meter.flush(); } finally { console.error = origErr; }
    assert.ok(lines.some((l) => /ai_usage_record_failed/.test(l)));
  });
  test('switched off (AI_METERING=false): nothing is written', async () => {
    env.metering.enabled = false;
    await call({}, { inputTokens: 5 });
    assert.equal((await rows()).length, 0);
  });
  test('parallel calls in one request each keep their own units', async () => {
    await Promise.all([call({ operation: 'a' }, { inputTokens: 111 }), call({ operation: 'b' }, { inputTokens: 222 }), call({ operation: 'c' }, { inputTokens: 333 })]);
    const out = await rows();
    assert.deepEqual(Object.fromEntries(out.map((r) => [r.operation, r.inputTokens])), { a: 111, b: 222, c: 333 });
  });
});

describe('who a call is for', () => {
  const appWith = () => {
    const app = express();
    app.use(require('../../src/middlewares/requestId.middleware'));
    const org = express.Router({ mergeParams: true });
    org.post('/things/:thingId', async (req, res) => { await call({ operation: 'inRequest' }, { inputTokens: 10 }); res.json({ ok: true }); });
    app.use('/api/:v/organizations/:organizationId', (req, res, next) => { req.user = { id: 42 }; next(); }, org);
    return app;
  };
  test('an HTTP request is attributed to its business, user and route PATTERN (not the ids in the URL)', async () => {
    const server = await new Promise((r) => { const s = appWith().listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/organizations/77/things/5`, { method: 'POST' });
      assert.equal(res.status, 200);
    } finally { await new Promise((r) => server.close(r)); }
    const [r] = await rows();
    assert.equal(r.organizationId, 77);
    assert.equal(r.userId, 42);
    assert.equal(r.source, 'request');
    assert.match(r.route, /^POST .*\/things\/:thingId$/);
    assert.ok(!/\/77\/|\/5$/.test(r.route));
    assert.match(r.requestId, /^req_/);
  });
  test('background work is attributed to the business it runs for and marked as system work', async () => {
    await runWithRequestId('job_test123456', () => runAs({ organizationId: 9, job: 'learning.refresh' }, () => call({}, { inputTokens: 7 })));
    const [r] = await rows();
    assert.deepEqual([r.organizationId, r.source, r.job, r.route, r.requestId], [9, 'system', 'learning.refresh', null, 'job_test123456']);
  });
  test('work with no business is still recorded, as unattributed, so it can be found and fixed', async () => {
    await call({}, { inputTokens: 7 });
    const [r] = await rows();
    assert.deepEqual([r.organizationId, r.source, r.job], [null, 'system', null]);
  });
  test('the daily learning job attributes its provider calls to each business', async () => {
    const sch = require('../../src/services/learning.scheduler');
    const learning = require('../../src/services/learning.service');
    const nothing = async () => ({});
    stub(models.GoogleAdAccount, 'unscoped', () => ({ findAll: async () => [{ organizationId: 5 }, { organizationId: 6 }] }));
    stub(models.MetaAdAccount, 'unscoped', () => ({ findAll: async () => [] }));
    stub(models.SocialAccount, 'unscoped', () => ({ findAll: async () => [] }));
    stub(models.MarketingLearning, 'findAll', async () => []);
    stub(models.OrganizationMember, 'findOne', async () => ({ userId: 1 }));
    stub(learning, 'refreshLedger', async () => { await call({ operation: 'refresh' }, { inputTokens: 100 }); });
    stub(learning, 'assessMetaCampaigns', nothing); stub(learning, 'assessGoogleCampaigns', nothing);
    stub(require('../../src/services/actionOutcome.service'), 'measureOutcomes', nothing);
    stub(require('../../src/services/experiment.service'), 'evaluateRunning', nothing);
    stub(require('../../src/services/cmo.service'), 'generatePlan', nothing);
    const dna = require('../../src/services/contentDna');
    stub(dna.history, 'importOrg', nothing); stub(dna.insights, 'syncOrg', nothing); stub(dna.vision, 'readOrg', nothing); stub(dna.assess, 'assessOrg', nothing);
    await sch.runLearningRefresh();
    const out = await rows();
    assert.deepEqual(out.map((r) => [r.organizationId, r.source, r.job]).sort(), [[5, 'system', 'learning.refresh'], [6, 'system', 'learning.refresh']]);
  });
});

describe('the providers report what they used', () => {
  test('Anthropic: tokens, with cached reads counted inside the input total', async () => {
    const p = require('../../src/services/ai/anthropic.provider');
    stub(p.client.messages, 'create', async () => ({ content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 } }));
    let got; await p.generateText({ prompt: 'x' }, { onUsage: (u) => { got = u; } });
    assert.deepEqual(got, { inputTokens: 1000, outputTokens: 40, cachedTokens: 900 });
  });
  test('Gemini text: prompt tokens, and thinking tokens are billed as output', async () => {
    const p = require('../../src/services/ai/gemini.provider');
    stub(p.client.models, 'generateContent', async () => ({ text: 'hi', candidates: [{ finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 70, cachedContentTokenCount: 20 } }));
    let got; await p.generateText({ prompt: 'x' }, { onUsage: (u) => { got = u; } });
    assert.deepEqual(got, { inputTokens: 120, outputTokens: 100, cachedTokens: 20 });
  });
  test('Gemini image: one image plus its tokens', async () => {
    const p = require('../../src/services/image/gemini.provider');
    stub(p.client.models, 'generateContent', async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from('png').toString('base64') } }] } }], usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 1290 } }));
    const seen = []; const buf = await p.generateImage({ prompt: 'x', aspectRatio: '1:1' }, { onUsage: (u) => seen.push(u) });
    assert.equal(buf.toString(), 'png');
    assert.deepEqual(Object.assign({}, ...seen), { inputTokens: 15, outputTokens: 1290, images: 1 });
  });
  test('speech: characters sent, recorded without changing how errors behave', async () => {
    const axios = require('axios');
    const tts = require('../../src/services/tts/google.provider');
    const seenCalls = [];
    stub(axios, 'post', async (url, body, cfg) => { seenCalls.push([url, cfg]); return { data: { audioContent: Buffer.from('mp3').toString('base64') } }; });
    await tts.synthesizeSpeech('Hello there');
    assert.ok(!/key=/.test(seenCalls[0][0]), 'the API key is never in the URL'); assert.ok(seenCalls[0][1].headers['x-goog-api-key'] !== undefined);
    stub(axios, 'post', async () => { const e = new Error('403'); e.response = { status: 403 }; throw e; });
    await assert.rejects(() => tts.synthesizeSpeech('abc'), (e) => /403/.test(e.message) && e.name === 'AiProviderError');
    const out = await rows();
    // Events are written in a batch whose row order is not guaranteed, so compare as a set.
    assert.deepEqual(out.map((r) => [r.kind, r.provider, r.status, r.characters]).sort((a, b) => b[3] - a[3]), [['speech', 'google-tts', 'ok', 11], ['speech', 'google-tts', 'error', null]]);
  });
});

describe('the price list', () => {
  const U = { provider: 'p', model: 'm' };
  test('turns units into micro-dollars; a missing price is unknown, never guessed', () => {
    writeRates({ 'p/m': { inputPerMTok: 3, outputPerMTok: 15, cachedInputPerMTok: 0.3, perImage: 0.04, perVideo: 0.25, perMillionCharacters: 4 } });
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 1_000_000, outputTokens: 1_000_000 }), 18_000_000);
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 1_000_000, cachedTokens: 500_000 }), Math.round(500_000 * 3 + 500_000 * 0.3));
    assert.equal(rateCard.costMicros({ ...U, images: 2 }), 80_000);
    assert.equal(rateCard.costMicros({ ...U, videos: 1 }), 250_000);
    assert.equal(rateCard.costMicros({ ...U, characters: 1_000_000 }), 4_000_000);
    assert.equal(rateCard.costMicros({ ...U }), 0);
    writeRates({ 'p/m': { inputPerMTok: 3, outputPerMTok: null } });
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 10, outputTokens: 10 }), null, 'output has no price');
    assert.equal(rateCard.costMicros({ ...U, inputTokens: 10 }), 30, 'input only needs the input price');
    assert.equal(rateCard.costMicros({ provider: 'x', model: 'unknown', inputTokens: 1 }), null);
  });
  test('the shipped price list is deliberately empty, so no invented price can leak into a report', () => {
    env.metering.rateCardPath = null; rateCard.reset();
    for (const [, r] of Object.entries(rateCard.load().models)) for (const v of Object.values(r)) assert.equal(v, null);
  });
});

describe('the cost report', () => {
  const ev = (over) => AiUsageEvent.create({ organizationId: 1, userId: 1, source: 'request', route: 'POST /organizations/:organizationId/creatives', requestId: `r${Math.random()}`, kind: 'text', operation: 'op', provider: 'p', model: 'm', status: 'ok', inputTokens: 1000, outputTokens: 500, ...over });
  test('per action: one request is all the calls it made; median, p90 and max are shown; system work, other businesses and unattributed work are kept apart', async () => {
    writeRates({ 'p/m': { inputPerMTok: 1, outputPerMTok: 2 }, 'p/img': { perImage: 0.1 } });
    // 3 requests of the same action: costs 2000, 2000 and (2000 + image 100000) micros; the third made two calls
    for (let i = 0; i < 2; i++) await ev({ requestId: `a${i}` });
    await ev({ requestId: 'a2' }); await ev({ requestId: 'a2', kind: 'image', model: 'img', operation: 'img', inputTokens: null, outputTokens: null, images: 1 });
    await ev({ organizationId: 2, requestId: 'b0', route: 'POST /organizations/:organizationId/hooks' });
    await ev({ organizationId: 2, requestId: 'job_x', source: 'system', route: null, job: 'learning.refresh' });
    await ev({ organizationId: null, requestId: 'job_y', source: 'system', route: null, job: null, operation: 'stray' });
    await ev({ organizationId: 1, requestId: 'a9', provider: 'q', model: 'noprice', route: 'POST /organizations/:organizationId/unpriced' });
    const rep = await buildReport({ since: new Date(Date.now() - 864e5) });

    const creatives = rep.byAction.find((a) => a.route.endsWith('/creatives'));
    assert.equal(creatives.requests, 3);
    assert.equal(creatives.callsPerRequestMax, 2);
    assert.equal(creatives.costPerRequestMedianUsd, 0.002);
    assert.equal(creatives.costPerRequestMaxUsd, 0.102);
    assert.equal(rep.byAction.some((a) => a.route === null), false, 'background work is not a user action');
    assert.deepEqual(rep.byJob.map((j) => [j.job, j.calls]), [['learning.refresh', 1]]);
    assert.equal(rep.unattributed.calls, 1);
    assert.equal(rep.unattributed.byOperation[0].operation, 'stray (system)');
    const org2 = rep.byOrganization.find((o) => o.organizationId === 2);
    assert.equal(org2.calls, 2);
    assert.equal(org2.systemShareOfCalls, 0.5);
    assert.deepEqual(rep.modelsWithoutPrices, [{ model: 'q/noprice', calls: 1 }]);
    assert.equal(rep.totals.costKnownForAllCalls, false, 'a floor, and says so');
    const unpriced = rep.byAction.find((a) => a.route.endsWith('/unpriced'));
    assert.equal(unpriced.costPerRequestMedianUsd, null);
  });
  test('without prices the report still gives tokens and counts, and says cost is unknown', async () => {
    await ev({ requestId: 'x1' });
    const rep = await buildReport({ since: new Date(Date.now() - 864e5) });
    assert.equal(rep.totals.costUsd, null);
    assert.equal(rep.totals.inputTokens, 1000);
    assert.equal(rep.byOperation[0].avgInputTokensPerCall, 1000);
  });
  test('can be limited to one business', async () => {
    await ev({ organizationId: 1 }); await ev({ organizationId: 2 });
    assert.equal((await buildReport({ since: new Date(Date.now() - 864e5), organizationId: 2 })).totals.calls, 1);
  });
});
