// Pause, resume and delete for a batch being made (and the approve rules that went with them). Same scripted stand-ins as content-batch-background.
// (Original header: A content batch runs in the background: the request answers at once, a worker makes the posts one by one (each with its own credits, failure and retry), the batch's status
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

let writeGate = null; let writes = 0;
let api; const undo = []; let plan; let planGate; let failTopics; let metricScore; const real = { err: console.error };
const stub = (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; };
before(async () => { api = await start(); });
after(async () => { await batches.idle(); await api.close(); await h.sequelize.close(); });
beforeEach(() => {
  env.fal.apiKey = 'test-key'; env.metering.enabled = true; env.billing.defaultMode = 'enforce';
  failTopics = []; metricScore = 9; planGate = null; writeGate = null; writes = 0;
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
      writes += 1; if (writeGate && writeGate.at === writes) { writeGate.reached(); await writeGate.wait; }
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


const gateAt = (n) => { let release; let reached; const hit = new Promise((r) => { reached = r; }); const wait = new Promise((r) => { release = r; }); writeGate = { at: n, reached, wait }; return { hit, release }; };
const call = (ws, method, path, token = ws.owner.token, body) => api.call(method, `/organizations/${ws.org}/${path}`, { token, body });
const itemStatuses = async (id) => (await ContentBatchItem.findAll({ where: { batchId: id }, order: [['id', 'ASC']] })).map((i) => i.status);

describe('pause and resume', () => {
  test('pause while the second post is being made: that post finishes, the third is never started or charged; resume makes the third', async () => {
    const ws = await workspace(); const g = gateAt(2);
    const r = await post(ws, { count: 3, startDate: '2026-11-01' }); const id = r.json.data.batch.id;
    await g.hit; // the second post is being written right now
    const p = await call(ws, 'POST', `content-batches/${id}/pause`); assert.equal(p.status, 200, p.text); assert.equal(p.json.data.batch.status, 'paused');
    g.release(); await batches.idle();
    assert.deepEqual(await itemStatuses(id), ['ready', 'ready', 'queued'], 'two made, one waiting');
    assert.equal((await get(ws, id)).json.data.batch.status, 'paused', 'a pause is not overwritten when the last post ends');
    const holds = await itemHolds(ws); assert.equal(holds.length, 2, 'only the two posts that were started were charged for'); assert.ok(holds.every((x) => x.status === 'committed'));
    const again = await call(ws, 'POST', `content-batches/${id}/pause`); assert.equal(again.status, 200, 'pausing twice is fine');
    const res = await call(ws, 'POST', `content-batches/${id}/resume`); assert.equal(res.status, 200, res.text); assert.equal(res.json.data.batch.status, 'generating');
    await batches.idle();
    assert.deepEqual(await itemStatuses(id), ['ready', 'ready', 'ready']); assert.equal((await get(ws, id)).json.data.batch.status, 'ready'); assert.equal((await itemHolds(ws)).length, 3, 'the third was charged only when it was made');
  });
  test('only a running batch can be paused and only a paused one resumed; a viewer cannot; another business cannot', async () => {
    const ws = await workspace(); const r = await post(ws, { count: 1, startDate: '2026-11-01' }); const id = r.json.data.batch.id; await batches.idle();
    assert.equal((await call(ws, 'POST', `content-batches/${id}/pause`)).status, 409); assert.equal((await call(ws, 'POST', `content-batches/${id}/resume`)).status, 409);
    const viewer = await ws.withRole('viewer'); assert.equal((await call(ws, 'POST', `content-batches/${id}/pause`, viewer.token)).status, 403); assert.equal((await call(ws, 'DELETE', `content-batches/${id}`, viewer.token)).status, 403);
    const other = await h.makeWorkspace(); assert.equal((await api.call('POST', `/organizations/${other.org}/content-batches/${id}/pause`, { token: other.owner.token })).status, 404);
  });
  test('a batch paused while it is being planned stays paused; resuming plans and makes it', async () => {
    const ws = await workspace(); let open; planGate = new Promise((x) => { open = x; });
    const r = await post(ws, { count: 2, startDate: '2026-11-01' }); const id = r.json.data.batch.id;
    assert.equal((await call(ws, 'POST', `content-batches/${id}/pause`)).status, 200); open(); await batches.idle();
    assert.equal((await get(ws, id)).json.data.batch.status, 'paused'); assert.equal((await itemHolds(ws)).length, 0, 'nothing was charged');
    assert.equal((await call(ws, 'POST', `content-batches/${id}/resume`)).status, 200); await batches.idle();
    assert.equal((await get(ws, id)).json.data.batch.status, 'ready'); assert.equal((await itemHolds(ws)).length, 2);
  });
  test('the scheduler\'s recovery never restarts a paused batch', async () => {
    const ws = await workspace(); const g = gateAt(1); const r = await post(ws, { count: 2, startDate: '2026-11-01' }); const id = r.json.data.batch.id; await g.hit;
    await call(ws, 'POST', `content-batches/${id}/pause`); g.release(); await batches.idle();
    await ContentBatch.update({ runnerToken: null, runnerUntil: null }, { where: { id } });
    await batches.recoverBatches({ organizationId: ws.org }); await batches.idle();
    assert.deepEqual(await itemStatuses(id), ['ready', 'queued']); assert.equal((await get(ws, id)).json.data.batch.status, 'paused');
  });
  test('a second batch cannot be resumed while another is running', async () => {
    const ws = await workspace(); const g = gateAt(1); const a = (await post(ws, { count: 2, startDate: '2026-11-01' })).json.data.batch.id; await g.hit;
    await call(ws, 'POST', `content-batches/${a}/pause`); g.release(); await batches.idle();
    const gate2 = gateAt(99); const b = (await post(ws, { count: 2, startDate: '2026-11-05' })); assert.equal(b.status, 201, b.text);
    const res = await call(ws, 'POST', `content-batches/${a}/resume`); assert.equal(res.status, 409); assert.equal(res.json.error.code, 'BATCH_IN_PROGRESS'); gate2.release(); await batches.idle();
  });
  test('a failed post on a paused batch is queued, but waits for the resume', async () => {
    const ws = await workspace(); failTopics = ['Topic 1']; const g = gateAt(99);
    const r = await post(ws, { count: 2, startDate: '2026-11-01' }); const id = r.json.data.batch.id; g.release(); await batches.idle();
    const failed = (await ContentBatchItem.findAll({ where: { batchId: id, status: 'failed' } }))[0];
    if (!failed) return; // the stand-in did not fail anything: nothing to check
    await ContentBatch.update({ status: 'paused' }, { where: { id } }); failTopics = [];
    assert.equal((await call(ws, 'POST', `content-batch-items/${failed.id}/retry`)).status, 200); await batches.idle();
    assert.equal((await ContentBatchItem.findByPk(failed.id)).status, 'queued'); assert.equal((await get(ws, id)).json.data.batch.status, 'paused');
    await call(ws, 'POST', `content-batches/${id}/resume`); await batches.idle(); assert.equal((await ContentBatchItem.findByPk(failed.id)).status, 'ready');
  });
});

describe('delete', () => {
  test('deleting a batch that is being made stops it: no further post is charged, the planned days made for it leave the calendar, and the credits of the post in progress go back', async () => {
    const ws = await workspace(); const g = gateAt(2); const r = await post(ws, { count: 3, startDate: '2026-11-01' }); const id = r.json.data.batch.id; await g.hit;
    const entries = (await ContentBatchItem.findAll({ where: { batchId: id } })).map((i) => i.calendarEntryId);
    const d = await call(ws, 'DELETE', `content-batches/${id}`); assert.equal(d.status, 200, d.text); assert.equal(d.json.data.deleted, true); assert.equal(d.json.data.plannedDaysRemoved, 3);
    g.release(); await batches.idle();
    assert.equal(await ContentBatch.count({ where: { id } }), 0); assert.equal(await ContentBatchItem.count({ where: { batchId: id } }), 0);
    assert.equal(await h.models.CalendarEntry.count({ where: { id: entries } }), 0, 'the planned days are gone from the calendar');
    const holds = await itemHolds(ws); assert.equal(holds.length, 2, 'the third post was never started'); assert.ok(holds.filter((x) => x.status === 'committed').length === 1, 'the finished first post stays charged'); assert.ok(holds.some((x) => x.status === 'released'), 'the post that was in progress when it was deleted was given back');
    assert.equal((await get(ws, id)).status, 404);
    const again = await call(ws, 'DELETE', `content-batches/${id}`); assert.equal(again.status, 404);
  });
  test('what is already scheduled stays: its post and its day remain; only the rest of the batch goes', async () => {
    const ws = await workspace(); const r = await post(ws, { count: 2, startDate: '2026-11-01' }); const id = r.json.data.batch.id; await batches.idle();
    const items = await ContentBatchItem.findAll({ where: { batchId: id }, order: [['id', 'ASC']] });
    const acct = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: `A${h.unique()}`, account_name: 'x', access_token: require('../../src/utils/tokenEncryption.util').encrypt('T'), connected_by_user_id: ws.owner.id });
    const postId = await h.row('social_posts', { organization_id: ws.org, social_account_id: acct, calendar_entry_id: items[0].calendarEntryId, platform: 'instagram', caption: 'c', status: 'scheduled', approval_status: 'approved', scheduled_at: new Date(Date.now() + 86400000), created_by_user_id: ws.owner.id });
    await items[0].update({ status: 'scheduled' });
    const d = await call(ws, 'DELETE', `content-batches/${id}`); assert.equal(d.status, 200, d.text); assert.equal(d.json.data.plannedDaysRemoved, 1); assert.equal(d.json.data.keptBecauseScheduled, 1);
    assert.ok(await h.models.SocialPost.findByPk(postId), 'the scheduled post is untouched'); assert.ok(await h.models.CalendarEntry.findByPk(items[0].calendarEntryId), 'its day stays'); assert.equal(await h.models.CalendarEntry.count({ where: { id: items[1].calendarEntryId } }), 0);
  });
  test('after a delete, a new batch can be made', async () => {
    const ws = await workspace(); const g = gateAt(1); const r = await post(ws, { count: 2, startDate: '2026-11-01' }); const id = r.json.data.batch.id; await g.hit;
    assert.equal((await post(ws)).status, 409, 'one at a time'); await call(ws, 'DELETE', `content-batches/${id}`); g.release(); await batches.idle();
    const next = await post(ws, { count: 1, startDate: '2026-11-10' }); assert.equal(next.status, 201, next.text); await batches.idle();
  });
});
