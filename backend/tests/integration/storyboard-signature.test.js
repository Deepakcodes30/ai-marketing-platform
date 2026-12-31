// A previewed storyboard is only accepted with the same inputs, by the same organisation, within its lifetime.
const h = require('../helpers/db');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const service = require('../../src/services/carouselGeneration.service');
const signature = require('../../src/services/carousel/storyboardSignature');
const storage = require('../../src/services/storage');
const imageProvider = require('../../src/services/image');
const ai = require('../../src/services/ai');
const env = require('../../src/config/env');

const real = { img: imageProvider.generateImage, save: storage.saveFile, gen: ai.generateText, get: axios.get, q: env.quality.enabled };
afterEach(() => { imageProvider.generateImage = real.img; storage.saveFile = real.save; ai.generateText = real.gen; axios.get = real.get; env.quality.enabled = real.q; env.carousel.composite = true; });
after(() => h.sequelize.close());

const png = (color) => sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
const slide = (role, i) => ({ role, layout: i === 4 ? 'cta_card' : 'photo_full', headline: `Headline ${i}`, body: `Body ${i}`, visual: `Scene ${i}`, transition: 'swipe_cue' });
const PLAN = { concept: 'A cold drink for a summer day', format: 'story', visualTheme: 'summer light', archetype: 'product_led',
  designSystem: { primaryColor: '#104020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: ['hook', 'problem', 'solution', 'example', 'cta'].map((r, i) => slide(r, i + 1)) };

const world = async () => {
  const ws = await h.makeWorkspace();
  const product = await h.models.Product.create({ organizationId: ws.org, name: 'Cola', images: ['https://img.example.test/cola.png'] });
  let photo = await png('#c11'); let images = 0;
  const can = await png('#c11'); const person = await png('#da9');
  env.quality.enabled = false;
  imageProvider.generateImage = async () => { images += 1; return can; };
  storage.saveFile = async (b, { folder, filename }) => ({ url: `https://files.example.test/${folder}/${filename}` });
  axios.get = async () => ({ data: photo, headers: { 'content-type': 'image/png' } });
  ai.generateText = async (a) => (a.operation === 'socialPostReview' ? '{"issues":[],"score":5}' : JSON.stringify(PLAN));
  const file = (buffer) => ({ buffer, mimetype: 'image/png', originalname: 'f.png' });
  const params = { topic: 'Summer drink', productName: 'Cola', archetype: 'product_led', referenceRoles: 'model_identity' };
  const files = [file(person)];
  const preview = await service.previewStoryboard(ws.org, ws.owner.id, params, files);
  const send = (over = {}) => service.generateCarousel(ws.org, ws.owner.id, { ...params, approvedPlan: JSON.stringify(preview.plan), storyboardSignature: preview.signature, ...over.params }, over.files || files);
  return { ws, product, params, files, preview, send, file, images: () => images, changePhoto: async () => { photo = await png('#00f'); } };
};

describe('storyboard signature', () => {
  test('unchanged inputs are accepted', async () => {
    const w = await world();
    const c = await w.send();
    assert.equal(c.status, 'completed', c.errorMessage);
  });

  const changes = {
    'the plan': async (w) => ({ params: { approvedPlan: JSON.stringify({ ...w.preview.plan, concept: 'something else' }) } }),
    'the product': async (w) => { await h.models.Product.create({ organizationId: w.ws.org, name: 'Other', images: w.product.images }); return { params: { productName: 'Other' } }; },
    'the product photo at the same address': async (w) => { await w.changePhoto(); return {}; },
    'a reference picture': async (w) => ({ files: [w.file(await png('#000'))] }),
    'a reference role': async () => ({ params: { referenceRoles: 'brand_style' } }),
    'an added reference': async (w) => ({ files: [...w.files, w.file(await png('#111'))], params: { referenceRoles: 'model_identity,scene' } }),
    'a generation setting': async () => { env.carousel.composite = false; return {}; },
    'a request option': async () => ({ params: { slideImagery: 'background' } }),
  };
  for (const [name, change] of Object.entries(changes)) {
    test(`a change to ${name} is refused before anything is generated or saved`, async () => {
      const w = await world();
      const over = await change(w);
      await assert.rejects(() => w.send(over), (e) => e.code === 'STORYBOARD_MISMATCH');
      assert.equal(w.images(), 0); assert.equal(await h.models.Carousel.count({ where: { organizationId: w.ws.org } }), 0);
    });
  }

  test('expiry, a forged expiry and another organisation are all refused', async () => {
    const inputs = { organizationId: 1, params: { topic: 't' }, plan: { a: 1 }, product: null, productPhoto: null, uploads: [], brandProfile: null };
    const token = signature.sign(inputs, 1000);
    assert.equal(signature.check(token, inputs, 2000), null);
    assert.equal(signature.check(token, inputs, 1001 + signature.TTL_MS), 'expired');
    assert.equal(signature.check(token.replace(/^\d+/, '9999999999999'), inputs), 'mismatch');
    assert.equal(signature.check(token, { ...inputs, organizationId: 2 }, 2000), 'mismatch');
    assert.equal(signature.check('', inputs), 'mismatch');
  });
});
