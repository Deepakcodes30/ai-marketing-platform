// Slide pictures: the shape is requested natively, and a picture of another shape is never cropped through the product.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const slideImages = require('../../src/services/carousel/slideImages');
const { renderCarousel } = require('../../src/services/carousel/render');
const { buildRequest } = require('../../src/services/image/gemini.provider');

const plan = (layout) => ({
  concept: 'x', format: 'story', archetype: 'product_led', visualTheme: 'light',
  designSystem: { primaryColor: '#104020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: ['hook', 'cta'].map((role) => ({ role, layout, headline: 'Short', body: '', visual: 'a table', transition: 'swipe_cue' })),
  storyboard: [0, 1].map((index) => ({ index, placement: 'hero', view: 'straight on', setting: 'a table', purpose: 'show it', needsImage: true })),
});
// green blocks touching the middle of each edge: any crop loses some of them
const marked = (w, h) => sharp(Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect width="${w}" height="${h}" fill="#888"/>` +
  `<rect x="0" y="${h / 2 - 40}" width="40" height="80" fill="#0f0"/><rect x="${w - 40}" y="${h / 2 - 40}" width="40" height="80" fill="#0f0"/>` +
  `<rect x="${w / 2 - 40}" y="0" width="80" height="40" fill="#0f0"/></svg>`)).png().toBuffer();
// counts clearly green pixels in the picture area above the text
const green = async (buffer, height) => {
  const data = await sharp(buffer).extract({ left: 0, top: 0, width: 1080, height }).removeAlpha().raw().toBuffer();
  let n = 0;
  for (let i = 0; i < data.length; i += 3) if (data[i + 1] > 150 && data[i] < 90 && data[i + 2] < 90) n += 1;
  return n;
};

describe('slide picture shape', () => {
  test('full slides ask for a native square, split slides for the nearest wide shape', () => {
    for (const [layout, ratio] of [['photo_full', '1:1'], ['photo_split', '16:9']]) {
      const request = slideImages.buildSlideRequest({ plan: plan(layout), index: 0, product: { buffer: Buffer.from('p'), mimeType: 'image/png' } });
      assert.equal(request.exactAspect, true);
      assert.deepEqual(buildRequest(request).config.imageConfig, { aspectRatio: ratio });
      assert.match(request.prompt, /whole product and any logo inside the frame/);
    }
  });

  for (const [name, w, h] of [['wide', 1600, 900], ['tall', 900, 1600]]) {
    test(`a ${name} picture on a square slide is shown whole`, async () => {
      const picture = await marked(w, h);
      const [frame] = await renderCarousel({ plan: plan('photo_full'), photoBuffer: picture, slideImages: [picture, picture] });
      // left, right and top markers all survive (scaled): a centre crop would have removed at least one side
      const scale = 1080 / Math.max(w, h);
      const expected = (40 * 80 * 3) * scale * scale;
      assert.ok((await green(frame.buffer, 1080)) > expected * 0.75, `${await green(frame.buffer, 1080)} of ${expected}`);
    });
  }

  test('a square picture on a split slide is not trimmed', async () => {
    const picture = await marked(1024, 1024);
    const [frame] = await renderCarousel({ plan: plan('photo_split'), photoBuffer: picture, slideImages: [picture, picture] });
    const scale = 560 / 1024;
    assert.ok((await green(frame.buffer, 560)) > 40 * 80 * 3 * scale * scale * 0.75);
  });
});
