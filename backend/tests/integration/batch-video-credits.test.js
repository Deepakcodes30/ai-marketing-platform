// A real AI video made inside a content batch is paid for on its own (the video price, held before the provider is called, tied to that one video) and is limited per batch and per
// workspace per hour. The provider is a scripted stand-in: no network, no spend.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const axios = require('axios');
const env = require('../../src/config/env');
const ai = require('../../src/services/ai');
const credits = require('../../src/services/credit.service');
const creditGate = require('../../src/middlewares/creditGate.middleware');
const videoClip = require('../../src/services/videoClip');
const storage = require('../../src/services/storage');
const video = require('../../src/services/videoGeneration.service');
const contentBatch = require('../../src/services/contentBatch.service');
const R = require('../../src/services/qualityJudge/rubrics');
const { runWithRequestId } = require('../../src/utils/requestContext.util');
const { Video, CreditHold, ContentBatch, ContentBatchItem } = h.models;

let server; let base; const undo = []; const calls = { enqueued: 0 };
const stub = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const real = { err: console.error };

// the provider: `script.mode` = 'ok' | 'refuse' (a definite 4xx after accepting) | 'lost' (accepted, then the answer never comes)
let script;
const client = {
  subscribe: async (model, { onEnqueue }) => {
    calls.enqueued += 1; const id = `fal_${h.unique()}`; script.lastId = id; await onEnqueue(id);
    if (script.mode === 'refuse') throw Object.assign(new Error('provider refused'), { status: 422 });
    if (script.mode === 'lost') throw Object.assign(new Error('socket hang up'), { uncertain: true });
    return { data: { video: { url: 'https://cdn.example.test/v.mp4' } } };
  },
  queue: { status: async () => ({ status: script.recoveryStatus || 'COMPLETED' }), result: async () => ({ data: { video: { url: 'https://cdn.example.test/v.mp4' } } }) },
};

before(async () => {
  const app = express();
  app.use((req, res, next) => { req.user = { id: Number(req.get('x-user')) }; next(); });
  // the single-reel routes: a switch to video and a regenerate - each makes exactly one reel inside its own request hold
  for (const key of ['content_item_switch', 'content_item_video']) {
    app.post(`/:organizationId/${key}`, creditGate(key), async (req, res) => {
      await runWithRequestId('t_' + h.unique(), async () => {
        const v = await video.generateReel(req.params.organizationId, req.user.id, { topic: 'T', contentConcept: 'C', videoStyle: 'cinematic', productName: req.get('x-product') });
        return v.status === 'completed' ? res.json({ success: true, data: { video: v } }) : res.status(v.status === 'pending' ? 409 : 502).json({ success: false, error: { code: 'X' } });
      }, { req });
    });
  }
  await new Promise((r) => { server = app.listen(0, r); }); base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.fal.apiKey = 'test-key'; env.metering.enabled = true; env.billing.defaultMode = 'enforce';
  videoClip.setClient(client); calls.enqueued = 0; script = { mode: 'ok' };
  stub(axios, 'get', async () => ({ data: Buffer.from('mp4') }));
  stub(storage, 'saveFile', async () => ({ url: 'https://files.example.test/reel.mp4' }));
  console.error = () => {};
  // the text side of a batch item: scripted, and the video plan always says "make a real video"
  const metrics = () => JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: 9, reason: 'r', fix: 'f' }])) });
  stub(ai, 'generateText', async (a) => {
    if (/^Topic:/.test(a.prompt || '') && /Format:/.test(a.prompt || '')) return JSON.stringify({ isVideoFormat: true, videoStyle: 'cinematic', bestProductName: null, audioSuggestion: 'calm' });
    if ((a.operation || '') === 'contentQualityJudge') return metrics();
    if ((a.operation || '') === 'hookRewrite') return JSON.stringify({ hook: 'A sharper hook' });
    if (/social media copywriter/.test(a.system || '')) return JSON.stringify({ captions: [{ platform: 'instagram', text: 'Caption text for the reel', hashtags: ['#a'] }] });
    return 'not json';
  });
});
afterEach(() => { while (undo.length) { const [o, k, v] = undo.pop(); o[k] = v; } videoClip.setClient(null); console.error = real.err; env.fal.waitTimeoutMs = 8 * 60000; });

const setup = async ({ balance = 500, mode = 'enforce' } = {}) => {
  const ws = await h.makeWorkspace({ description: 'Waterproof laptop backpack with padded straps for frequent business travelers.' });
  await credits.setMode(ws.org, mode);
  if (balance) await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: balance, idempotencyKey: `bvc:${ws.org}:${h.unique()}` });
  const name = `Pack ${h.unique()}`;
  await h.row('products', { organization_id: ws.org, name, images: JSON.stringify(['https://img.example.test/p.png']) });
  const price = await credits.priceOf('content_item_video');
  const bal = async () => (await credits.balance(ws.org)).balance;
  const holds = () => CreditHold.findAll({ where: { organizationId: ws.org, actionKey: 'content_item_video' }, order: [['id', 'ASC']] });
  const batch = await ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: 1, platforms: ['instagram'], startDate: '2026-11-03', status: 'generating' });
  const entry = { date: '2026-11-03', pillar: 'Education', platform: 'instagram', format: 'reel', topic: 'Why balance beats capacity', objective: 'authority', hook: 'It is the balance', cta: 'Shop the pack', contentConcept: 'Weight distribution.', hashtags: ['#a'], bestTime: '09:00' };
  const item = async (state, productName = name) => { await contentBatch.generateBatchItem(ws.org, ws.owner.id, batch.id, entry, ['instagram'], productName, [], state); return ContentBatchItem.findOne({ where: { batchId: batch.id }, order: [['id', 'DESC']] }); };
  return { ws, name, price, bal, holds, item, batch };
};

describe('a video made inside a batch is paid for on its own', () => {
  test('a delivered video keeps its own hold at the video price, tied to that video', async () => {
    const t = await setup(); const before = await t.bal();
    const it = await t.item({ made: 0 });
    assert.ok(it.videoId, 'the post has its video');
    const [hold] = await t.holds();
    assert.equal(hold.status, 'committed'); assert.equal(Number(hold.amount), t.price); assert.equal(await t.bal(), before - t.price);
    const v = await Video.findByPk(it.videoId);
    assert.equal(String(v.creditHoldId), String(hold.id)); assert.equal(v.status, 'completed'); assert.ok(v.providerRequestId);
  });

  test('the provider refuses the job: nothing is charged and the post says so', async () => {
    const t = await setup(); script.mode = 'refuse'; const before = await t.bal();
    const it = await t.item({ made: 0 });
    assert.equal(it.videoId, null); assert.equal(await t.bal(), before);
    const [hold] = await t.holds(); assert.equal(hold.status, 'released');
  });

  test('the provider took the job and the answer never came: the hold stays tied to the video, nothing is given back early, and recovery keeps the credits once it was delivered', async () => {
    const t = await setup(); script.mode = 'lost'; const before = await t.bal();
    const it = await t.item({ made: 0 });
    assert.equal(it.videoId, null);
    const v = await Video.findOne({ where: { organizationId: t.ws.org }, order: [['id', 'DESC']] });
    assert.equal(it.pendingVideoId, v.id, 'the post is tied to the video it is waiting for'); assert.equal(it.status, 'ready');
    assert.equal(v.status, 'pending'); const [hold] = await t.holds();
    assert.equal(hold.status, 'held', 'neither kept nor given back while the outcome is unknown'); assert.equal(String(v.creditHoldId), String(hold.id)); assert.equal(hold.operationRef, `video:${v.id}`);
    assert.equal(await t.bal(), before - t.price);
    const r = await video.recoverVideos({ minAgeMs: -5000, organizationId: t.ws.org });
    assert.equal(r.completed, 1);
    const s1 = await contentBatch.settlePendingVideos({ organizationId: t.ws.org }); assert.equal(s1.attached, 1);
    const done = await ContentBatchItem.findByPk(it.id); assert.equal(done.videoId, v.id, 'the delivered video joined its post'); assert.equal(done.pendingVideoId, null);
    assert.equal((await t.holds())[0].status, 'committed'); assert.equal((await Video.findByPk(v.id)).status, 'completed'); assert.equal(await t.bal(), before - t.price, 'charged once');
  });

  test('a lost job that the provider later reports failed: recovery gives the credits back', async () => {
    const t = await setup(); script.mode = 'lost'; const before = await t.bal();
    client.queue.result = async () => { throw Object.assign(new Error('job failed'), { status: 422 }); };
    const it = await t.item({ made: 0 });
    const r = await video.recoverVideos({ minAgeMs: -5000, organizationId: t.ws.org });
    assert.equal(r.failed, 1); assert.equal((await t.holds())[0].status, 'released'); assert.equal(await t.bal(), before);
    assert.equal((await contentBatch.settlePendingVideos({ organizationId: t.ws.org })).failed, 1);
    const after_ = await ContentBatchItem.findByPk(it.id); assert.equal(after_.pendingVideoId, null); assert.equal(after_.videoId, null); assert.match(after_.errorMessage, /The video could not be made.*not charged/);
    client.queue.result = async () => ({ data: { video: { url: 'https://cdn.example.test/v.mp4' } } });
  });

  test('a video that is still rendering: the post waits for it, cannot be scheduled meanwhile, then picks it up by itself and can be', async () => {
    const t = await setup(); script.mode = 'lost';
    const it = await t.item({ made: 0 }); const v = await Video.findByPk(it.pendingVideoId);
    assert.equal((await contentBatch.settlePendingVideos({ organizationId: t.ws.org })).waiting, 1, 'nothing to attach yet');
    assert.equal((await ContentBatchItem.findByPk(it.id)).videoId, null);
    await assert.rejects(() => contentBatch.approveAndSchedule(t.ws.org, t.ws.owner.id, it.id, { scheduledAt: new Date(Date.now() + 3600000).toISOString(), accountsByPlatform: {} }), (e) => e.code === 'VIDEO_PENDING');
    const counts = contentBatch.countsOf([await ContentBatchItem.findByPk(it.id)]); assert.equal(counts.videoPending, 1);
    await video.recoverVideos({ minAgeMs: -5000, organizationId: t.ws.org });
    const got = await contentBatch.getBatch(t.ws.org, t.ws.owner.id, t.batch.id);   // reading the batch settles it
    const row = got.items.find((x) => x.id === it.id); assert.equal(row.videoId, v.id); assert.equal(row.pendingVideoId, null); assert.equal(row.video.status, 'completed');
    assert.equal(got.counts.videoPending, 0);
  });
  test('the scheduler\'s pass attaches it too, with nobody looking at the batch', async () => {
    const t = await setup(); script.mode = 'lost'; const it = await t.item({ made: 0 });
    await video.recoverVideos({ minAgeMs: -5000, organizationId: t.ws.org });
    const sched = require('../../src/services/contentBatch.scheduler'); await sched.run();
    const row = await ContentBatchItem.findByPk(it.id); assert.ok(row.videoId); assert.equal(row.pendingVideoId, null);
  });
  test('settling is exact and repeatable: another workspace\'s items are left, and doing it twice changes nothing more', async () => {
    const a = await setup(); const b = await setup(); script.mode = 'lost'; const ia = await a.item({ made: 0 }); const ib = await b.item({ made: 0 });
    await video.recoverVideos({ minAgeMs: -5000 });
    assert.equal((await contentBatch.settlePendingVideos({ organizationId: a.ws.org })).attached, 1);
    assert.equal((await ContentBatchItem.findByPk(ib.id)).pendingVideoId !== null, true, 'the other workspace\'s post was not touched');
    const again = await contentBatch.settlePendingVideos({ organizationId: a.ws.org }); assert.deepEqual(again, { attached: 0, failed: 0, waiting: 0 });
    assert.equal((await contentBatch.settlePendingVideos({ organizationId: b.ws.org })).attached, 1); void ia;
  });
  test('a post already scheduled keeps what it was scheduled with when a replacement video arrives later', async () => {
    const t = await setup(); script.mode = 'lost'; const it = await t.item({ made: 0 }); const v = it.pendingVideoId;
    await ContentBatchItem.update({ status: 'scheduled', creativeId: null }, { where: { id: it.id } });
    await video.recoverVideos({ minAgeMs: -5000, organizationId: t.ws.org });
    await contentBatch.settlePendingVideos({ organizationId: t.ws.org });
    const row = await ContentBatchItem.findByPk(it.id); assert.equal(row.pendingVideoId, null); assert.equal(row.videoId, null, 'not swapped under a scheduled post'); assert.ok(v);
  });

  test('not enough credits for the video: the post is still made, the provider is never called, and nothing is held', async () => {
    const t = await setup({ balance: 0 });
    const have = await t.bal(); if (have > 20) await credits.reserve({ organizationId: t.ws.org, actionKey: 'content_item_creative', amount: have - 20, userId: t.ws.owner.id }); // leave 20: less than a video
    const before = await t.bal(); assert.ok(before < t.price);
    const it = await t.item({ made: 0 });
    assert.equal(it.videoId, null); assert.equal(calls.enqueued, 0); assert.equal((await t.holds()).length, 0); assert.equal(await t.bal(), before);
    assert.match(it.errorMessage || '', /Not enough credits for a video/);
  });

  test('no product photos (nothing was made): the hold is given back', async () => {
    const t = await setup(); await h.sequelize.query('UPDATE products SET images = ? WHERE organization_id = ?', { replacements: ['[]', t.ws.org] }); const before = await t.bal();
    const it = await t.item({ made: 0 });
    assert.equal(it.videoId, null); assert.equal(calls.enqueued, 0); assert.equal(await t.bal(), before);
    assert.ok(!(await t.holds()).some((x) => x.status === 'held'), 'no hold is left open');
  });

  test('when credits are not being charged for this workspace, no hold is taken and the video still works as before', async () => {
    const t = await setup({ mode: 'off', balance: 0 });
    const it = await t.item({ made: 0 });
    assert.ok(it.videoId); assert.equal((await t.holds()).length, 0);
  });
});

describe('limits inside a batch', () => {
  test('one batch makes at most 5 real videos: the next posts are made without one, with the reason', async () => {
    const t = await setup(); const state = { made: 0 };
    for (let i = 0; i < 5; i++) assert.ok((await t.item(state)).videoId, `video ${i + 1}`);
    const sixth = await t.item(state);
    assert.equal(sixth.videoId, null); assert.match(sixth.errorMessage || '', /at most 5 real videos/); assert.equal(calls.enqueued, 5);
    assert.equal((await t.holds()).length, 5, 'one hold per video, none for the refused one');
  });

  test('a workspace makes at most 10 videos an hour, however many batches: counted from the videos themselves', async () => {
    const t = await setup();
    for (let i = 0; i < 10; i++) await h.row('videos', { organization_id: t.ws.org, status: 'completed', generation_method: 'ai_reel', video_style: 'cinematic', has_voiceover: 0 });
    const it = await t.item({ made: 0 });
    assert.equal(it.videoId, null); assert.equal(calls.enqueued, 0); assert.match(it.errorMessage || '', /10 an hour/); assert.equal((await t.holds()).length, 0);
    // another workspace is not held back by it
    const other = await setup(); assert.ok((await other.item({ made: 0 })).videoId);
  });
});

describe('the single-video routes tie their own hold to the video too', () => {
  for (const key of ['content_item_video', 'content_item_switch']) {
    test(`${key}: the hold is tied to the video and stays held when the outcome is unknown`, async () => {
      const t = await setup(); script.mode = 'lost';
      const r = await fetch(`${base}/${t.ws.org}/${key}`, { method: 'POST', headers: { 'x-user': String(t.ws.owner.id), 'x-product': t.name } });
      assert.equal(r.status, 409);
      const v = await Video.findOne({ where: { organizationId: t.ws.org }, order: [['id', 'DESC']] });
      const hold = await CreditHold.findOne({ where: { organizationId: t.ws.org, actionKey: key } });
      assert.equal(hold.status, 'held'); assert.equal(String(v.creditHoldId), String(hold.id));
    });
  }
});
