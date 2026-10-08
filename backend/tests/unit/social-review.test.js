const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const r = require('../../src/services/socialPost/review');
const anthropic = require('../../src/services/ai/anthropic.provider');
const gemini = require('../../src/services/ai/gemini.provider');

describe('the review answer is reduced to a closed vocabulary', () => {
  test('only known codes and an integer 1-5 score survive', () => {
    assert.deepEqual(r.normalizeAnswer({ issues: ['distorted', 'distorted', 'hacked', 7], score: 4, note: 'x' }), { issues: ['distorted'], score: 4, metrics: {} });
    for (const bad of [null, 'x', {}, { issues: [] }, { issues: 'a', score: 3 }, { issues: [], score: 0 }, { issues: [], score: 6 }, { issues: [], score: 3.5 }]) assert.equal(r.normalizeAnswer(bad), null);
    assert.deepEqual(r.normalizeAnswer({ issues: [], score: '5' }), { issues: [], score: 5, metrics: {} });
    assert.deepEqual(r.normalizeAnswer({ issues: [], score: 4, metrics: { visual_quality: 7.3, composition: 11, brand_consistency: 'x', product_accuracy: null, bogus: 5 } }).metrics, { visual_quality: 7.5 });
  });
  test('blocking issues are a subset of the vocabulary', () => {
    assert.ok(r.BLOCKING.every((b) => r.ISSUES.includes(b)));
    assert.ok(!r.BLOCKING.includes('low_quality') && !r.BLOCKING.includes('zone_not_clear'));
  });
});

describe('reviewPicture', () => {
  let pic;
  const get = async () => pic || (pic = await sharp({ create: { width: 1500, height: 1000, channels: 3, background: '#445566' } }).png().toBuffer());
  const aiWith = (impl, vision = true) => ({ capabilities: { vision }, calls: [], generateText: async function g(o) { this.calls.push(o); return impl(o); } });
  const spec = { scene: 'an airport', concept: 'c', productName: 'Pack', productDescription: 'a backpack', textZone: { position: 'left', sizePercent: 35 } };
  test('sends the images downscaled, reference first, and a fixed system prompt', async () => {
    const ai = aiWith(() => '{"issues":[],"score":5}');
    const res = await r.reviewPicture({ ai, picture: await get(), reference: { buffer: await get() }, spec });
    assert.equal(res.status, 'ok'); assert.equal(res.accepted, true);
    const call = ai.calls[0]; assert.equal(call.images.length, 2); assert.equal(call.system, r.SYSTEM); assert.equal(call.operation, 'socialPostReview');
    for (const i of call.images) { const m = await sharp(i.buffer).metadata(); assert.ok(Math.max(m.width, m.height) <= 768); assert.equal(m.format, 'jpeg'); }
  });
  test('without a product there is no reference image and product codes are ignored', async () => {
    const ai = aiWith(() => '{"issues":["product_differs","scene_mismatch"],"score":4}');
    const res = await r.reviewPicture({ ai, picture: await get(), reference: { buffer: await get() }, spec: { ...spec, productName: null } });
    assert.equal(ai.calls[0].images.length, 1); assert.deepEqual(res.issues, ['scene_mismatch']); assert.equal(res.accepted, true);
  });
  test('unavailable, never an exception, for no vision, provider errors and unreadable answers', async () => {
    assert.equal((await r.reviewPicture({ ai: aiWith(() => '{}', false), picture: await get(), spec })).reason, 'no_vision');
    assert.equal((await r.reviewPicture({ ai: aiWith(() => { throw new Error('x'); }), picture: await get(), spec })).status, 'unavailable');
    assert.equal((await r.reviewPicture({ ai: aiWith(() => 'prose'), picture: await get(), spec })).reason, 'unreadable');
    assert.equal((await r.reviewPicture({ ai: aiWith(() => '{"issues":[],"score":5}'), picture: Buffer.from('not an image'), spec })).status, 'unavailable');
  });
  test('an unreadable reference photo only costs the comparison', async () => {
    const ai = aiWith(() => '{"issues":[],"score":5}');
    const res = await r.reviewPicture({ ai, picture: await get(), reference: { buffer: Buffer.from('junk') }, spec });
    assert.equal(res.status, 'ok'); assert.equal(ai.calls[0].images.length, 1);
  });
  test('a score under 3 is not accepted even with no issues', async () => {
    const res = await r.reviewPicture({ ai: aiWith(() => '{"issues":[],"score":2}'), picture: await get(), spec });
    assert.equal(res.accepted, false);
  });
});

describe('what the next attempt is told', () => {
  const z = { position: 'right', sizePercent: 40 };
  test('fixed sentences per problem, deduplicated, with the zone filled in', () => {
    const t = r.reinforcement(['zone_busy', 'zone_busy', 'product_differs', 'invalid_image', 'made-up'], z);
    assert.match(t, /right 40% of the frame/); assert.match(t, /exactly as in the reference photo/); assert.equal(t.match(/previous attempt/g).length, 1); assert.ok(!/made-up/.test(t));
    assert.equal(r.reinforcement(['invalid_image', 'blank_image'], z), '');
  });
});

describe('providers can carry images', () => {
  const imgs = [{ buffer: Buffer.from('abc'), mimeType: 'image/jpeg' }];
  test('anthropic: image blocks first, then the text; plain prompts unchanged', () => {
    assert.equal(anthropic.buildContent('hi'), 'hi');
    const c = anthropic.buildContent('hi', imgs);
    assert.deepEqual(c, [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('abc').toString('base64') } }, { type: 'text', text: 'hi' }]);
  });
  test('gemini: inline data parts first, then the text; plain prompts unchanged', () => {
    assert.equal(gemini.buildContents('hi'), 'hi');
    assert.deepEqual(gemini.buildContents('hi', imgs), [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: Buffer.from('abc').toString('base64') } }, { text: 'hi' }] }]);
  });
  test('both declare vision', () => { assert.equal(anthropic.capabilities.vision, true); assert.equal(gemini.capabilities.vision, true); });
});
