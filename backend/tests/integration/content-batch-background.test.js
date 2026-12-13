// A content batch runs in the background: the request answers at once, a worker makes the posts one by one (each with its own credits, failure and retry), the batch's status
// follows its posts, and a batch whose worker died is carried on. The AI and the video provider are scripted stand-ins: no network, no spend.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const env = require('../../src/config/env');
const ai = require('../../src/services/ai');
const credits = require('../../src/services/credit.service');
const videoClip = require('../../src/services/videoClip');
const storage = require('../../src/services/storage');
const calendarGeneration = require('../../src/services/calendarGeneration.service');
const batches = require('../../src/services/contentBatch.service');
const R = require('../../src/services/qualityJudge/rubrics');
const { ContentBatch, ContentBatchItem, CreditHold, Video } = h.models;

let api; const undo = []; let plan; let planGate; let failTopics; let metricScore; const real = { err: console.error };
const stub = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await batches.idle(); await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.fal.apiKey = 'test-key'; env.metering.enabled = true; env.billing.defaultMode = 'enforce';
  failTopics = []; metricScore = 9; planGate = null;
  videoClip.setClient({
    subscribe: async (m, { onEnqueue }) => { await onEnqueue(`fal_${h.unique()}`); return { data: { video: { url: 'https://cdn.example.test/v.mp4' } } }; },
    queue: { status: async () => ({ status: 'COMPLETED' }), result: async () => ({ data: { video: { url: 'https://cdn.example.test/v.mp4' } } }) },
  });
  stub(axios, 'get', async () => ({ data: Buffer.from('mp4') }));
  stub(storage, 'saveFile', async () => ({ url: 'https://files.example.test/reel.mp4' }));
  console.error = () => {};
  plan = (n) => Array.from({ length: n }, (_, i) => ({ date: `2026-11-0${i + 1}`, pillar: 'Education', platform: 'instagram', format: 'reel', topic: `Topic ${i + 1} ${h.unique()}`, objective: 'authority', hook: `Hook ${i + 1}`, cta: 'Shop', contentConcept: 'Concept', hashtags: ['#a'], bestTime: '09:00' }));
  stub(calendarGeneration, 'generateCalendarEntries', async (org, user, start_, n) => { if (planGate) await planGate; return plan(n); });
  stub(ai, 'generateText', async (a) => {
    if (/^Topic:/.test(a.prompt || '') && /Format:/.test(a.prompt || '')) return JSON.stringify({ isVideoFormat: true, videoStyle: 'cinematic', bestProductName: null, audioSuggestion: 'calm' });
    if ((a.operation || '') === 'contentQualityJudge') return JSON.stringify({ metrics: Object.fromEntries(Object.keys(R.CONTENT_METRICS).map((k) => [k, { score: metricScore, reason: 'r', fix: 'f' }])) });
    if ((a.operation || '') === 'hookRewrite') return JSON.stringify({ hook: 'A sharper hook' });
    if (/social media copywriter/.test(a.system || '')) {
      if (failTopics.some((t) => (a.prompt || '').startsWith(`Topic: ${t}`) || (a.prompt || '').startsWith('Topic: ' + t))) throw new Error('the writing service is down');
      return JSON.stringify({ captions: [{ platform: 'instagram', text: 'Caption text for the post', hashtags: ['#a'] }] });
    }
    return 'not json';
  });
});
afterEach(async () => { await batches.idle(); while (undo.length) { const [o, k, v] = undo.pop(); o[k] = v; } videoClip.setClient(null); console.error = real.err; });

const workspace = async ({ balance = 1000, mode = 'enforce' } = {}) => {
  const p = await h.models.Plan.findOne({ where: { slug: 'pro' } });
  const ws = await h.makeWorkspace({ plan_id: p.id, description: 'Waterproof laptop backpack with padded straps for frequent business travelers.' });
  await credits.setComp(ws.org, { planSlug: 'trial' }).catch(() => {});
  await h.models.BillingAccount.update({ compPlanId: null, compUntil: null }, { where: { organizationId: ws.org } });
  await h.models.Organization.update({ planId: p.id }, { where: { id: ws.org } });
  await credits.setMode(ws.org, mode);
  const b = await credits.balance(ws.org);
  if (b.balance) await credits.debit({ organizationId: ws.org, amount: b.balance, idempotencyKey: `drain:${ws.org}` });
  if (balance) await credits.grant({ organizationId: ws.org, source: 'topup', amount: balance, idempotencyKey: `seed:${ws.org}` });
  await h.row('products', { organization_id: ws.org, name: `Pack ${h.unique()}`, images: JSON.stringify(['https://img.example.test/p.png']) });
  return ws;
};
const post = (ws, body = { count: 3, startDate: '2026-11-01' }, token = ws.owner.token) => api.call('POST', `/organizations/${ws.org}/content-batches`, { token, body });
const get = (ws, id, token = ws.owner.token) => api.call('GET', `/organizations/${ws.org}/content-batches/${id}`, { token });
const itemHolds = (ws) => CreditHold.findAll({ where: { organizationId: ws.org, actionKey: 'content_batch_item' }, order: [['id', 'ASC']] });
const PRICE = () => credits.priceOf('content_batch_item');

describe('the request answers at once; the worker makes the posts', () => {
  test('POST returns the batch while it is still being planned; when the worker finishes it is ready with every post made', async () => {
    const ws = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    const r = await post(ws);
    assert.equal(r.status, 201, r.text); assert.equal(r.json.data.batch.status, 'generating'); assert.equal(r.json.data.batch.counts.total, 0);
    const id = r.json.data.batch.id;
    assert.equal((await ContentBatchItem.count({ where: { batchId: id } })), 0, 'nothing planned yet: the request did not wait for it');
    open(); await batches.idle();
    const g = (await get(ws, id)).json.data.batch;
    assert.equal(g.status, 'ready'); assert.deepEqual({ t: g.counts.total, r: g.counts.ready, f: g.counts.failed, q: g.counts.queued + g.counts.generating }, { t: 3, r: 3, f: 0, q: 0 });
    assert.ok(g.items.every((i) => i.status === 'ready' && i.hook && i.captions.length === 1));
    assert.ok(!('runnerToken' in g) && !('runnerUntil' in g), 'the worker lease is internal, not shown');
  });

  test('each post is charged on its own, when it is made: the batch price per post, no more', async () => {
    const ws = await workspace(); const price = await PRICE();
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    const holds = await itemHolds(ws);
    assert.equal(holds.length, 3); assert.ok(holds.every((x) => x.status === 'committed' && Number(x.amount) === price));
    assert.ok(id);
  });

  test('a second batch cannot start while one is still generating', async () => {
    const ws = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    assert.equal((await post(ws)).status, 201);
    const again = await post(ws); assert.equal(again.status, 409); assert.equal(again.json.error.code, 'BATCH_IN_PROGRESS');
    open(); await batches.idle();
    assert.equal((await post(ws)).status, 201);
  });

  test('several requests at the same moment: exactly one batch is made, the others are refused (the check and the insert are one step)', async () => {
    const ws = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    const rs = await Promise.all([post(ws), post(ws), post(ws), post(ws), post(ws)]); open(); await batches.idle();
    const ok = rs.filter((r) => r.status === 201); const no = rs.filter((r) => r.status === 409);
    assert.equal(ok.length, 1, rs.map((r) => r.status).join(',')); assert.equal(no.length, 4); assert.ok(no.every((r) => r.json.error.code === 'BATCH_IN_PROGRESS'));
    assert.equal(await ContentBatch.count({ where: { organizationId: ws.org } }), 1, 'one row, not two');
    assert.equal(await ContentBatch.count({ where: { organizationId: ws.org } }), 1);
  });
  test('the same, straight at the service (no web layer in between to take turns)', async () => {
    const ws = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    const rs = await Promise.allSettled(Array.from({ length: 8 }, () => batches.generateBatch(ws.org, ws.owner.id, { count: 2, startDate: '2026-11-01' })));
    open(); await batches.idle(); // first, so a failing check below cannot leave workers waiting
    assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 1, rs.map((r) => r.status === 'fulfilled' ? 'ok' : r.reason.code).join(','));
    assert.ok(rs.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'BATCH_IN_PROGRESS'));
    assert.equal(await ContentBatch.count({ where: { organizationId: ws.org } }), 1);
  });
  test('the lock is per business: another workspace is not held up, and a finished batch frees the way', async () => {
    const a = await workspace(); const b = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    const [ra, rb] = await Promise.all([post(a), post(b)]); assert.equal(ra.status, 201); assert.equal(rb.status, 201);
    open(); await batches.idle();
    assert.equal((await post(a)).status, 201);
  });

  test('not enough credits for the whole batch: refused before anything is created', async () => {
    const ws = await workspace({ balance: 20 }); const price = await PRICE();
    const r = await post(ws, { count: 5, startDate: '2026-11-01' });
    assert.equal(r.status, 402); assert.equal(r.json.error.code, 'INSUFFICIENT_CREDITS');
    assert.ok(20 < price * 5);
    assert.equal(await ContentBatch.count({ where: { organizationId: ws.org } }), 0);
  });

  test('credits off: no holds are taken and the batch still completes', async () => {
    const ws = await workspace({ balance: 0, mode: 'off' });
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    assert.equal((await get(ws, id)).json.data.batch.status, 'ready'); assert.equal((await itemHolds(ws)).length, 0);
  });

  test('a viewer cannot start a batch or retry a post; a non-member sees nothing', async () => {
    const ws = await workspace(); const viewer = await ws.withRole('viewer'); const stranger = (await h.makeWorkspace()).owner;
    assert.equal((await post(ws, undefined, viewer.token)).status, 403);
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    assert.equal((await get(ws, id, stranger.token)).status, 404);
    const item = await ContentBatchItem.findOne({ where: { batchId: id } });
    assert.equal((await api.call('POST', `/organizations/${ws.org}/content-batch-items/${item.id}/retry`, { token: viewer.token })).status, 403);
  });
});

describe('the batch status follows its posts', () => {
  test('one post fails: the batch is partial, the counts say so, and the failed post gave its credits back', async () => {
    const ws = await workspace(); const price = await PRICE(); const before = (await credits.balance(ws.org)).balance;
    plan = ((orig) => (n) => orig(n).map((e, i) => (i === 1 ? { ...e, topic: `FAILME ${e.topic}` } : e)))(plan); failTopics = ['FAILME'];
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    const g = (await get(ws, id)).json.data.batch;
    assert.equal(g.status, 'partial'); assert.equal(g.counts.failed, 1); assert.equal(g.counts.ready, 2);
    const bad = g.items.find((i) => i.status === 'failed'); assert.match(bad.errorMessage, /Could not generate captions/);
    const holds = await itemHolds(ws); assert.deepEqual(holds.map((x) => x.status).sort(), ['committed', 'committed', 'released']);
    const videoSpend = (await CreditHold.findAll({ where: { organizationId: ws.org, actionKey: 'content_item_video' } })).reduce((n, x) => n + (['committed', 'held'].includes(x.status) ? Number(x.amount) : 0), 0);
    assert.equal((await credits.balance(ws.org)).balance, before - 2 * price - videoSpend, 'only the two posts that were made are paid for');
    // the list shows the same
    const list = (await api.call('GET', `/organizations/${ws.org}/content-batches`, { token: ws.owner.token })).json.data.batches;
    assert.equal(list[0].status, 'partial'); assert.equal(list[0].counts.failed, 1);
  });

  test('every post fails: the batch is failed', async () => {
    const ws = await workspace(); failTopics = ['Topic '];
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    const g = (await get(ws, id)).json.data.batch; assert.equal(g.status, 'failed'); assert.equal(g.counts.failed, 3);
    assert.ok((await itemHolds(ws)).every((x) => x.status === 'released'));
  });

  test('the plan fails: the batch is failed with the reason, nothing was made and nothing is charged', async () => {
    const ws = await workspace(); const before = (await credits.balance(ws.org)).balance;
    stub(calendarGeneration, 'generateCalendarEntries', async () => { throw new Error('planner unavailable'); });
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    const g = (await get(ws, id)).json.data.batch; assert.equal(g.status, 'failed'); assert.match(g.errorMessage, /planner unavailable/); assert.equal(g.counts.total, 0);
    assert.equal((await credits.balance(ws.org)).balance, before); assert.equal((await itemHolds(ws)).length, 0);
  });

  test('posts that need a look are counted separately', async () => {
    const ws = await workspace(); metricScore = 2;
    const id = (await post(ws, { count: 2, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    const g = (await get(ws, id)).json.data.batch; assert.equal(g.counts.total, 2); assert.ok(g.counts.needsReview >= 1, JSON.stringify(g.counts));
  });

  test('the status rule', () => {
    const c = (o) => ({ total: 4, queued: 0, generating: 0, ready: 0, failed: 0, needsReview: 0, ...o });
    assert.equal(batches.statusFromCounts(c({ ready: 4 })), 'ready');
    assert.equal(batches.statusFromCounts(c({ ready: 3, failed: 1 })), 'partial');
    assert.equal(batches.statusFromCounts(c({ failed: 4 })), 'failed');
    assert.equal(batches.statusFromCounts(c({ ready: 2, queued: 1, failed: 1 })), 'generating');
    assert.equal(batches.statusFromCounts(c({ total: 0 })), 'failed');
  });

  test('scheduling a batch that is still generating is refused', async () => {
    const ws = await workspace(); let open; planGate = new Promise((r) => { open = r; });
    const id = (await post(ws)).json.data.batch.id;
    const r = await api.call('POST', `/organizations/${ws.org}/content-batches/${id}/auto-schedule`, { token: ws.owner.token, body: { accountsByPlatform: {} } });
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'BATCH_NOT_FINISHED');
    open(); await batches.idle();
  });
});

describe('each post can be tried again on its own', () => {
  test('a failed post is retried: made, charged once, and the batch becomes ready', async () => {
    const ws = await workspace(); const price = await PRICE();
    plan = ((orig) => (n) => orig(n).map((e, i) => (i === 0 ? { ...e, topic: `FAILME ${e.topic}` } : e)))(plan); failTopics = ['FAILME'];
    const id = (await post(ws, { count: 2, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    assert.equal((await get(ws, id)).json.data.batch.status, 'partial');
    const bad = await ContentBatchItem.findOne({ where: { batchId: id, status: 'failed' } });
    failTopics = [];
    const r = await api.call('POST', `/organizations/${ws.org}/content-batch-items/${bad.id}/retry`, { token: ws.owner.token });
    assert.equal(r.status, 200); assert.equal(r.json.data.item.status, 'queued');
    await batches.idle();
    const g = (await get(ws, id)).json.data.batch; assert.equal(g.status, 'ready'); assert.equal(g.counts.ready, 2);
    const holds = await itemHolds(ws); assert.deepEqual(holds.map((x) => x.status).sort(), ['committed', 'committed', 'released']);
    assert.equal((await ContentBatchItem.findByPk(bad.id)).attempts, 2);
    assert.ok(price);
  });

  test('only a failed post can be retried; one that is not found is a 404', async () => {
    const ws = await workspace(); const id = (await post(ws, { count: 1, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    const ok = await ContentBatchItem.findOne({ where: { batchId: id } });
    const r = await api.call('POST', `/organizations/${ws.org}/content-batch-items/${ok.id}/retry`, { token: ws.owner.token });
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'NOT_FAILED');
    assert.equal((await api.call('POST', `/organizations/${ws.org}/content-batch-items/9999999/retry`, { token: ws.owner.token })).status, 404);
  });

  test('a retry without enough credits is refused, and the post stays failed', async () => {
    const ws = await workspace({ balance: 1000 }); failTopics = ['Topic '];
    const id = (await post(ws, { count: 1, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    const bad = await ContentBatchItem.findOne({ where: { batchId: id } });
    const have = (await credits.balance(ws.org)).balance; await credits.debit({ organizationId: ws.org, amount: have, idempotencyKey: `empty:${ws.org}` });
    const r = await api.call('POST', `/organizations/${ws.org}/content-batch-items/${bad.id}/retry`, { token: ws.owner.token });
    assert.equal(r.status, 402); assert.equal((await ContentBatchItem.findByPk(bad.id)).status, 'failed');
  });

  test('credits run out part-way: the posts that cannot be paid for fail with a clear reason, and are made after a top-up', async () => {
    const ws = await workspace(); const price = await PRICE();
    stub(calendarGeneration, 'generateCalendarEntries', async (org, user, start_, n) => { // someone else spends the credits while the plan is being made: one post's worth is left
      const have = (await credits.balance(ws.org)).balance; await credits.debit({ organizationId: ws.org, amount: have - price, idempotencyKey: `spend:${ws.org}` }); return plan(n);
    });
    const id = (await post(ws)).json.data.batch.id; await batches.idle();
    const g = (await get(ws, id)).json.data.batch;
    assert.equal(g.status, 'partial'); assert.equal(g.counts.ready, 1); assert.equal(g.counts.failed, 2);
    assert.ok(g.items.filter((i) => i.status === 'failed').every((i) => /Not enough credits to make this post/.test(i.errorMessage)));
    await credits.grant({ organizationId: ws.org, source: 'topup', amount: 500, idempotencyKey: `topup2:${ws.org}` });
    for (const it of g.items.filter((i) => i.status === 'failed')) assert.equal((await api.call('POST', `/organizations/${ws.org}/content-batch-items/${it.id}/retry`, { token: ws.owner.token })).status, 200);
    await batches.idle();
    assert.equal((await get(ws, id)).json.data.batch.status, 'ready');
  });

  test('a post that is waiting or being written cannot be regenerated by a second hand', async () => {
    const ws = await workspace(); const id = (await post(ws, { count: 1, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    const item = await ContentBatchItem.findOne({ where: { batchId: id } }); await item.update({ status: 'queued' });
    const r = await api.call('POST', `/organizations/${ws.org}/content-batch-items/${item.id}/regenerate-hook`, { token: ws.owner.token });
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'ITEM_BUSY');
  });
});

describe('a worker that dies does not lose the batch', () => {
  const orphan = async (ws, { done = 1, waiting = 2, midway = 0, midwayAttempts = 1 } = {}) => {
    const b = await ContentBatch.create({ organizationId: ws.org, createdByUserId: ws.owner.id, requestedCount: done + waiting + midway, platforms: ['instagram'], startDate: '2026-11-01', status: 'generating', runnerToken: 'dead', runnerUntil: new Date(Date.now() - 60000) });
    const mk = async (status, extra = {}) => {
      const e = await h.models.CalendarEntry.create({ organizationId: ws.org, scheduledDate: '2026-11-01', pillarName: 'Education', platform: 'instagram', format: 'reel', topic: `Topic ${h.unique()}`, objective: 'authority', hook: 'Hook', cta: 'Shop', contentConcept: 'Concept', hashtags: ['#a'], bestTime: '09:00', source: 'ai_generated' });
      return ContentBatchItem.create({ batchId: b.id, organizationId: ws.org, calendarEntryId: e.id, status, ...extra });
    };
    for (let i = 0; i < done; i++) await mk('ready');
    for (let i = 0; i < waiting; i++) await mk('queued');
    const stuck = [];
    for (let i = 0; i < midway; i++) stuck.push(await mk('generating', { attempts: midwayAttempts, claimedUntil: new Date(Date.now() - 60000) }));
    return { b, stuck };
  };

  test('the scheduler picks up a batch whose worker lost its lease: waiting posts and the post that was half-way are made; finished posts are not made again', async () => {
    const ws = await workspace(); const { b, stuck } = await orphan(ws, { done: 1, waiting: 2, midway: 1 });
    assert.equal(await batches.recoverBatches({ organizationId: ws.org }), 1); await batches.idle();
    const g = (await get(ws, b.id)).json.data.batch; assert.equal(g.status, 'ready'); assert.equal(g.counts.ready, 4);
    assert.equal((await itemHolds(ws)).length, 3, 'the post that was already finished is not charged again');
    assert.equal((await ContentBatchItem.findByPk(stuck[0].id)).attempts, 2);
  });

  test('a post that keeps being interrupted is stopped after 3 tries, not looped forever', async () => {
    const ws = await workspace(); const { b, stuck } = await orphan(ws, { done: 0, waiting: 0, midway: 1, midwayAttempts: 3 });
    await batches.recoverBatches({ organizationId: ws.org }); await batches.idle();
    const item = await ContentBatchItem.findByPk(stuck[0].id); assert.equal(item.status, 'failed'); assert.match(item.errorMessage, /Try again/);
    assert.equal((await get(ws, b.id)).json.data.batch.status, 'failed');
  });

  test('a batch whose worker is still alive is left alone, and only one worker runs a batch at a time', async () => {
    const ws = await workspace(); const { b } = await orphan(ws, { done: 0, waiting: 2 });
    await b.update({ runnerToken: 'alive', runnerUntil: new Date(Date.now() + 120000) });
    assert.equal(await batches.recoverBatches({ organizationId: ws.org }), 0);
    assert.deepEqual(await batches.runBatch(b.id), { skipped: true });
    assert.equal(await ContentBatchItem.count({ where: { batchId: b.id, status: 'queued' } }), 2);
  });

  test('two workers started together make each post once', async () => {
    const ws = await workspace(); const { b } = await orphan(ws, { done: 0, waiting: 3 });
    await Promise.all([batches.startInBackground(b.id), batches.startInBackground(b.id)]);
    assert.equal((await itemHolds(ws)).length, 3); assert.equal((await ContentBatch.findByPk(b.id)).status, 'ready');
  });

  test('the worker lease is released when it finishes', async () => {
    const ws = await workspace(); const id = (await post(ws, { count: 1, startDate: '2026-11-01' })).json.data.batch.id; await batches.idle();
    const b = await ContentBatch.findByPk(id); assert.equal(b.runnerToken, null); assert.equal(b.runnerUntil, null);
  });
});
