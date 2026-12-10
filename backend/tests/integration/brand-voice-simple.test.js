// Brand voice made simple: the platform drafts it, the person picks tones / never-say / sample posts, and results suggest corrections.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const models = require('../../src/models');
const ai = require('../../src/services/ai');
const voiceSvc = require('../../src/services/brandVoice.service');
const { buildContext, formatContextAsText } = require('../../src/services/businessBrain.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const REPLY = {
  tones: ['Warm', 'Witty', 'Not a real tone'], wordsToUse: ['handmade'], wordsToAvoid: ['cheap'], sentenceStyle: 'Short and chatty', emotionalTone: 'Upbeat',
  formattingRules: ['No hashtags in the first line'], alwaysRules: ['Mention care'], neverRules: ['Never promise next-day delivery'],
};
const capture = async (reply, fn) => {
  const real = ai.generateText; const seen = [];
  ai.generateText = async (args) => { seen.push(`${args.system || ''}\n${args.prompt || ''}`); return JSON.stringify(reply); };
  try { await fn(); } finally { ai.generateText = real; }
  return seen.join('\n=====\n');
};
const seedLearning = (org, o) => models.MarketingLearning.create({
  organizationId: org, platform: o.platform || 'organic', source: 'test', dimension: o.dimension, value: o.value, kind: o.kind || 'WORKED',
  dedupeKey: crypto.createHash('sha1').update(`${org}|${o.dimension}|${o.value}|${o.status}`).digest('hex'), claim: o.claim || `${o.value} works`, status: o.status || 'supported',
  firstObservedAt: new Date(), lastObservedAt: new Date(),
});
const putBrand = (ws, body) => srv.call('PUT', `/brand-profile/${ws.org}`, { token: ws.owner.token, body });
const voiceOf = (ws) => models.BrandVoiceProfile.findOne({ where: { organizationId: ws.org } });

describe('1. the platform drafts the voice', () => {
  test('a business with a name and a description gets a draft, free of credits, with only real tones', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Tan & Co', description: 'Handmade leather bags' });
    let out;
    const sent = await capture(REPLY, async () => { out = await voiceSvc.ensureDraftVoice(ws.org, ws.owner.id); });
    assert.equal(out.created, true);
    assert.match(sent, /Tan & Co/);
    const v = await voiceOf(ws);
    assert.equal(v.status, 'draft'); assert.equal(v.source, 'ai');
    assert.deepEqual(v.tones, ['Warm', 'Witty']);
    assert.deepEqual(v.wordsToAvoid, ['cheap']);
  });

  test('nothing is drafted without enough information, and an existing voice is never replaced', async () => {
    const ws = await h.makeWorkspace();
    const sent = await capture(REPLY, async () => {
      assert.equal((await voiceSvc.ensureDraftVoice(ws.org, ws.owner.id)).reason, 'not_enough_info');
      await putBrand(ws, { name: 'Only A Name' });
      assert.equal((await voiceSvc.ensureDraftVoice(ws.org, ws.owner.id)).reason, 'not_enough_info');
    });
    assert.equal(sent, '', 'the AI was never called');
    await putBrand(ws, { name: 'Only A Name', website: 'https://example.com' });
    await models.BrandVoiceProfile.create({ organizationId: ws.org, sentenceStyle: 'Mine', emotionalTone: 'Mine' });
    const sent2 = await capture(REPLY, async () => { assert.equal((await voiceSvc.ensureDraftVoice(ws.org, ws.owner.id)).reason, 'exists'); });
    assert.equal(sent2, '');
    assert.equal((await voiceOf(ws)).sentenceStyle, 'Mine');
  });

  test('two drafts started at once make one voice', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Race Co', mission: 'Fast' });
    let calls = 0;
    const real = ai.generateText;
    ai.generateText = async () => { calls += 1; await new Promise((r) => setTimeout(r, 30)); return JSON.stringify(REPLY); };
    try { await Promise.all([voiceSvc.ensureDraftVoice(ws.org, ws.owner.id), voiceSvc.ensureDraftVoice(ws.org, ws.owner.id)]); } finally { ai.generateText = real; }
    assert.equal(calls, 1);
    assert.equal(await models.BrandVoiceProfile.count({ where: { organizationId: ws.org } }), 1);
  });

  test('the draft already counts as the checklist step being done', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Done Co', description: 'x' });
    await capture(REPLY, () => voiceSvc.ensureDraftVoice(ws.org, ws.owner.id));
    const setup = await srv.call('GET', `/organizations/${ws.org}/brand-setup`, { token: ws.owner.token });
    assert.equal(setup.json.data.items.find((i) => i.key === 'brandVoice').complete, true);
  });

  test('approving the draft with one click keeps everything and marks it approved', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'OK Co', description: 'x' });
    await capture(REPLY, () => voiceSvc.ensureDraftVoice(ws.org, ws.owner.id));
    const res = await srv.call('PUT', `/organizations/${ws.org}/brand-voice`, { token: ws.owner.token, body: { status: 'approved' } });
    assert.equal(res.status, 200);
    const v = await voiceOf(ws);
    assert.equal(v.status, 'approved'); assert.equal(v.source, 'ai'); assert.deepEqual(v.wordsToUse, ['handmade']);
  });

  test('the draft is what every generator is then given', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Brain Co', description: 'x' });
    await capture(REPLY, () => voiceSvc.ensureDraftVoice(ws.org, ws.owner.id));
    const text = formatContextAsText(await buildContext(ws.org));
    assert.match(text, /- Tone: Warm, Witty/);
    assert.match(text, /Short and chatty/);
  });
});

describe('2. the simple inputs', () => {
  test('tones: only the preset list, at most three', async () => {
    const ws = await h.makeWorkspace();
    const put = (tones) => srv.call('PUT', `/organizations/${ws.org}/brand-voice`, { token: ws.owner.token, body: { tones } });
    assert.equal((await put(['Friendly', 'Bold', 'Luxury'])).status, 200);
    assert.equal((await put(['Friendly', 'Bold', 'Luxury', 'Calm'])).status, 422);
    assert.equal((await put(['Grumpy'])).status, 422);
    assert.deepEqual((await voiceOf(ws)).tones, ['Friendly', 'Bold', 'Luxury']);
  });

  test('a person cannot set the origin or the suggestion log themselves', async () => {
    const ws = await h.makeWorkspace();
    await srv.call('PUT', `/organizations/${ws.org}/brand-voice`, { token: ws.owner.token, body: { tones: ['Calm'], source: 'ai', suggestionLog: { applied: [1] } } });
    const v = await voiceOf(ws);
    assert.equal(v.source, 'manual'); assert.equal(v.suggestionLog, null);
  });

  test('sample posts reach the AI, are saved, and shape later writing', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Sample Co', description: 'x' });
    const sent = await capture(REPLY, async () => {
      const res = await srv.call('POST', `/organizations/${ws.org}/brand-voice/generate`, { token: ws.owner.token, body: { voiceSamples: 'Monday mood: coffee first, plans later ☕' } });
      assert.equal(res.status, 200);
    });
    assert.match(sent, /Posts the owner likes/); assert.match(sent, /coffee first, plans later/);
    const v = await voiceOf(ws);
    assert.equal(v.voiceSamples, 'Monday mood: coffee first, plans later ☕'); assert.equal(v.status, 'approved');
    assert.match(formatContextAsText(await buildContext(ws.org)), /coffee first, plans later/);
  });

  test('rewriting the voice never throws away what the person said never to say, or their tones', async () => {
    const ws = await h.makeWorkspace();
    await putBrand(ws, { name: 'Keep Co', description: 'x' });
    await srv.call('PUT', `/organizations/${ws.org}/brand-voice`, { token: ws.owner.token, body: { tones: ['Luxury'], wordsToAvoid: ['discount'], neverRules: ['Never mention competitors'] } });
    await capture(REPLY, () => srv.call('POST', `/organizations/${ws.org}/brand-voice/generate`, { token: ws.owner.token, body: {} }));
    const v = await voiceOf(ws);
    assert.deepEqual(v.wordsToAvoid, ['discount', 'cheap']);
    assert.deepEqual(v.neverRules, ['Never mention competitors', 'Never promise next-day delivery']);
    assert.deepEqual(v.tones, ['Luxury'], 'a tone the person chose stays');
    assert.equal(v.sentenceStyle, 'Short and chatty', 'the AI-written parts are refreshed');
  });
});

describe('3. results correct the voice', () => {
  const makeVoice = async (ws) => { await srv.call('PUT', `/organizations/${ws.org}/brand-voice`, { token: ws.owner.token, body: { alwaysRules: ['Mention care'] } }); };
  const list = async (ws) => (await srv.call('GET', `/organizations/${ws.org}/brand-voice/suggestions`, { token: ws.owner.token })).json.data.suggestions;

  test('only organic learnings that held up, about caption length, hook style or call to action, are offered', async () => {
    const ws = await h.makeWorkspace();
    await makeVoice(ws);
    await seedLearning(ws.org, { dimension: 'captionLength', value: 'short', claim: 'Short captions get more saves' });
    await seedLearning(ws.org, { dimension: 'hookAngle', value: 'curiosity', status: 'confirmed' });
    await seedLearning(ws.org, { dimension: 'hookAngle', value: 'story', status: 'hypothesis' });
    await seedLearning(ws.org, { dimension: 'hookAngle', value: 'list', kind: 'FAILED' });
    await seedLearning(ws.org, { dimension: 'colorFamily', value: 'warm' });
    await seedLearning(ws.org, { dimension: 'captionLength', value: 'long', platform: 'meta' });
    const s = await list(ws);
    assert.deepEqual(s.map((x) => `${x.dimension}:${x.value}`).sort(), ['captionLength:short', 'hookAngle:curiosity']);
    assert.equal(s.find((x) => x.dimension === 'captionLength').rule, 'Keep captions short (your short captions perform best)');
  });

  test('there is nothing to suggest before a voice exists', async () => {
    const ws = await h.makeWorkspace();
    await seedLearning(ws.org, { dimension: 'captionLength', value: 'short' });
    assert.deepEqual(await list(ws), []);
  });

  test('adding one appends an Always rule with no AI call, and it is not offered again', async () => {
    const ws = await h.makeWorkspace();
    await makeVoice(ws);
    const l = await seedLearning(ws.org, { dimension: 'captionLength', value: 'short' });
    const sent = await capture(REPLY, async () => {
      const res = await srv.call('POST', `/organizations/${ws.org}/brand-voice/suggestions/${l.id}/apply`, { token: ws.owner.token });
      assert.equal(res.status, 200);
    });
    assert.equal(sent, '');
    const v = await voiceOf(ws);
    assert.deepEqual(v.alwaysRules, ['Mention care', 'Keep captions short (your short captions perform best)']);
    assert.deepEqual(await list(ws), []);
  });

  test('"not now" hides it for good and changes nothing else', async () => {
    const ws = await h.makeWorkspace();
    await makeVoice(ws);
    const l = await seedLearning(ws.org, { dimension: 'ctaCategory', value: 'shop' });
    assert.equal((await list(ws)).length, 1);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/brand-voice/suggestions/${l.id}/dismiss`, { token: ws.owner.token })).status, 200);
    assert.deepEqual(await list(ws), []);
    assert.deepEqual((await voiceOf(ws)).alwaysRules, ['Mention care']);
  });

  test("another business's learning cannot be applied", async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    await makeVoice(a);
    const l = await seedLearning(b.org, { dimension: 'captionLength', value: 'short' });
    const res = await srv.call('POST', `/organizations/${a.org}/brand-voice/suggestions/${l.id}/apply`, { token: a.owner.token });
    assert.equal(res.status, 404);
  });
});
