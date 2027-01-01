// Reference combinations, end to end: what the image model is actually sent. Providers and storage are stubbed.
const h = require('../helpers/db');
const { fakeStorage, restoreStorage } = require('../helpers/storage');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const creatives = require('../../src/services/creativeGeneration.service');
const gate = require('../../src/services/assetGate.service');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');
const { buildRequest } = require('../../src/services/image/gemini.provider');

const real = { img: imageProvider.generateImage, gen: ai.generateText, get: axios.get };
afterEach(() => { imageProvider.generateImage = real.img; restoreStorage(); ai.generateText = real.gen; axios.get = real.get; });
after(() => h.sequelize.close());

const world = async () => {
  const ws = await h.makeWorkspace();
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#a33' } }).png().toBuffer();
  const files = new Map(); const sent = []; let dead = null;
  imageProvider.generateImage = async (req) => { sent.push(req); return png; };
  fakeStorage(async (b, { folder, filename }) => { const url = `https://files.example.test/${folder}/${filename}`; files.set(url, b); return { url }; }, { unreadable: (key) => dead && key.includes(dead) });
  axios.get = async (url) => { if (dead && url.includes(dead)) throw new Error('gone'); return { data: files.get(url) || png, headers: { 'content-type': 'image/png' } }; };
  ai.generateText = async (a) => (a.operation === 'socialPostReview' ? JSON.stringify({ issues: [], score: 5 }) : '{}');
  const upload = (name) => ({ buffer: Buffer.concat([png, Buffer.from(name)]), mimetype: 'image/png', originalname: `${name}.png`, size: png.length });
  const make = async (roles, extra = {}) => (await creatives.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a bottle in summer', includeLogo: false, referenceRoles: roles, ...extra }, roles.map((r, i) => upload(`${r}${i}`)), { candidates: 1 }))[0];
  return { ws, sent, make, png, kill: (part) => { dead = part; } };
};
const labels = (req) => req.referenceImages.map((r) => /is ([A-Z ]+)\./.exec(r.label)[1]);

describe('reference combinations', () => {
  const cases = [
    ['lifestyle scene', ['product_identity', 'scene'], ['PRODUCT IDENTITY', 'SCENE ONLY']],
    ['model identity', ['product_identity', 'model_identity'], ['PRODUCT IDENTITY', 'MODEL IDENTITY']],
    ['brand style', ['brand_style', 'product_identity'], ['PRODUCT IDENTITY', 'BRAND STYLE ONLY']],
    ['layout', ['product_identity', 'layout'], ['PRODUCT IDENTITY', 'LAYOUT ONLY']],
    ['model and style', ['product_identity', 'brand_style', 'model_identity'], ['PRODUCT IDENTITY', 'MODEL IDENTITY', 'BRAND STYLE ONLY']],
  ];
  for (const [name, roles, expected] of cases) {
    test(`product identity + ${name}`, async () => {
      const w = await world();
      const c = await w.make(roles);
      assert.equal(c.status, 'completed', c.errorMessage);
      assert.deepEqual(labels(w.sent[0]), expected);
      assert.equal(c.referenceImageUrls.length, 1, 'only the product photo is kept as product identity');
      assert.match(w.sent[0].prompt, /PRODUCT IDENTITY OVERRIDES/); assert.match(w.sent[0].prompt, /PRODUCT PLACEMENT:/);
      const parts = buildRequest(w.sent[0]).contents[0].parts;
      assert.deepEqual(parts.slice(0, 2).map((p) => Object.keys(p)[0]), ['text', 'inlineData'], 'each role sits next to its picture');
    });
  }

  test('a style upload with a selected product uses the product photos as identity', async () => {
    const w = await world();
    await h.models.Product.create({ organizationId: w.ws.org, name: 'Cola', category: 'beverage', images: ['https://img.example.test/cola.png'] });
    const c = await w.make(['brand_style'], { productName: 'Cola' });
    assert.equal(c.status, 'completed', c.errorMessage);
    assert.deepEqual(labels(w.sent[0]), ['PRODUCT IDENTITY', 'BRAND STYLE ONLY']);
    assert.deepEqual(c.referenceImageUrls, ['https://img.example.test/cola.png']);
  });

  test('a style picture alone is refused and nothing is created', async () => {
    const w = await world();
    await assert.rejects(() => w.make(['brand_style']), /cannot define the product/);
    assert.equal(w.sent.length, 0); assert.equal(await h.models.Creative.count({ where: { organizationId: w.ws.org } }), 0);
  });

  test('overflow is recorded and the product photo is still sent', async () => {
    const w = await world();
    await h.models.Product.create({ organizationId: w.ws.org, name: 'Cola', images: ['https://img.example.test/1.png', 'https://img.example.test/2.png'] });
    const c = await w.make(['brand_style', 'layout'], { productName: 'Cola' });
    assert.equal(labels(w.sent[0])[0], 'PRODUCT IDENTITY');
    const out = c.referenceManifest.references.filter((r) => !r.included);
    assert.deepEqual(out.map((r) => r.role), ['product_identity']); assert.match(out[0].excludedReason, /accepts 3/);
  });

  test('revision keeps the original product photo, drops only what was asked, and regeneration still has every role', async () => {
    const w = await world();
    const c = await w.make(['product_identity', 'model_identity', 'scene']);
    await creatives.reviseCreative(w.ws.org, w.ws.owner.id, c.id, 'change the background to a beach');
    assert.deepEqual(labels(w.sent[1]), ['PRODUCT IDENTITY', 'IMAGE TO EDIT', 'MODEL IDENTITY']);
    await c.reload();
    assert.match(c.referenceManifest.lastRevision.references.find((r) => r.role === 'scene').excludedReason, /asks to change/);
    await creatives.reviseCreative(w.ws.org, w.ws.owner.id, c.id, 'use a different model');
    assert.deepEqual(labels(w.sent[2]), ['PRODUCT IDENTITY', 'IMAGE TO EDIT', 'SCENE ONLY']);
    await creatives.regenerateCreative(w.ws.org, w.ws.owner.id, c.id);
    assert.deepEqual(labels(w.sent[3]), ['PRODUCT IDENTITY', 'MODEL IDENTITY', 'SCENE ONLY']);
    const [v] = await gate.statesFor(w.ws.org, 'creative', c.id);
    assert.equal(v.version, 4);
  });

  test('a creative from before the manifest still regenerates and revises', async () => {
    const w = await world();
    const c = await h.models.Creative.create({ organizationId: w.ws.org, creativeType: 'social_post', prompt: 'old one', aspectRatio: '1:1', status: 'completed', imageUrl: 'https://img.example.test/old.png', referenceImageUrls: ['https://img.example.test/ref.png'] });
    assert.equal((await creatives.reviseCreative(w.ws.org, w.ws.owner.id, c.id, 'brighter')).status, 'completed');
    assert.deepEqual(labels(w.sent[0]), ['PRODUCT IDENTITY', 'IMAGE TO EDIT']);
    assert.equal((await creatives.regenerateCreative(w.ws.org, w.ws.owner.id, c.id)).status, 'completed');
  });

  test('if the product photo cannot be read, nothing is regenerated from the other pictures', async () => {
    const w = await world();
    const c = await w.make(['product_identity', 'scene']);
    w.kill('-0.png');
    const again = await creatives.regenerateCreative(w.ws.org, w.ws.owner.id, c.id);
    assert.equal(again.status, 'failed'); assert.match(again.errorMessage, /original product photo/); assert.equal(w.sent.length, 1);
  });

  test('a revision that cannot read the product photo is never marked passed', async () => {
    const w = await world(); const had = ai.capabilities.vision; ai.capabilities.vision = true;
    try {
      const c = await w.make(['product_identity', 'scene']);
      w.kill('-0.png');
      const revised = await creatives.reviseCreative(w.ws.org, w.ws.owner.id, c.id, 'brighter');
      assert.equal(revised.status, 'completed', revised.errorMessage);
      const [v] = await gate.statesFor(w.ws.org, 'creative', c.id);
      assert.equal(v.state, 'needs_review'); assert.ok(v.reasons.includes('no_product_reference'));
      assert.match(revised.referenceManifest.lastRevision.references.find((r) => r.role === 'product_identity').excludedReason, /could not be read/);
    } finally { ai.capabilities.vision = had; }
  });
});
