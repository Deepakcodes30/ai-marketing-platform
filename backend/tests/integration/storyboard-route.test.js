// The signature check on the real route, with billing enforced: a refused storyboard costs nothing and calls no provider.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const env = require('../../src/config/env');
const credits = require('../../src/services/credit.service');
const service = require('../../src/services/carouselGeneration.service');
const signature = require('../../src/services/carousel/storyboardSignature');
const storage = require('../../src/services/storage');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');

const real = { img: imageProvider.generateImage, save: storage.saveFile, gen: ai.generateText, q: env.quality.enabled, now: Date.now };
let api;
before(async () => { api = await start(); env.billing.defaultMode = 'enforce'; });
afterEach(() => { imageProvider.generateImage = real.img; storage.saveFile = real.save; ai.generateText = real.gen; env.quality.enabled = real.q; Date.now = real.now; });
after(async () => { env.billing.defaultMode = 'off'; await api.close(); await h.sequelize.close(); });

const png = (color) => sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
const slide = (role, i) => ({ role, layout: i === 4 ? 'cta_card' : 'photo_full', headline: `Headline ${i}`, body: `Body ${i}`, visual: `Scene ${i}`, transition: 'swipe_cue' });
const PLAN = { concept: 'A cold drink for a summer day', format: 'story', visualTheme: 'summer light', archetype: 'product_led',
  designSystem: { primaryColor: '#104020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: ['hook', 'problem', 'solution', 'example', 'cta'].map((r, i) => slide(r, i + 1)) };

const world = async ({ previewAt } = {}) => {
  const ws = await h.makeWorkspace();
  const plan = await h.models.Plan.findOne({ where: { slug: 'pro' } });
  await h.sequelize.query('UPDATE organizations SET plan_id = ? WHERE id = ?', { replacements: [plan.id, ws.org] });
  await credits.grant({ organizationId: ws.org, source: 'topup', amount: 500, idempotencyKey: `sb:${ws.org}` });
  const calls = { text: 0, image: 0 };
  env.quality.enabled = false;
  const picture = await png('#c11');
  imageProvider.generateImage = async () => { calls.image += 1; return picture; };
  storage.saveFile = async (b, { folder, filename }) => ({ url: `https://files.example.test/${folder}/${filename}` });
  ai.generateText = async (a) => { calls.text += 1; return a.operation === 'socialPostReview' ? '{"issues":[],"score":5}' : JSON.stringify(PLAN); };
  const params = { topic: 'Summer drink', archetype: 'product_led', referenceRoles: 'product_identity,model_identity' };
  const files = [{ buffer: picture, mimetype: 'image/png', originalname: 'can.png' }, { buffer: await png('#da9'), mimetype: 'image/png', originalname: 'person.png' }];
  if (previewAt) Date.now = () => previewAt;
  const preview = await service.previewStoryboard(ws.org, ws.owner.id, params, files);
  Date.now = real.now;
  calls.text = 0;
  const send = async ({ roles = params.referenceRoles, pictures = files, extra = {} } = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ ...params, referenceRoles: roles, approvedPlan: JSON.stringify(preview.plan), storyboardSignature: preview.signature, ...extra })) form.append(k, v);
    for (const f of pictures) form.append('referenceImages', new Blob([f.buffer], { type: f.mimetype }), f.originalname);
    const res = await fetch(`${api.base}/api/v1/organizations/${ws.org}/carousels/generate`, { method: 'POST', headers: { Authorization: `Bearer ${ws.owner.token}` }, body: form });
    return { status: res.status, json: await res.json() };
  };
  const spent = async () => ({ holds: await h.models.CreditHold.count({ where: { organizationId: ws.org } }), balance: (await credits.balance(ws.org)).balance });
  return { ws, files, send, spent, calls };
};

const refused = async (w, code, how) => {
  const before_ = await w.spent();
  const res = await w.send(how);
  assert.equal(res.status, 400, JSON.stringify(res.json)); assert.equal(res.json.error.code, code);
  assert.deepEqual(await w.spent(), before_, 'no credit hold was even created');
  assert.deepEqual(w.calls, { text: 0, image: 0 }, 'no provider was called');
  assert.equal(await h.models.Carousel.count({ where: { organizationId: w.ws.org } }), 0);
};

describe('storyboard signature on the route', () => {
  test('an unchanged request is accepted and charged once', async () => {
    const w = await world(); const before_ = await w.spent();
    const res = await w.send();
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const now = await w.spent();
    assert.deepEqual([now.holds - before_.holds, before_.balance - now.balance], [1, await credits.priceOf('carousel_generate')]);
  });
  test('a different reference file under the same name is refused', async () => {
    const w = await world();
    await refused(w, 'STORYBOARD_MISMATCH', { pictures: [w.files[0], { ...w.files[1], buffer: await png('#000') }] });
  });
  test('changed reference roles are refused', async () => {
    await refused(await world(), 'STORYBOARD_MISMATCH', { roles: 'product_identity,brand_style' });
  });
  test('a product chosen after the preview is refused', async () => {
    const w = await world();
    await h.models.Product.create({ organizationId: w.ws.org, name: 'Other', images: ['https://img.example.test/other.png'] });
    await refused(w, 'STORYBOARD_MISMATCH', { extra: { productName: 'Other' } });
  });
  test('an expired signature is refused, every time it is tried', async () => {
    const w = await world({ previewAt: real.now() - signature.TTL_MS - 1000 });
    await refused(w, 'STORYBOARD_EXPIRED');
    await refused(w, 'STORYBOARD_EXPIRED');
  });
});
