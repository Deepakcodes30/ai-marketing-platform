// How many requests really leave for the AI provider when a person clicks once. The providers' own clients are replaced (the very last step before the network), so every retry,
// quality check, improvement and candidate is counted; requests come in through the real routes. If a change makes a click more expensive, a test here fails.
process.env.AI_PROVIDER = 'gemini';
const h = require('../helpers/db');
const { test, describe, before, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const env = require('../../src/config/env');
const text = require('../../src/services/ai/gemini.provider').client.models;
const image = require('../../src/services/image/gemini.provider').client.models;
const { fakeStorage, restoreStorage } = require('../helpers/storage');
const R = require('../../src/services/qualityJudge/rubrics');
const batches = require('../../src/services/contentBatch.service');
const { start } = require('../helpers/http');
const real = { text: text.generateContent, image: image.generateContent, get: axios.get, err: console.error, quality: { ...env.quality } };
let api; let png; let calls; let judge; let bad; let delay; let entries;

const KINDS = [
  ['judge', /senior marketing editor scoring/], ['carousel judge', /reviewing a finished Instagram carousel/], ['picture check', /strict quality reviewer/], ['hooks', /attention-grabbing hooks/], ['captions', /social media copywriter/],
  ['hook rewrite', /rewriting ONE weak hook/], ['ad copy', /advertising copywriter/], ['calendar', /content calendar planner/], ['repeat check', /checking new social content for repetition/], ['brief', /art director writing a creative brief/],
  ['video plan', /deciding how to produce one piece/], ['reply', /drafting a reply/], ['product choice', /deciding which ONE real product/],
];
const metrics = (keys, score) => ({ metrics: Object.fromEntries(keys.map((k) => [k, { score, reason: `why ${k}`, fix: `fix ${k}` }])), generic: { score: 1, reason: 'fine' }, repeats: [] });
const slide = (role, layout, i) => ({ role, layout, headline: `Headline number ${i}`, body: `A short body for frame ${i}.`, visual: `Scene ${i}: a different place ${i}`, transition: 'swipe_cue' });
const PLAN = { concept: 'A bag for every commute', format: 'story', visualTheme: 'morning light', archetype: 'product_led', designSystem: { primaryColor: '#B00020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: [slide('hook', 'photo_full', 1), slide('problem', 'photo_full', 2), slide('solution', 'photo_split', 3), slide('example', 'closeup', 4), slide('cta', 'photo_full', 5)] };
const BRIEF = { concept: 'Balance beats capacity', storyArc: 'burden, relief, proof', hook: 'It is the balance', visualDirection: { scene: 'The backpack on a trolley in a bright airport', textZone: { position: 'left', sizePercent: 35 }, style: 'editorial', composition: 'product right', lighting: 'natural', background: 'muted', camera: 'waist height', visualMotif: 'line', texture: 'matte', graphicElements: [] }, typography: { headlineStyle: 'bold sans', bodyStyle: 'light sans', alignment: 'left' } };
const answers = {
  judge: () => metrics(Object.keys(R.CONTENT_METRICS), judge()), 'carousel judge': () => metrics(Object.keys(R.CREATIVE_METRICS), judge()), 'picture check': () => (judge() >= 8 ? { issues: [], score: 5 } : { issues: ['product_altered'], score: 2 }),
  hooks: () => ({ hooks: [{ type: 'question', text: 'Is your laptop really safe?' }] }), captions: () => ({ captions: [{ platform: 'instagram', text: 'The Roam Backpack keeps your laptop dry.', hashtags: ['#travel'] }] }), 'hook rewrite': () => ({ hook: 'Wet laptop, again?' }),
  'ad copy': () => ({ variations: [{ primaryText: 'A bag that keeps your laptop dry.', headline: 'Stay dry', description: 'D', cta: 'Shop now' }] }), calendar: () => ({ entries }), 'repeat check': () => ({ matches: [] }), brief: () => BRIEF,
  'video plan': () => ({ isVideoFormat: false, videoStyle: null, audioSuggestion: 'calm', bestProductName: null }), 'product choice': () => ({ bestProductName: 'Roam Backpack' }), reply: () => ({ suggestedReply: 'Thanks!', reply: 'Thanks!' }), carousel: () => PLAN,
};
const batch = async (ws) => { const r = await ws.post('/content-batches', { count: 1, platforms: ['instagram'], startDate: entries[0].date }); assert.ok(r.status < 300, r.text); await batches.idle(); const b = await h.models.ContentBatch.findByPk(r.json.data.batch.id); assert.equal(b.status, 'ready', `${b.status} ${b.errorMessage}`); };
const count = () => { const out = {}; for (const c of calls) out[c] = (out[c] || 0) + 1; return out; };

before(async () => {
  api = await start(); // the picture: a calm dark side for the words and something bright on the other (a plain colour counts as a blank picture and is made again)
  const product = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#d9c9a0' } }).png().toBuffer();
  png = await sharp({ create: { width: 1080, height: 1080, channels: 3, background: '#20242c' } }).composite([{ input: product, left: 640, top: 380 }]).png().toBuffer();
});
beforeEach(() => {
  calls = []; judge = () => 9; bad = () => false; delay = 0; console.error = () => {};
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  entries = [{ date: day(1), platform: 'instagram', format: 'image', topic: 'Rain on the commute', pillar: 'Education', objective: 'awareness', hook: 'Rain at 8am?', cta: 'See the bag', contentConcept: 'A dry laptop after a wet ride', hashtags: [], bestTime: '9am' }];
  text.generateContent = async ({ config }) => {
    const system = String(config.systemInstruction || '');
    const kind = (KINDS.find(([, re]) => re.test(system)) || ['carousel'])[0];
    calls.push(kind);
    if (delay) await new Promise((r) => { setTimeout(r, delay); });
    const reply = bad(kind, calls.filter((c) => c === kind).length) ? 'sorry, I cannot do that' : JSON.stringify(answers[kind]());
    return { text: reply, candidates: [{ finishReason: 'STOP' }], usageMetadata: {} };
  };
  image.generateContent = async () => { calls.push('PICTURE'); return { candidates: [{ content: { parts: [{ inlineData: { data: png.toString('base64') } }] } }] }; };
  axios.get = async () => ({ data: png, headers: { 'content-type': 'image/png' } });
  let n = 0; fakeStorage(async (b, { folder, filename }) => { n += 1; return { url: `https://files.example.test/${folder}/${n}-${filename}` }; });
});
afterEach(() => { text.generateContent = real.text; image.generateContent = real.image; axios.get = real.get; console.error = real.err; Object.assign(env.quality, real.quality); restoreStorage(); });
after(async () => { await api.close(); await h.sequelize.close(); });

const shop = async () => {
  const ws = await h.makeWorkspace({ description: 'Travel gear for frequent flyers.' });
  await h.models.Product.create({ organizationId: ws.org, name: 'Roam Backpack', category: 'bags', images: ['https://img.example.test/bag.png'] });
  await h.models.ContentPillar.create({ organizationId: ws.org, name: 'Education', objective: 'teach' });
  ws.post = async (p, body, status) => { calls = []; const r = await api.call('POST', `/organizations/${ws.org}${p}`, { token: ws.owner.token, body }); if (status) assert.equal(r.status, status, r.text); return r; };
  return ws;
};
const weak = () => { judge = () => 4; };

describe('one click, when the first result is good', () => {
  test('writing', async () => {
    const ws = await shop();
    await ws.post('/hooks/generate', { topic: 'Spring travel' }, 200); assert.deepEqual(count(), { hooks: 1 });
    await ws.post('/captions/generate', { topic: 'Spring travel', platforms: ['instagram'] }, 200); assert.deepEqual(count(), { captions: 1, judge: 1 });
    await ws.post('/ad-copies/generate', { topic: 'Spring travel' }, 200); assert.deepEqual(count(), { 'ad copy': 1 });
  });
  test('pictures: three candidates to choose from, or one when one is asked for', async () => {
    const ws = await shop(); const body = { creativeType: 'social_post', prompt: 'The bag in the rain', productName: 'Roam Backpack' };
    await ws.post('/creatives/generate', body, 201); assert.deepEqual(count(), { PICTURE: 3, 'picture check': 3 });
    const made = await ws.post('/creatives/generate', { ...body, candidates: '1' }, 201); assert.deepEqual(count(), { PICTURE: 1, 'picture check': 1 });
    await ws.post(`/creatives/${made.json.data.creatives[0].id}/regenerate`, {}, 200); assert.deepEqual(count(), { PICTURE: 1, 'picture check': 1 });
  });
  test('a five-slide carousel with its own picture per slide', async () => {
    const ws = await shop(); const r = await ws.post('/carousels/generate', { topic: 'Commuting dry', productName: 'Roam Backpack', archetype: 'product_led' });
    assert.ok(r.status < 300, r.text); assert.equal(r.json.data.carousel.status, 'completed', r.text);
    assert.deepEqual(count(), { carousel: 1, judge: 1, PICTURE: 5, 'carousel judge': 1, 'picture check': 5 });
  });
  test('a one-post batch', async () => {
    const ws = await shop(); await batch(ws);
    assert.deepEqual(count(), { calendar: 1, captions: 1, judge: 1, 'video plan': 1, brief: 1, PICTURE: 1, 'picture check': 1 });
  });
});

describe('the most one click can cost, when nothing is good enough', () => {
  test('writing: three rounds, never more', async () => {
    const ws = await shop(); weak();
    await ws.post('/captions/generate', { topic: 'Spring travel', platforms: ['instagram'] }, 200); assert.deepEqual(count(), { captions: 3, judge: 3 });
  });
  test('a batch post: three rounds of writing, three of the picture', async () => {
    const ws = await shop(); weak(); await batch(ws);
    assert.deepEqual(count(), { calendar: 1, captions: 3, judge: 3, 'hook rewrite': 2, 'video plan': 1, brief: 1, PICTURE: 3, 'picture check': 3 });
  });
  test('a carousel: three rounds of text, one picture per slide', async () => {
    const ws = await shop(); weak(); await ws.post('/carousels/generate', { topic: 'Commuting dry', productName: 'Roam Backpack', archetype: 'product_led' });
    assert.deepEqual(count(), { carousel: 3, judge: 3, PICTURE: 5, 'carousel judge': 1, 'picture check': 5 });
  });
  test('QUALITY_MAX_IMPROVE_ROUNDS=0 checks once and never improves', async () => {
    const ws = await shop(); weak(); env.quality.maxImproveRounds = 0;
    await ws.post('/captions/generate', { topic: 'Spring travel', platforms: ['instagram'] }, 200); assert.deepEqual(count(), { captions: 1, judge: 1 });
  });
});

describe('an unreadable answer', () => {
  test('is asked for once more, not four times, also where the feature has its own second try', async () => {
    const ws = await shop(); bad = () => true;
    await ws.post('/hooks/generate', { topic: 'Spring travel' }, 502); assert.deepEqual(count(), { hooks: 2 });
    await ws.post('/carousels/generate', { topic: 'Commuting dry', productName: 'Roam Backpack' }); assert.deepEqual(count(), { carousel: 2 });
    await h.models.Product.create({ organizationId: ws.org, name: 'City Tote', images: ['https://img.example.test/tote.png'] });
    bad = (kind) => kind === 'video plan'; await batch(ws); assert.equal(count()['video plan'], 2);
  });
});

describe('the same request twice at the same moment', () => {
  test('is paid for once: the second is told it is already being made, and asking again afterwards works', async () => {
    const ws = await shop(); delay = 300; calls = [];
    const ask = (body, token = ws.owner.token) => api.call('POST', `/organizations/${ws.org}/hooks/generate`, { token, body });
    const r = await Promise.all([ask({ topic: 'Same' }), ask({ topic: 'Same' }), ask({ topic: 'Same' })]);
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409]); assert.ok(r.filter((x) => x.status === 409).every((x) => x.json.error.code === 'OPERATION_IN_PROGRESS'));
    assert.deepEqual(count(), { hooks: 1 });
    assert.equal((await ask({ topic: 'Same' })).status, 200); calls = [];
    assert.deepEqual((await Promise.all([ask({ topic: 'One' }), ask({ topic: 'Two' })])).map((x) => x.status), [200, 200], 'different requests may run together');
    bad = () => true; assert.equal((await ask({ topic: 'Fails' })).status, 502); bad = () => false; assert.equal((await ask({ topic: 'Fails' })).status, 200, 'a failed one can be tried again at once');
    assert.equal(await h.models.IdempotencyKey.count({ where: { key: { [h.models.Sequelize.Op.like]: 'ai:%' } } }), 0, 'nothing is left behind');
  });
  test('holds when the browser gave up waiting but the work goes on', async () => {
    const ws = await shop(); delay = 600; calls = [];
    const url = `${api.base}/api/v1/organizations/${ws.org}/hooks/generate`; const gone = new AbortController();
    const first = fetch(url, { method: 'POST', signal: gone.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${ws.owner.token}` }, body: JSON.stringify({ topic: 'Left' }) }).catch((e) => e.name);
    setTimeout(() => gone.abort(), 200); assert.equal(await first, 'AbortError');
    assert.equal((await api.call('POST', `/organizations/${ws.org}/hooks/generate`, { token: ws.owner.token, body: { topic: 'Left' } })).status, 409); assert.deepEqual(count(), { hooks: 1 });
  });
});

describe('work nobody asked for', () => {
  const recs = require('../../src/services/anomalyRecommendation.service');
  const inbox = require('../../src/services/inbox.service');
  const { encrypt } = require('../../src/utils/tokenEncryption.util');

  test('an ad problem whose answer cannot be used is asked about again after 2 hours, 8 hours, then once a day; not every half hour', async () => {
    const { CampaignAnomaly, MetaCampaign, AiUsageEvent } = h.models; const ws = await shop(); const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    await CampaignAnomaly.destroy({ where: {} });
    const campaign = await MetaCampaign.create({ organizationId: ws.org, adAccountId: basics.acct, metaCampaignId: `c${h.unique()}`, name: 'Bags', status: 'ACTIVE', effectiveStatus: 'ACTIVE' });
    const anomaly = await CampaignAnomaly.create({ organizationId: ws.org, platform: 'meta', campaignId: campaign.id, type: 'tracking_problem', severity: 'high', explanation: 'No conversions recorded', supportingData: {}, status: 'active', detectedAt: new Date() });
    let good = false; calls = []; env.metering.enabled = true;
    text.generateContent = async () => { calls.push('x'); return { text: JSON.stringify(good ? { recommendationText: 'Check the pixel.', recommendedAction: 'fix_tracking', reason: 'r' } : { recommendationText: 'Dance', recommendedAction: 'dance' }), candidates: [{ finishReason: 'STOP' }], usageMetadata: {} }; };
    const run = async (hoursLater) => {
      const d = (await CampaignAnomaly.findByPk(anomaly.id)).recommendationDetail;
      if (d && d.failed && hoursLater) await CampaignAnomaly.update({ recommendationDetail: { failed: { ...d.failed, at: new Date(new Date(d.failed.at).getTime() - hoursLater * 3600000) } } }, { where: { id: anomaly.id } });
      const had = calls.length; await recs.generateMissingRecommendationsForAll({ platform: 'meta' }); return calls.length - had;
    };
    try {
      assert.equal(await run(0), 1);
      for (let i = 0; i < 48; i += 1) assert.equal(await run(0), 0, 'the runs of a whole day');
      assert.deepEqual([await run(1.9), await run(0.2), await run(7.9), await run(0.2), await run(23), await run(1.1), await run(23), await run(1.1)], [0, 1, 0, 1, 0, 1, 0, 1]);
      await require('../../src/services/metering/aiMeter.service').flush();
      const rows = await AiUsageEvent.findAll({ where: { organizationId: ws.org } }); assert.equal(rows.length, 5, 'recorded against the business'); assert.ok(rows.every((r) => r.source === 'system'));
      const valid = recs.VALID_ACTIONS[0]; good = true; text.generateContent = async () => { calls.push('x'); return { text: JSON.stringify({ recommendationText: 'Do this.', recommendedAction: valid, reason: 'r' }), candidates: [{ finishReason: 'STOP' }], usageMetadata: {} }; };
      await ws.post(`/anomalies/${anomaly.id}/recommend`, {}, 200); assert.equal(calls.length, 1, 'a person may ask at any moment');
    } finally { env.metering.enabled = false; }
  });

  test('what the business wrote itself is stored, and not sent to the AI to be sorted', async () => {
    const ws = await shop(); const account = await h.row('social_accounts', { organization_id: ws.org, platform: 'instagram', platform_account_id: '1789', account_name: 'roam.bags', access_token: encrypt('t'), connected_by_user_id: ws.owner.id, status: 'connected' });
    axios.get = async (url) => ({ data: { data: /media$/.test(url) ? [{ id: 'm1', permalink: 'p' }] : /comments$/.test(url) ? [{ id: 'c1', username: 'customer', text: 'Price?' }, { id: 'c2', username: 'Roam.Bags', text: 'It is 1999' }] : /conversations$/.test(url) ? [{ id: 't1' }] : [{ id: 'd1', from: { id: '55', username: 'ana' }, message: 'Hi' }, { id: 'd2', from: { id: '1789', username: 'roam.bags' }, message: 'Hello Ana' }] } });
    calls = []; text.generateContent = async () => { calls.push('sort'); return { text: '{"classification":"lead","severity":null}', candidates: [{ finishReason: 'STOP' }], usageMetadata: {} }; };
    assert.equal(await inbox.syncAllAccounts(ws.org), 4); assert.equal(calls.length, 2);
    const items = await h.models.InboxItem.findAll({ where: { organizationId: ws.org }, order: [['externalId', 'ASC']] }); assert.deepEqual(items.map((i) => [i.externalId, i.classification]), [['c1', 'lead'], ['c2', null], ['d1', 'lead'], ['d2', null]]);
    await inbox.syncAllAccounts(ws.org); assert.equal(calls.length, 2, 'the next run finds nothing new'); assert.ok(account);
  });

  test('the conversion setup screen gets the same answer without asking again', async () => {
    const setup = require('../../src/services/googleConversionSetup.service'); let asked = 0;
    const candidates = ['1', '2'].map((id) => ({ score: 5, reasons: ['it fits'], action: { id, name: `Buy ${id} ${h.unique()}`, category: 'PURCHASE', primary: true, conversions30: 5 } }));
    const ask = (businessGoal) => setup.recommendConversionAction({ goalType: 'PURCHASE', businessGoal, candidates, businessContextText: 'Bags', generateText: async () => { asked += 1; return '{"actionId":"2","reasoning":"It sells."}'; } });
    const first = await ask('SALES'); assert.deepEqual(await ask('SALES'), first); assert.equal(asked, 1); await ask('LEADS'); assert.equal(asked, 2);
  });
});

describe('the providers’ own libraries', () => {
  const http = require('http');
  const server = (answer) => new Promise((resolve) => { const seen = []; const s = http.createServer((req, res) => { seen.push(`${req.method} ${req.url.split('?')[0]}`); res.statusCode = answer(seen.length); res.setHeader('content-type', 'application/json'); res.end('{"error":{"type":"x","message":"x"},"detail":"x"}'); }); s.listen(0, '127.0.0.1', () => resolve({ seen, url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((r) => { s.close(r); }) })); });
  test('Anthropic: a failed request is not sent again behind our back', async () => {
    const s = await server(() => 529); const { client } = require('../../src/services/ai/anthropic.provider'); const was = client.baseURL; client.baseURL = s.url;
    try { await assert.rejects(() => client.messages.create({ model: 'm', max_tokens: 5, messages: [{ role: 'user', content: 'hi' }] })); assert.equal(s.seen.length, 1); } finally { client.baseURL = was; await s.close(); }
  });
  test('fal.ai: starting a video is not repeated when it is unclear whether it was accepted; a busy answer may be', async () => {
    const { once } = require('../../src/services/videoClip'); const { createFalClient } = require('@fal-ai/client');
    for (const [status, times] of [[504, 1], [502, 1], [429, 2]]) {
      const s = await server((n) => (n === 1 ? status : 400));
      const client = createFalClient({ credentials: 'k', fetch: (u, init) => once(s.url, init) });
      try { await assert.rejects(() => client.queue.submit('bytedance/seedance', { input: { prompt: 'x' } })); assert.equal(s.seen.length, times, `after ${status}`); } finally { await s.close(); }
    }
  });
});

describe('the logs', () => {
  test('a database error is printed without its statement or values', () => {
    const { inspect } = require('util'); const { DatabaseError } = h.models.Sequelize;
    const shown = inspect({ err: new DatabaseError(Object.assign(new Error("Duplicate entry 'ana@example.com' for key 'users.email'"), { code: 'ER_DUP_ENTRY', sql: "INSERT INTO users VALUES ('Ana Secret')", parameters: ['Ana Secret'] })) });
    assert.match(shown, /ER_DUP_ENTRY/); assert.doesNotMatch(shown, /Ana Secret|ana@example/);
  });
  test('no environment prints SQL unless DB_LOG asks for it', () => {
    const config = require('../../src/config/database'); for (const name of ['development', 'staging', 'production', 'test']) assert.equal(config[name].logging, false, name);
  });
});
