// A fixed visual test set for carousels: three topics across two product categories, every archetype, rendered for real.
// It checks what a person judging the pictures would: that archetypes look different from one another (whole carousels, not one frame), that text is large and
// contrasting enough on a phone screen, that nothing is cut off, and that a story which repeats itself is flagged.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const sharp = require('sharp');
const sp = require('../../src/services/carousel/storyPlan');
const render = require('../../src/services/carousel/render');

const KEYS = ['editorial', 'educational', 'product_led', 'comparison', 'storytelling', 'data', 'contrarian', 'before_after', 'list', 'founder_pov'];
const PHONE_WIDTH = 390; // CSS pixels of a small phone; the 1080 frame is shown at this width
const MIN_PHONE_TEXT_PX = 11; // smaller than this is not comfortably readable
const MIN_FRAME_TEXT = Math.ceil(MIN_PHONE_TEXT_PX * 1080 / PHONE_WIDTH);

// two product categories, each with its own brand colours
const CATEGORIES = {
  bags: { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'geometric_shapes' },
  skincare: { backgroundStyle: 'gradient', primaryColor: '#F7E1E7', secondaryColor: '#2F4F3E', accentColor: '#C2185B', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'geometric_shapes' },
};
// three topics; the words differ so no two fixtures are the same carousel in disguise
const TOPICS = [
  { category: 'bags', cover: 'Will your laptop survive a monsoon commute?', point: 'Waterproof zips keep the rain out', fact: 'Our bag weighs 1.1 kg and 73% of customers carry a 16 inch laptop.', stat: { value: '73%', label: 'of customers carry a 16 inch laptop' } },
  { category: 'bags', cover: 'Pack for three days in one carry-on', point: 'Rolled clothes use a third less space', fact: 'Rolling cuts packing volume by 30%.', stat: { value: '30%', label: 'less packing volume when you roll' } },
  { category: 'skincare', cover: 'Three myths about sunscreen on cloudy days', point: 'UV reaches skin through cloud cover', fact: 'Broad spectrum SPF 50 blocks most UVA and UVB.', stat: { value: '50', label: 'is the SPF that blocks most UVA and UVB' } },
];
const photo = () => sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).png().toBuffer();

// every slide says something different, so the repeat check has nothing to find in the fixtures
const HEADS = ['Start here', 'Where it goes wrong', 'What nobody mentions', 'The simple fix', 'Proof it holds up', 'Your next step', 'Do it once', 'Check yours', 'Pass it on'];
const BODIES = ['Rain gets in faster than you think.', 'Most people notice far too late.', 'The fix is simpler than it looks.', 'Here is what actually changes.', 'Small habits add up quickly.', 'See it working for yourself.', 'Do it once and forget it.', 'Check before the next trip.', 'Share it with someone who needs it.'];
const slideOf = (topic, role, layout, n, extra = {}) => ({ role, headline: n === 1 ? topic.cover : HEADS[n - 1], body: BODIES[n - 1], visual: 'what the frame shows', layout, transition: 'shape_continues', ...extra });
const STAT = (t) => ({ value: t.stat.value, label: t.stat.label });
const CMP = { leftLabel: 'Old way', leftText: 'Stuff it in', rightLabel: 'New way', rightText: 'Plan the space' };
const storyFor = (k, t) => {
  const cta = slideOf(t, 'cta', 'cta_card', 9, { transition: 'none' });
  const items = ['First check', 'Second check', 'Third check'];
  const map = {
    editorial: [slideOf(t, 'hook', 'photo_full', 1), slideOf(t, 'problem', 'statement', 2), slideOf(t, 'insight', 'quote', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
    educational: [slideOf(t, 'hook', 'statement', 1), slideOf(t, 'problem', 'statement', 2), slideOf(t, 'step', 'numbered', 3), slideOf(t, 'recap', 'checklist', 4, { items }), cta],
    product_led: [slideOf(t, 'hook', 'photo_full', 1), slideOf(t, 'problem', 'closeup', 2), slideOf(t, 'insight', 'closeup', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
    comparison: [slideOf(t, 'hook', 'statement', 1), slideOf(t, 'problem', 'split_compare', 2, { compare: CMP }), slideOf(t, 'insight', 'statement', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
    storytelling: [slideOf(t, 'hook', 'photo_full', 1), slideOf(t, 'problem', 'statement', 2), slideOf(t, 'insight', 'quote', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
    data: [slideOf(t, 'hook', 'statement', 1), slideOf(t, 'problem', 'big_stat', 2, { stat: STAT(t) }), slideOf(t, 'insight', 'statement', 3), slideOf(t, 'proof', 'checklist', 4, { items }), cta],
    contrarian: [slideOf(t, 'hook', 'poster', 1), slideOf(t, 'problem', 'poster', 2), slideOf(t, 'insight', 'statement', 3), slideOf(t, 'proof', 'statement', 4), cta],
    before_after: [slideOf(t, 'hook', 'statement', 1), slideOf(t, 'problem', 'before_after', 2, { compare: { leftText: 'Before', rightText: 'After' } }), slideOf(t, 'insight', 'statement', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
    list: [slideOf(t, 'hook', 'statement', 1), slideOf(t, 'step', 'numbered', 2), slideOf(t, 'step', 'numbered', 3), slideOf(t, 'recap', 'checklist', 4, { items }), cta],
    founder_pov: [slideOf(t, 'hook', 'quote', 1), slideOf(t, 'problem', 'statement', 2), slideOf(t, 'insight', 'photo_full', 3), slideOf(t, 'solution', 'photo_split', 4), cta],
  };
  return map[k];
};
const planFor = (k, t) => {
  const r = sp.validateStoryPlan({ concept: 'c', format: 'educational_story', visualTheme: 'warm light', designSystem: CATEGORIES[t.category], slides: storyFor(k, t) }, { archetype: k, groundingText: `${t.fact} ${t.point} ${t.cover} Price 4,999.`, photoAvailable: true });
  assert.ok(r.plan, `${k} / ${t.cover}: ${r.error}`);
  return r.plan;
};
// a whole-carousel signature: every frame, shrunk to 12x12 greyscale, joined. Whole carousels, so one similar frame cannot hide a different story.
const signature = async (frames) => (await Promise.all(frames.map((f) => sharp(f.buffer).resize(12, 12, { fit: 'fill' }).greyscale().raw().toBuffer()))).map((b) => b.toString('base64')).join('|');
const hamming = (a, b) => { const x = a.split('|'); const y = b.split('|'); let d = 0; let n = 0; x.forEach((fa, i) => { const A = Buffer.from(fa, 'base64'); const B = Buffer.from(y[i], 'base64'); A.forEach((v, j) => { d += Math.abs(v - B[j]); n += 1; }); }); return d / n; };
const lum = (hex) => { const c = String(hex).replace('#', ''); const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

describe('the fixed visual test set', () => {
  test('there are three topics across two product categories', () => {
    assert.equal(TOPICS.length, 3); assert.equal(new Set(TOPICS.map((t) => t.category)).size, 2); assert.equal(KEYS.length, 10);
  });

  test('every archetype renders as itself for every topic: whole carousels differ, in every fixture', async () => {
    const pic = await photo();
    for (const t of TOPICS) {
      const sigs = {};
      for (const k of KEYS) { const frames = await render.renderCarousel({ plan: planFor(k, t), photoBuffer: pic }); assert.equal(frames.length, 5, `${k}`); sigs[k] = await signature(frames); }
      assert.equal(new Set(Object.values(sigs)).size, 10, `${t.cover}: all ten archetypes make a different carousel`);
      // and not merely different by a hair: most pairs are clearly apart (mean pixel difference on the 12x12 sheets)
      const pairs = []; for (let i = 0; i < KEYS.length; i += 1) for (let j = i + 1; j < KEYS.length; j += 1) pairs.push([KEYS[i], KEYS[j], hamming(sigs[KEYS[i]], sigs[KEYS[j]])]);
      const close = pairs.filter(([, , d]) => d < 3);
      assert.ok(close.length <= 6, `${t.cover}: too many archetype pairs look alike: ${close.map(([a, b, d]) => `${a}/${b} ${d.toFixed(1)}`).join(', ')}`);
    }
  });

  test('the same archetype looks different for a different product category (the brand shows)', async () => {
    const bags = await signature(await render.renderCarousel({ plan: planFor('editorial', TOPICS[0]), photoBuffer: null }));
    const skin = await signature(await render.renderCarousel({ plan: planFor('editorial', TOPICS[2]), photoBuffer: null }));
    assert.ok(hamming(bags, skin) > 8, 'two categories should not share a look');
  });
});

describe('legibility at phone size', () => {
  test('every text element is large enough at 390px wide, and no frame cuts its text off', async () => {
    const pic = await photo();
    for (const t of TOPICS) for (const k of KEYS) {
      const plan = planFor(k, t);
      for (let i = 0; i < plan.slides.length; i += 1) {
        const { svg } = render.buildSlideSvg({ plan, index: i, hasPhoto: true });
        const sizes = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
        assert.ok(sizes.length > 0, `${k} slide ${i + 1} has text`);
        const smallest = Math.min(...sizes);
        assert.ok(smallest >= MIN_FRAME_TEXT, `${k} / ${t.cover} slide ${i + 1}: smallest text ${smallest}px is ${(smallest * PHONE_WIDTH / 1080).toFixed(1)}px on a phone (needs ${MIN_PHONE_TEXT_PX})`);
      }
      const frames = await render.renderCarousel({ plan, photoBuffer: pic });
      frames.forEach((f, i) => assert.equal(f.truncated, false, `${k} slide ${i + 1} text fits`));
    }
  });

  test('text colour has WCAG AA contrast against a solid background', () => {
    for (const t of TOPICS) for (const k of KEYS) {
      const plan = planFor(k, t);
      for (let i = 0; i < plan.slides.length; i += 1) {
        const o = render.buildSlideSvg({ plan, index: i, hasPhoto: false });
        if (/^#[0-9a-f]{6}$/i.test(o.bg) && /^#[0-9a-f]{6}$/i.test(o.text)) assert.ok(contrast(o.bg, o.text) >= 4.5, `${k} / ${t.cover} slide ${i + 1}: ${o.text} on ${o.bg} is ${contrast(o.bg, o.text).toFixed(1)}:1`);
      }
    }
  });
});

describe('one coherent story', () => {
  test('a slide that repeats an earlier one is flagged, shared filler words are not', () => {
    const s = (headline, body, role = 'step') => ({ role, headline, body });
    const repeated = [s('Waterproof zips keep rain out', 'Keeps laptops dry', 'hook'), s('Pack light', 'Roll your clothes'), s('Pack light always', 'Roll your clothes up'), s('Order today', 'Free to start', 'cta')];
    assert.match(sp.repeatedSlides(repeated).join(), /slide 3 repeats slide 2/);
    const fine = [s('Rain ruins laptops', 'It happens fast', 'hook'), s('Zips seal out water', 'Tested in a downpour'), s('Straps spread the weight', 'Less shoulder strain'), s('Order today', 'Free to start', 'cta')];
    assert.deepEqual(sp.repeatedSlides(fine), []);
  });
  test('the cover and the call to action may echo each other', () => {
    const s = (headline, role) => ({ role, headline, body: '' });
    assert.deepEqual(sp.repeatedSlides([s('Try the Roam Backpack', 'hook'), s('Zips seal out water', 'insight'), s('Try the Roam Backpack', 'cta')]), []);
  });
  test('the planner reports a repeat as a warning on the plan and does not refuse the carousel', () => {
    const t = TOPICS[0]; const slides = storyFor('educational', t); slides[3] = { ...slides[3], headline: slides[2].headline, body: slides[2].body };
    const r = sp.validateStoryPlan({ concept: 'c', format: 'educational_story', visualTheme: 'v', designSystem: CATEGORIES.bags, slides }, { archetype: 'educational', groundingText: t.fact, photoAvailable: true });
    assert.ok(r.plan); assert.match(r.warnings.join(), /slide 4 repeats slide 3/);
  });
});
