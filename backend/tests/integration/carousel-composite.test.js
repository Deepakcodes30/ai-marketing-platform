// The real product artwork placed into a generated scene. A stand-in "can" with known colours, checked pixel by pixel in the finished slides.
const h = require('../helpers/db');
const { fakeStorage, restoreStorage } = require('../helpers/storage');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const service = require('../../src/services/carouselGeneration.service');
const composite = require('../../src/services/carousel/composite');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');

const real = { img: imageProvider.generateImage, gen: ai.generateText, get: axios.get, q: env.quality.enabled };
afterEach(() => { imageProvider.generateImage = real.img; restoreStorage(); ai.generateText = real.gen; axios.get = real.get; env.quality.enabled = real.q; env.carousel.composite = true; });
after(() => h.sequelize.close());

const RED = [200, 16, 46]; const WHITE = [255, 255, 255];
// 200x400 transparent canvas holding a red "can" with a white "label"
const can = () => sharp(Buffer.from('<svg width="200" height="400" xmlns="http://www.w3.org/2000/svg"><rect x="40" y="40" width="120" height="320" fill="rgb(200,16,46)"/><rect x="60" y="160" width="80" height="80" fill="#fff"/></svg>')).png().toBuffer();
const slide = (role, i) => ({ role, layout: i === 4 ? 'cta_card' : 'photo_full', headline: `A fairly long headline for frame number ${i}`, body: 'Supporting words that sit underneath the headline on this frame.', visual: `Scene ${i}`, transition: 'swipe_cue' });
const PLAN = { concept: 'A cold drink for every part of a summer day', format: 'story', visualTheme: 'bright summer light', archetype: 'product_led',
  designSystem: { primaryColor: '#104020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: ['hook', 'problem', 'solution', 'example', 'cta'].map((r, i) => slide(r, i + 1)) };

const world = async (photo) => {
  const ws = await h.makeWorkspace();
  const scene = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#3377aa' } }).png().toBuffer();
  const sent = []; const files = new Map(); let n = 0;
  env.quality.enabled = false;
  imageProvider.generateImage = async (req) => { sent.push(req); return scene; };
  const kept = fakeStorage(async (b, { folder, filename }) => { n += 1; const url = `https://files.example.test/${folder}/${n}-${filename}`; files.set(url, b); return { url }; });
  axios.get = async (url) => ({ data: files.get(url) || photo, headers: { 'content-type': 'image/png' } });
  ai.generateText = async (a) => (a.operation === 'socialPostReview' ? '{"issues":[],"score":5}' : JSON.stringify(PLAN));
  const make = () => service.generateCarousel(ws.org, ws.owner.id, { topic: 'Summer drink', archetype: 'product_led' }, [{ buffer: photo, mimetype: 'image/png', originalname: 'can.png' }]);
  return { ws, sent, files, make, stored: (ref) => files.get(ref) || kept.get(String(ref).replace(/^private:/, '')) };
};
const frames = (w, c) => [c.coverImageUrl, ...c.slides.map((s) => s.imageUrl)].map((u) => w.files.get(u));
const pixel = async (buffer, x, y) => [...(await sharp(buffer).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3);
// where the white label and the red body land for a placement
const points = (placement) => {
  const spot = composite.SPOTS[placement];
  const height = spot.height * composite.SIZE; const width = height * (120 / 320);
  const x = Math.round(spot.x * composite.SIZE); const top = composite.BASE_Y - height;
  return { label: [x, Math.round(top + height * 0.5)], body: [x, Math.round(top + height * 0.85)], half: width / 2 };
};

describe('real product artwork', () => {
  test('an opaque photo is not a cut-out', async () => {
    assert.equal(await composite.getCutout(await sharp({ create: { width: 100, height: 100, channels: 3, background: '#fff' } }).png().toBuffer()), null);
    assert.equal(await composite.getCutout(Buffer.from('not an image')), null);
    const cut = await composite.getCutout(await can());
    assert.deepEqual([cut.width, cut.height], [120, 320]);
  });

  test('original artwork, generated background and final slide are kept as three separate files, also after regeneration', async () => {
    const w = await world(await can());
    const c = await w.make();
    const shot = c.plan.storyboard.find((s2) => s2.composite);
    const final = (x) => (shot.index === 0 ? x.coverImageUrl : x.slides[shot.index - 1].imageUrl);
    const three = [c.plan.productPhotoUrl, shot.sceneUrl, final(c)];
    assert.equal(new Set(three).size, 3); assert.ok(three.every((u) => w.stored(u)));
    assert.match(three[0], /^private:/, 'the uploaded photo has no public address');
    assert.ok(near(await pixel(w.files.get(shot.sceneUrl), ...points(shot.placement).label), [51, 119, 170]), 'the background has no product in it');
    const next = await service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, shot.index === 0 ? 'cover' : c.slides[shot.index - 1].id);
    await next.reload();
    assert.notEqual(next.plan.storyboard[shot.index].sceneUrl, shot.sceneUrl);
  });

  test('every text length fits under every placement', async () => {
    const { renderCarousel } = require('../../src/services/carousel/render');
    const art = await composite.getCutout(await can());
    const text = 'summer refreshment for every warm afternoon outside with friends and family '.repeat(4);
    for (const [head, body] of [[12, 0], [30, 60], [60, 140], [90, 220]]) {
      const plan = { ...PLAN, storyboard: PLAN.slides.map(() => ({ composite: true })), slides: PLAN.slides.map((s2) => ({ ...s2, layout: 'photo_full', headline: text.slice(0, head).trim(), body: text.slice(0, body).trim() })) };
      const overlays = await Promise.all(['hero', 'natural_scene', 'supporting', 'hero', 'supporting'].map((p) => composite.productLayers(art, p)));
      const out = await renderCarousel({ plan, photoBuffer: await can(), overlays });
      assert.ok(out.every((f) => !f.truncated), `${head}/${body}`);
    }
  });

  test('the longest allowed headline and body still fit under the product', async () => {
    const { renderCarousel } = require('../../src/services/carousel/render');
    const words = (n) => 'summer refreshment for every warm afternoon outside with friends and family '.repeat(5).slice(0, n).trim();
    const plan = { ...PLAN, storyboard: PLAN.slides.map(() => ({ composite: true })), slides: PLAN.slides.map((s2) => ({ ...s2, layout: 'photo_full', headline: words(90), body: words(220) })) };
    const out = await renderCarousel({ plan, photoBuffer: await can() });
    assert.deepEqual(out.map((f) => f.truncated), [false, false, false, false, false]);
  });

  test('stand-alone slides carry the exact colours, above the darkening; the model is never shown the product for them', async () => {
    const w = await world(await can());
    const c = await w.make();
    assert.equal(c.status, 'completed', c.errorMessage);
    const board = c.plan.storyboard;
    const placed = board.filter((s) => s.composite);
    assert.ok(placed.length >= 2 && placed.length < board.length, `${placed.length}`);
    for (const shot of placed) {
      const p = points(shot.placement);
      const image = frames(w, c)[shot.index];
      assert.ok(near(await pixel(image, ...p.label), WHITE), `label on slide ${shot.index + 1}: ${await pixel(image, ...p.label)}`);
      assert.ok(near(await pixel(image, ...p.body), RED), `body on slide ${shot.index + 1}: ${await pixel(image, ...p.body)}`);
      const request = w.sent.find((r) => r.prompt.includes(`frame ${shot.index + 1} of 5`) && /background photograph/.test(r.prompt));
      assert.ok(request); assert.equal(request.referenceImages.length, 0); assert.equal(request.exactAspect, true);
    }
    for (const shot of board.filter((s) => s.needsImage && !s.composite)) assert.ok(w.sent.some((r) => r.prompt.includes(`frame ${shot.index + 1} of 5`) && /PRODUCT IDENTITY/.test(r.referenceImages[0]?.label)));
  });

  test('regenerating a placed slide makes a new scene and keeps the same artwork', async () => {
    const w = await world(await can());
    const c = await w.make();
    const shot = c.plan.storyboard.find((s) => s.composite && s.index > 0) || c.plan.storyboard.find((s) => s.composite);
    const key = shot.index === 0 ? 'cover' : c.slides[shot.index - 1].id;
    const next = await service.regenerateSlide(w.ws.org, w.ws.owner.id, c.id, key);
    assert.equal(w.sent.at(-1).referenceImages.length, 0);
    assert.ok(near(await pixel(frames(w, next)[shot.index], ...points(shot.placement).label), WHITE));
  });

  test('without a transparent photo, or when switched off, slides are generated as before and it says why', async () => {
    const opaque = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#c11' } }).png().toBuffer();
    const w = await world(opaque);
    const c = await w.make();
    assert.ok(c.plan.storyboard.every((s) => !s.composite)); assert.ok(c.plan.warnings.some((x) => /transparent background/.test(x)));
    env.carousel.composite = false;
    const off = await world(await can());
    assert.ok((await off.make()).plan.storyboard.every((s) => !s.composite));
  });
});
