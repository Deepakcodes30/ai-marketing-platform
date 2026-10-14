// Long-running AI reels: the credit hold must survive a slow, disconnected or crashed request, and be settled exactly once afterwards.
// Database integration tests with a scripted stand-in for the video provider (no network). "Two processes" = two concurrent database connections.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const axios = require('axios');
const env = require('../../src/config/env');
const credits = require('../../src/services/credit.service');
const creditGate = require('../../src/middlewares/creditGate.middleware');
const videoClip = require('../../src/services/videoClip');
const storage = require('../../src/services/storage');
const video = require('../../src/services/videoGeneration.service');
const meter = require('../../src/services/metering/aiMeter.service');
const { runWithRequestId } = require('../../src/utils/requestContext.util');
const { Video, CreditHold, AiUsageEvent } = h.models;

const RUN = h.unique();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server; let base; const undo = [];
const stub = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };

// scripted provider: subscribe(): { delayMs, fail }, queue status/result
let script;
const client = {
  subscribe: async (model, { onEnqueue }) => {
    const s = script; onEnqueue(s.requestId);
    await sleep(s.delayMs || 0);
    if (s.fail) throw Object.assign(new Error('provider refused'), { status: s.fail });
    return { data: { video: { url: 'https://cdn.example.test/v.mp4' } } };
  },
  queue: {
    status: async () => { if (script.statusError) throw new Error('net'); return { status: script.status }; },
    result: async () => { if (script.resultError) throw Object.assign(new Error('job failed'), { status: 422 }); return { data: { video: { url: 'https://cdn.example.test/v.mp4' } } }; },
  },
};

before(async () => {
  const app = express();
  app.use((req, res, next) => { req.user = { id: Number(req.get('x-user')) }; next(); });
  app.post('/:organizationId/reel', creditGate('content_item_video'), async (req, res) => {
    await runWithRequestId('t_' + RUN, async () => {
      try {
        const v = await video.generateReel(req.params.organizationId, req.user.id, { topic: 'T', contentConcept: 'C', videoStyle: 'cinematic', productName: req.get('x-product') });
        if (v.status === 'completed') return res.json({ success: true, data: { video: v } });
        if (v.status === 'pending') return res.status(409).json({ success: false, error: { code: 'VIDEO_PENDING' } });
        return res.status(502).json({ success: false, error: { code: 'AI_PROVIDER_ERROR' } });
      } catch (e) { return res.status(500).json({ success: false, error: { code: e.code || 'ERR' } }); }
    }, { req });
  });
  // an action whose controller answers 200 with a failed payload
  app.post('/:organizationId/slideshow', creditGate('video_generate', { failedWhen: (b) => b.data.video.status === 'failed' }), (req, res) => res.json({ success: true, data: { video: { status: req.get('x-result') } } }));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.fal.apiKey = 'test-key'; env.metering.enabled = true; env.billing.defaultMode = 'enforce';
  videoClip.setClient(client);
  stub(axios, 'get', async () => ({ data: Buffer.from('mp4') }));
  stub(storage, 'saveFile', async () => ({ url: 'https://files.example.test/reel.mp4' }));
  script = { requestId: 'fal_' + h.unique(), delayMs: 0, status: 'COMPLETED' };
});
afterEach(() => { while (undo.length) { const [o, k, v] = undo.pop(); o[k] = v; } credits.clock.now = () => new Date(); videoClip.setClient(null); env.fal.waitTimeoutMs = 8 * 60000; });

const setup = async () => {
  const ws = await h.makeWorkspace();
  await credits.setMode(ws.org, 'enforce');
  await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 500, idempotencyKey: `vr:${ws.org}:${RUN}` });
  const name = `Pack ${h.unique()}`;
  await h.row('products', { organization_id: ws.org, name, images: JSON.stringify(['https://img.example.test/p.png']) });
  const price = await credits.priceOf('content_item_video');
  const post = (extra = {}, path = 'reel') => fetch(`${base}/${ws.org}/${path}`, { method: 'POST', headers: { 'x-user': String(ws.owner.id), 'x-product': name, ...extra } });
  const bal = async () => (await credits.balance(ws.org)).balance;
  const hold = () => CreditHold.findOne({ where: { organizationId: ws.org, actionKey: 'content_item_video' }, order: [['id', 'DESC']] });
  const vid = () => Video.findOne({ where: { organizationId: ws.org }, order: [['id', 'DESC']] });
  return { ws, price, post, bal, hold, vid };
};
const usage = async (orgId) => { await meter.flush?.(); await sleep(80); return AiUsageEvent.findAll({ where: { organizationId: orgId, kind: 'video' } }); };

describe('a reel that finishes in time', () => {
  test('is delivered, the credits are kept once, and the usage is recorded once', async () => {
    const s = await setup(); const before0 = await s.bal();
    const r = await s.post(); assert.equal(r.status, 200);
    assert.equal((await s.hold()).status, 'committed'); assert.equal(await s.bal(), before0 - s.price);
    const v = await s.vid(); assert.equal(v.status, 'completed'); assert.equal(v.providerRequestId, script.requestId);
    assert.equal((await usage(s.ws.org)).filter((u) => u.videos === 1 && u.status === 'ok').length, 1);
  });
  test('a definite refusal by the provider gives every credit back', async () => {
    const s = await setup(); const b = await s.bal(); script.fail = 422;
    const r = await s.post(); assert.equal(r.status, 502);
    assert.equal((await s.hold()).status, 'released'); assert.equal(await s.bal(), b);
    assert.equal((await s.vid()).status, 'failed');
  });
  test('a client that disconnects mid-render does not lose or free the work: the server finishes and commits', async () => {
    const s = await setup(); const b = await s.bal(); script.delayMs = 300;
    const ac = new AbortController();
    const p = fetch(`${base}/${s.ws.org}/reel`, { method: 'POST', signal: ac.signal, headers: { 'x-user': String(s.ws.owner.id), 'x-product': (await h.models.Product.findOne({ where: { organizationId: s.ws.org } })).name } }).catch(() => null);
    await sleep(100); ac.abort(); await p; await sleep(700);
    assert.equal((await s.hold()).status, 'committed'); assert.equal((await s.vid()).status, 'completed'); assert.equal(await s.bal(), b - s.price);
  });
});

describe('a provider that does not answer in time (outcome unknown)', () => {
  test('the hold is neither kept nor released; the video stays pending with the provider job id; the sweeper leaves it alone until the hard maximum', async () => {
    const s = await setup(); const b = await s.bal(); env.fal.waitTimeoutMs = 60; script.delayMs = 400;
    const r = await s.post(); assert.equal(r.status, 409);
    const hold = await s.hold(); assert.equal(hold.status, 'held'); assert.match(hold.operationRef, /^video:\d+$/);
    const v = await s.vid(); assert.equal(v.status, 'pending'); assert.equal(v.providerRequestId, script.requestId); assert.equal(String(v.creditHoldId), String(hold.id));
    const t0 = Date.now();
    credits.clock.now = () => new Date(t0 + 3 * 3600000); // far past the 30-minute stale limit, before the 6-hour hard maximum
    await credits.sweepStaleHolds(); assert.equal((await s.hold()).status, 'held');
    assert.equal(await s.bal(), b - s.price); // still reserved, not spendable
    credits.clock.now = () => new Date(t0 + 7 * 3600000);
    await credits.sweepStaleHolds(); assert.equal((await s.hold()).status, 'released'); assert.equal(await s.bal(), b);
  });
  test('recovery delivers a job that finished: credits kept once, one usage record, and a second worker does nothing', async () => {
    const s = await setup(); const b = await s.bal(); env.fal.waitTimeoutMs = 60; script.delayMs = 300;
    await s.post(); await sleep(400); // the late result will not be used by the request: it has ended
    script.status = 'COMPLETED';
    const [a, c] = await Promise.all([video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }), video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 })]);
    assert.equal(a.completed + c.completed, 1, JSON.stringify([a, c]));
    assert.equal((await s.vid()).status, 'completed'); assert.equal((await s.hold()).status, 'committed'); assert.equal(await s.bal(), b - s.price);
    const again = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }); assert.equal(again.completed, 0);
    assert.equal((await usage(s.ws.org)).filter((u) => u.operation === 'recover' && u.videos === 1).length, 1);
  });
  test('recovery leaves a job that is still running, and abandons it (credits back) only at the hard maximum', async () => {
    const s = await setup(); const b = await s.bal(); env.fal.waitTimeoutMs = 60; script.delayMs = 300;
    await s.post(); await sleep(400); script.status = 'IN_PROGRESS';
    const r1 = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000, claimMs: 0 }); assert.equal(r1.running, 1);
    assert.equal((await s.vid()).status, 'pending'); assert.equal((await s.hold()).status, 'held');
    const t0 = Date.now(); credits.clock.now = () => new Date(t0);
    const r2 = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000, claimMs: 0, now: new Date(t0 + 7 * 3600000) });
    assert.equal(r2.failed, 1); assert.equal((await s.vid()).status, 'failed'); assert.equal((await s.hold()).status, 'released'); assert.equal(await s.bal(), b);
  });
  test('an unreachable provider is "unknown", not a failure: nothing changes and it is retried', async () => {
    const s = await setup(); env.fal.waitTimeoutMs = 60; script.delayMs = 300;
    await s.post(); await sleep(400); script.statusError = true;
    const r = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000, claimMs: 0 }); assert.equal(r.unknown, 1);
    assert.equal((await s.vid()).status, 'pending'); assert.equal((await s.hold()).status, 'held');
  });
  test('a job the provider reports as failed gives the credits back', async () => {
    const s = await setup(); const b = await s.bal(); env.fal.waitTimeoutMs = 60; script.delayMs = 300;
    await s.post(); await sleep(400); script.resultError = true;
    const r = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }); assert.equal(r.failed, 1);
    assert.equal((await s.hold()).status, 'released'); assert.equal(await s.bal(), b);
  });
  test('credits already returned (hard maximum) mean a late result is NOT delivered for free', async () => {
    const s = await setup(); env.fal.waitTimeoutMs = 60; script.delayMs = 300;
    await s.post(); await sleep(400);
    await credits.release((await s.hold()).id, 'test: returned early'); script.status = 'COMPLETED';
    const r = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }); assert.equal(r.failed, 1); assert.equal((await s.vid()).status, 'failed');
  });
});

describe('a restart or a crash', () => {
  test('a process that died after the provider accepted the job: hold survives the sweeper, recovery settles it', async () => {
    const s = await setup(); const b = await s.bal();
    const { hold } = await credits.reserve({ organizationId: s.ws.org, actionKey: 'content_item_video', amount: s.price, userId: s.ws.owner.id });
    const v = await Video.create({ organizationId: s.ws.org, generationMethod: 'ai_reel', videoStyle: 'cinematic', status: 'pending', providerRequestId: 'dead_' + RUN + h.unique(), creditHoldId: hold.id });
    await credits.attachOperation(hold.id, `video:${v.id}`);
    credits.clock.now = () => new Date(Date.now() + 3 * 3600000); await credits.sweepStaleHolds(); credits.clock.now = () => new Date();
    assert.equal((await CreditHold.findByPk(hold.id)).status, 'held');
    script.status = 'COMPLETED'; const r = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 });
    assert.equal(r.completed, 1); assert.equal((await CreditHold.findByPk(hold.id)).status, 'committed'); assert.equal(await s.bal(), b - s.price);
  });
  test('a process that died before the provider accepted anything: nothing was started, the video fails and the sweeper returns the credits', async () => {
    const s = await setup(); const b = await s.bal();
    const { hold } = await credits.reserve({ organizationId: s.ws.org, actionKey: 'content_item_video', amount: s.price, userId: s.ws.owner.id });
    const v = await Video.create({ organizationId: s.ws.org, generationMethod: 'ai_reel', videoStyle: 'cinematic', status: 'pending' });
    const r = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }); assert.equal(r.failed, 1); assert.equal((await Video.findByPk(v.id)).status, 'failed');
    credits.clock.now = () => new Date(Date.now() + 2 * 3600000); await credits.sweepStaleHolds();
    assert.equal((await CreditHold.findByPk(hold.id)).status, 'released'); assert.equal(await s.bal(), b);
  });
  test('output saved but the commit failed: reconciliation commits the hold from the completed video', async () => {
    const s = await setup(); const b = await s.bal();
    const orig = credits.commit; credits.commit = async () => { throw new Error('db down'); };
    let r; try { r = await s.post(); } finally { credits.commit = orig; }
    assert.equal(r.status, 200); assert.equal((await s.hold()).status, 'held'); assert.equal((await s.vid()).status, 'completed');
    assert.equal(await s.bal(), b - s.price); // still reserved
    const rec = await video.recoverVideos({ organizationId: s.ws.org, now: new Date(Date.now() + 5 * 60000) });
    assert.ok(rec.reconciled >= 1, JSON.stringify(rec));
    assert.equal((await s.hold()).status, 'committed'); assert.equal(await s.bal(), b - s.price);
  });
});

describe('provider success then a failure while saving', () => {
  test('the video stays pending (the paid-for clip is not lost), then recovery completes it with no second usage record', async () => {
    const s = await setup(); const b = await s.bal();
    let n = 0; stub(storage, 'saveFile', async () => { n += 1; if (n === 1) throw new Error('disk full'); return { url: 'https://files.example.test/reel.mp4' }; });
    const r = await s.post(); assert.equal(r.status, 409);
    assert.equal((await s.hold()).status, 'held'); assert.match((await s.vid()).errorMessage, /^post-processing/);
    const rec = await video.recoverVideos({ organizationId: s.ws.org, minAgeMs: -5000 }); assert.equal(rec.completed, 1);
    assert.equal((await s.hold()).status, 'committed'); assert.equal(await s.bal(), b - s.price);
    assert.equal((await usage(s.ws.org)).filter((u) => u.videos === 1).length, 1);
  });
});

describe('concurrency on the same business', () => {
  test('two requests with the same Idempotency-Key: one runs, the other is refused', async () => {
    const s = await setup(); script.delayMs = 200; const key = 'k' + h.unique();
    const [a, c] = await Promise.all([s.post({ 'idempotency-key': key }), s.post({ 'idempotency-key': key })]);
    assert.deepEqual([a.status, c.status].sort(), [200, 409]);
    assert.equal(await CreditHold.count({ where: { organizationId: s.ws.org, actionKey: 'content_item_video' } }), 1);
  });
  test('sweeper racing a completion never double-settles: exactly one terminal state and a consistent balance', async () => {
    const s = await setup(); const b = await s.bal();
    for (let i = 0; i < 8; i += 1) {
      const { hold } = await credits.reserve({ organizationId: s.ws.org, actionKey: 'content_item_video', amount: 1, userId: s.ws.owner.id });
      credits.clock.now = () => new Date(Date.now() + 2 * 3600000);
      const [c] = await Promise.all([credits.commit(hold.id), credits.sweepStaleHolds()]);
      credits.clock.now = () => new Date();
      const st = (await CreditHold.findByPk(hold.id)).status;
      assert.ok(['committed', 'released'].includes(st)); assert.equal(c, st === 'committed');
    }
    const live = await CreditHold.count({ where: { organizationId: s.ws.org, status: 'held' } }); assert.equal(live, 0);
    const spent = await CreditHold.count({ where: { organizationId: s.ws.org, status: 'committed' } }); assert.equal(await s.bal(), b - spent);
  });
});

describe('a 2xx answer that reports failure', () => {
  test('is not charged when the action says so, and is charged when it succeeded', async () => {
    const s = await setup(); const b = await s.bal(); const p = await credits.priceOf('video_generate');
    await s.post({ 'x-result': 'failed' }, 'slideshow'); assert.equal(await s.bal(), b);
    await s.post({ 'x-result': 'completed' }, 'slideshow'); assert.equal(await s.bal(), b - p);
  });
});
