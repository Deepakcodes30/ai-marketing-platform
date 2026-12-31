// Every planned layout survives picture generation.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const slideImages = require('../../src/services/carousel/slideImages');
const composite = require('../../src/services/carousel/composite');
const { renderCarousel } = require('../../src/services/carousel/render');

const compare = { leftLabel: 'Before', leftText: 'A flat warm afternoon', rightLabel: 'After', rightText: 'A cold refreshing break' };
const LAYOUTS = ['photo_full', 'photo_split', 'closeup', 'before_after', 'quote', 'numbered', 'cta_card', 'poster', 'statement'];
const plan = () => ({
  concept: 'x', format: 'story', archetype: 'product_led', visualTheme: 'light', warnings: [],
  designSystem: { primaryColor: '#104020', secondaryColor: '#222222', accentColor: '#FFCC00', typography: 'sans', imageTreatment: 'natural', graphicLanguage: 'minimal' },
  slides: LAYOUTS.map((layout, i) => ({ role: i === 0 ? 'hook' : i === LAYOUTS.length - 1 ? 'cta' : 'tip', layout, headline: `Headline ${i}`, body: 'Body', visual: `Scene ${i}`, transition: 'swipe_cue', ...(layout === 'before_after' ? { compare } : {}) })),
});
const flat = (color, w = 1024, h = 1024) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();
const pixel = async (b, x, y) => [...(await sharp(b).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
const product = { buffer: Buffer.from('p'), mimeType: 'image/png' };

describe('planned layouts are kept', () => {
  const made = slideImages.applyStoryboard(plan(), { cutout: true });

  test('the storyboard changes no layout; text designs are drawn, picture designs are photographed', () => {
    assert.deepEqual(made.slides.map((s) => s.layout), LAYOUTS);
    assert.deepEqual(made.storyboard.map((s) => s.needsImage), [true, true, true, true, false, false, false, false, false]);
    assert.equal(made.storyboard[2].placement, 'close_up');
    assert.equal(made.storyboard[3].pictures, 2);
    assert.ok(made.storyboard.every((s) => !s.composite || ['photo_full', 'photo_split'].includes(s.layout)));
  });

  test('before/after asks for two pictures, and only the after side is shown the product', () => {
    const before = slideImages.buildBeforeRequest({ plan: made, index: 3 });
    const after = slideImages.buildSlideRequest({ plan: made, index: 3, product });
    assert.match(before.prompt, /BEFORE half[\s\S]*A flat warm afternoon/); assert.equal(before.referenceImages.length, 0);
    assert.match(after.prompt, /AFTER half[\s\S]*A cold refreshing break/); assert.equal(after.referenceImages.length, 1);
    assert.deepEqual([before.aspectRatio, after.aspectRatio, before.exactAspect, after.exactAspect], ['9:16', '9:16', true, true]);
  });

  test('each layout renders as itself, with its own pictures', async () => {
    const pictures = [];
    pictures[0] = await flat('#cc0000'); pictures[1] = await flat('#00cc00', 1600, 900); pictures[2] = await flat('#0000cc');
    pictures[3] = { before: await flat('#777777', 720, 1280), after: await flat('#ee8800', 720, 1280) };
    const frames = await renderCarousel({ plan: made, photoBuffer: await flat('#ffffff'), slideImages: pictures });
    assert.deepEqual(frames.map((f) => f.layout), LAYOUTS);
    assert.deepEqual(await pixel(frames[2].buffer, 200, 200), [0, 0, 204], 'the close-up shows its own picture, not a crop of the product photo');
    const left = await pixel(frames[3].buffer, 200, 500); const right = await pixel(frames[3].buffer, 880, 500);
    assert.ok(Math.abs(left[0] - left[1]) < 6 && right[0] > 150 && right[2] < 80, `${left} ${right}`);
  });

  test('pictured before/after keeps its words below the product and fits the longest text', async () => {
    const words = (n) => 'summer refreshment for every warm afternoon outside with friends '.repeat(3).slice(0, n).trim();
    const long = { ...made, slides: made.slides.map((s) => (s.layout === 'before_after' ? { ...s, headline: words(90), compare: { leftLabel: 'Before', rightLabel: 'After', leftText: words(70), rightText: words(70) } } : s)) };
    const picture = { before: await flat('#000000', 720, 1280), after: await flat('#000000', 720, 1280) };
    const slideImages_ = []; slideImages_[3] = picture;
    const frame = (await renderCarousel({ plan: long, photoBuffer: await flat('#ffffff'), slideImages: slideImages_ }))[3];
    assert.equal(frame.truncated, false);
    // nothing white (text) where the product stands: the middle of the 'after' half, above the words
    const area = await sharp(frame.buffer).extract({ left: 600, top: 150, width: 420, height: 420 }).removeAlpha().raw().toBuffer();
    assert.ok(!area.some((v, i) => i % 3 === 0 && v > 230 && area[i + 1] > 230 && area[i + 2] > 230));
    assert.match(slideImages.buildSlideRequest({ plan: made, index: 2, product }).prompt, /top 60% of the frame/);
  });

  test('a split slide can carry the real artwork inside its picture area', async () => {
    const art = await composite.getCutout(await sharp(Buffer.from('<svg width="100" height="200" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="80" height="180" fill="#c8102e"/></svg>')).png().toBuffer());
    const [, , layer] = [null, null, (await composite.productLayers(art, 'hero', composite.SPLIT_BASE_Y))[1]];
    const meta = await sharp(layer.input).metadata();
    assert.ok(layer.top >= 0 && layer.top + meta.height <= composite.SPLIT_HEIGHT, `${layer.top}+${meta.height}`);
    assert.match(slideImages.buildSceneRequest({ plan: made, index: 1 }).prompt, /91% of the way down/);
  });
});
