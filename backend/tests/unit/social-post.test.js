const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const f = require('../../src/services/socialPost/finish');
const brief = require('../../src/services/creativeBrief.service');

const solid = (w, h, c) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
const raw = async (buf) => { const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, ...info }; };
const diffIn = async (a, b, box) => {
  const A = await raw(await sharp(a).extract(box).toBuffer()); const B = await raw(await sharp(b).extract(box).toBuffer());
  let d = 0; for (let i = 0; i < A.data.length; i += 1) d += Math.abs(A.data[i] - B.data[i]); return d;
};
const checker = async (w, h) => {
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const v = ((x >> 3) + (y >> 3)) % 2 ? 255 : 0; const o = (y * w + x) * 3; data[o] = data[o + 1] = data[o + 2] = v; }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
};

describe('the picture check', () => {
  test('accepts a normal picture and refuses what is not usable', async () => {
    assert.equal((await f.inspectBase(await checker(512, 512))).ok, true);
    assert.deepEqual((await f.inspectBase(Buffer.from('nope'))).issues, ['invalid_image']);
    assert.deepEqual((await f.inspectBase(await checker(64, 64))).issues, ['too_small']);
    assert.deepEqual((await f.inspectBase(await solid(512, 512, '#808080'))).issues, ['blank_image']);
  });
  test('a picture of the wrong shape is cropped from the centre to the requested one', async () => {
    const wide = await checker(800, 600);
    const r = await f.conformAspect(wide, '1:1', { width: 800, height: 600 });
    assert.equal(r.cropped, true); const m = await sharp(r.buffer).metadata(); assert.deepEqual([m.width, m.height], [600, 600]);
    const same = await f.conformAspect(wide, '4:3', { width: 800, height: 600 });
    assert.equal(same.cropped, false); assert.equal(same.buffer, wide);
    const tall = await f.conformAspect(await checker(600, 800), '16:9', { width: 600, height: 800 });
    const tm = await sharp(tall.buffer).metadata(); assert.ok(Math.abs(tm.width / tm.height - 16 / 9) < 0.02);
  });
});

describe('the text zone', () => {
  test('every position stays inside the frame, the text box inside the zone, and the logo corner is left alone', () => {
    for (const position of ['left', 'right', 'top', 'bottom']) {
      const g = f.zoneRects({ position, sizePercent: 35 }, 1080, 1080);
      assert.ok(g.rect.x >= 0 && g.rect.y >= 0 && g.rect.x + g.rect.w <= 1080 && g.rect.y + g.rect.h <= 1080, position);
      assert.ok(g.text.x >= g.rect.x && g.text.y >= g.rect.y && g.text.x + g.text.w <= g.rect.x + g.rect.w && g.text.y + g.text.h <= g.rect.y + g.rect.h, position);
    }
    const bottom = f.zoneRects({ position: 'bottom', sizePercent: 35 }, 1080, 1080);
    assert.ok(bottom.text.x + bottom.text.w <= 1080 * 0.8 + 1, 'the right fifth is kept for the logo');
    const right = f.zoneRects({ position: 'right', sizePercent: 35 }, 1080, 1080);
    assert.ok(right.text.y + right.text.h <= 1080 * 0.84 + 1);
  });
  test('size and position are held to sensible values', () => {
    assert.equal(f.zoneRects({ position: 'left', sizePercent: 99 }, 1000, 1000).rect.w, 450);
    assert.equal(f.zoneRects({ position: 'left', sizePercent: 1 }, 1000, 1000).rect.w, 250);
    assert.equal(f.zoneRects({ position: 'diagonal' }, 1000, 1000).position, 'left');
    assert.deepEqual(brief.normalizeTextZone(undefined), { position: 'left', sizePercent: 35 });
    assert.deepEqual(brief.normalizeTextZone({ position: ' RIGHT ', sizePercent: 60 }), { position: 'right', sizePercent: 45 });
  });
});

describe('shading only as much as the picture needs', () => {
  const px = (n, rgb) => Array.from({ length: n }, () => rgb);
  test('dark picture: white text, no shading. light picture: dark text, no shading', () => {
    const dark = f.scrimFor(px(100, [10, 10, 10]), true); assert.equal(dark.alpha, 0); assert.ok(dark.ok && dark.contrast >= 4.5);
    const light = f.scrimFor(px(100, [245, 245, 245]), false); assert.equal(light.alpha, 0); assert.ok(light.ok);
  });
  test('a mid-grey picture needs shading under either colour, and gets exactly enough', () => {
    const mid = f.scrimFor(px(100, [128, 128, 128]), true);
    assert.ok(mid.alpha > 0 && mid.alpha < 0.75 && mid.ok && mid.contrast >= 4.5);
    assert.ok(f.scrimFor(px(100, [128, 128, 128]), true).alpha === mid.alpha);
  });
  test('white text on a white picture is rescued by shading; the cap is respected', () => {
    const white = f.scrimFor(px(100, [255, 255, 255]), true); assert.ok(white.ok && white.alpha <= f.MAX_SCRIM && white.alpha > 0.3);
  });
  test('a few extreme specks do not decide the shading', () => {
    const mostlyDark = [...px(98, [10, 10, 10]), ...px(2, [255, 255, 255])]; // 2 percent is ignored
    assert.equal(f.scrimFor(mostlyDark, true).alpha, 0);
    const more = [...px(90, [10, 10, 10]), ...px(10, [255, 255, 255])];
    assert.ok(f.scrimFor(more, true).alpha > 0);
  });
  test('typography direction maps to a family, alignment to an anchor', () => {
    assert.equal(f.typeFamilyFor('Elegant high-contrast serif'), 'editorial_serif');
    assert.equal(f.typeFamilyFor('clean sans-serif, light'), 'clean_sans');
    assert.equal(f.typeFamilyFor('condensed impact caps'), 'condensed_impact');
    assert.equal(f.typeFamilyFor('heavy geometric'), 'bold_sans'); assert.equal(f.typeFamilyFor(undefined), 'bold_sans');
    assert.equal(f.anchorFor('centered'), 'middle'); assert.equal(f.anchorFor('left'), 'start');
  });
});

describe('drawing the headline', () => {
  const zone = { position: 'left', sizePercent: 35 };
  const base = async () => sharp({ create: { width: 1080, height: 1080, channels: 3, background: '#2b2b2b' } }).composite([{ input: await checker(300, 300), left: 700, top: 300 }]).png().toBuffer();
  test('the headline lands in the zone and nothing changes outside it (and its fade)', async () => {
    const b = await base();
    const r = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, typography: { headlineStyle: 'bold sans' }, brandColors: ['#FCA311'], headline: 'Why premium backpacks are worth the money', subline: '' });
    assert.ok(await diffIn(b, r.buffer, { left: 0, top: 0, width: 380, height: 1080 }) > 5000, 'something was drawn in the zone');
    assert.equal(await diffIn(b, r.buffer, { left: 520, top: 0, width: 560, height: 1080 }), 0, 'the right of the frame is untouched');
    assert.equal(r.quality.passed, true); assert.equal(r.quality.textColor, '#FFFFFF'); assert.ok(r.quality.contrast >= 4.5);
    assert.equal(r.quality.zone.position, 'left'); assert.equal(r.quality.zone.sizePercent, 35);
  });
  test('no headline: the picture is returned as it is, with a note', async () => {
    const b = await base(); const r = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, headline: '' });
    assert.equal(r.buffer, b); assert.ok(r.quality.notes.includes('no_text_requested')); assert.equal(r.quality.passed, true);
  });
  test('a light picture gets dark text', async () => {
    const b = await solid(1080, 1080, '#F4EFE6');
    const noisy = await sharp(b).composite([{ input: await solid(100, 100, '#E8E0D0'), left: 600, top: 500 }]).png().toBuffer();
    const r = await f.finishPost({ baseBuffer: noisy, aspectRatio: '1:1', zone, headline: 'Quiet confidence' });
    assert.equal(r.quality.textColor, '#111111'); assert.equal(r.quality.scrimAlpha, 0);
  });
  test('a busy zone is reported, and the text is still made readable', async () => {
    const r = await f.finishPost({ baseBuffer: await checker(1080, 1080), aspectRatio: '1:1', zone, headline: 'Readable anyway' });
    assert.ok(r.quality.notes.includes('busy_text_zone')); assert.ok(r.quality.scrimAlpha > 0.3);
  });
  test('a headline that cannot fit is flagged, never drawn outside the zone', async () => {
    const b = await base();
    const r = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, headline: 'word '.repeat(120) });
    assert.equal(r.quality.passed, false); assert.ok(r.quality.issues.includes('headline_truncated'));
    assert.equal(await diffIn(b, r.buffer, { left: 520, top: 0, width: 560, height: 1080 }), 0);
  });
  test('words are not broken: the size drops until the longest word fits, and an impossible word is noted', async () => {
    const b = await base();
    const ok = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, headline: 'Waterproof travel' });
    assert.ok(!ok.quality.notes.includes('long_word_broken')); assert.equal(ok.quality.passed, true);
    const small = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, headline: 'Hi there' });
    assert.ok(small.quality.headlineSize > ok.quality.headlineSize, 'short words get bigger type');
    const silly = await f.finishPost({ baseBuffer: b, aspectRatio: '1:1', zone, headline: 'Supercalifragilisticexpialidocious' });
    assert.ok(silly.quality.notes.includes('long_word_broken'));
  });
  test('markup in a headline is text, not markup', async () => {
    const r = await f.finishPost({ baseBuffer: await base(), aspectRatio: '1:1', zone, headline: 'Tom & Jerry <script>alert(1)</script>' });
    assert.equal(r.quality.passed, true); assert.ok(r.buffer.length > 1000);
  });
  test('every zone position works on a non-square picture', async () => {
    const b = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#222' } }).png().toBuffer();
    for (const position of ['left', 'right', 'top', 'bottom']) {
      const r = await f.finishPost({ baseBuffer: b, aspectRatio: '4:5', zone: { position, sizePercent: 35 }, headline: 'A headline that wraps over a few lines', subline: 'And a supporting line.' });
      const m = await sharp(r.buffer).metadata(); assert.deepEqual([m.width, m.height], [1080, 1350], position);
      assert.equal(r.quality.passed, true, position);
    }
  });
});

describe('the brief carries the visual concept and the zone', () => {
  const draft = () => ({
    concept: 'c', storyArc: 's', hook: 'h',
    visualDirection: { scene: 'A backpack on a luggage trolley in a bright airport concourse', textZone: { position: 'right', sizePercent: 40 }, style: 'a', composition: 'b', lighting: 'c', background: 'd', camera: 'e', visualMotif: 'f', texture: 'g', graphicElements: [] },
    typography: { headlineStyle: 'h', bodyStyle: 'b', alignment: 'left' },
  });
  test('scene and zone are kept, a missing zone gets the default, a missing scene is simply absent', () => {
    const ok = brief.validateBriefDraft(draft()).brief;
    assert.equal(ok.visualDirection.scene, 'A backpack on a luggage trolley in a bright airport concourse'); assert.deepEqual(ok.visualDirection.textZone, { position: 'right', sizePercent: 40 });
    const d = draft(); delete d.visualDirection.scene; delete d.visualDirection.textZone;
    const old = brief.validateBriefDraft(d).brief; assert.equal(old.visualDirection.scene, undefined); assert.deepEqual(old.visualDirection.textZone, { position: 'left', sizePercent: 35 });
  });
  test('the image model is told the scene, where to keep calm, and that there is no text', () => {
    const b = { ...brief.validateBriefDraft(draft()).brief, brand: { colors: ['#112233'], tone: '', visualStyle: '' } };
    const p = brief.renderBriefForImageModel(b, { creativeType: 'social_post' });
    assert.match(p, /Scene: A backpack on a luggage trolley/); assert.match(p, /Reserve negative space on the right 40% of the frame for typography/); assert.match(p, /Do not include any text/);
  });
});
