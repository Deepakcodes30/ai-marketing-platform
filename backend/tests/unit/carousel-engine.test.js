const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const sharp = require('sharp');
const sp = require('../../src/services/carousel/storyPlan');
const render = require('../../src/services/carousel/render');

const slide = (role, over = {}) => ({ role, headline: `${role} headline here`, body: 'A short supporting line.', visual: 'what the frame shows', layout: 'statement', transition: 'shape_continues', ...over });
// an editorial carousel: photo frames, a quote, plain statements
const raw = (over = {}) => ({
  archetype: 'editorial', concept: 'Balance beats capacity', format: 'educational_story', visualTheme: 'premium editorial',
  designSystem: { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'geometric_shapes' },
  slides: [slide('hook', { layout: 'photo_full', transition: 'swipe_cue' }), slide('problem'), slide('insight', { layout: 'photo_split' }), slide('proof', { layout: 'quote' }), slide('cta', { layout: 'cta_card', transition: 'none' })],
  ...over,
});
const ok = (over, opts) => sp.validateStoryPlan(raw(over), { archetype: 'editorial', ...opts });
const noPhoto = { photoAvailable: false }; // waives archetype signatures that can only be drawn from a photo

describe('story plan validation', () => {
  test('a complete plan is accepted with everything the renderer needs', () => {
    const r = ok();
    assert.ok(r.plan); assert.equal(r.plan.slides.length, 5); assert.equal(r.plan.slides[0].role, 'hook'); assert.equal(r.plan.archetype, 'editorial');
    assert.deepEqual(Object.keys(r.plan.slides[0]).sort(), ['body', 'headline', 'layout', 'role', 'transition', 'visual']);
    assert.deepEqual(Object.keys(r.plan.designSystem).sort(), ['accentColor', 'backgroundStyle', 'colorSources', 'graphicLanguage', 'imageTreatment', 'primaryColor', 'secondaryColor', 'typography']);
  });
  test('nothing follows the last frame, whatever the model said', () => {
    const slides = raw().slides; slides[4].transition = 'swipe_cue';
    assert.equal(sp.validateStoryPlan(raw({ slides }), { archetype: 'editorial' }).plan.slides[4].transition, 'none');
  });
  test('the story must open with a hook and close with a cta, once each', () => {
    const mk = (roles) => ok({ slides: roles.map((r) => slide(r)) }, noPhoto).error;
    assert.equal(mk(['problem', 'insight', 'step', 'tip', 'cta']), 'bad_structure');
    assert.equal(mk(['hook', 'problem', 'insight', 'step', 'tip']), 'bad_structure');
    assert.equal(mk(['hook', 'hook', 'insight', 'step', 'cta']), 'bad_structure');
    assert.equal(mk(['hook', 'cta', 'insight', 'step', 'cta']), 'bad_structure');
    assert.equal(mk(['hook', 'problem', 'insight', 'step', 'cta']), undefined);
  });
  test('slide count is bounded', () => {
    const many = (n) => ['hook', ...Array(n - 2).fill('step'), 'cta'].map((r) => slide(r));
    assert.equal(ok({ slides: many(4) }, noPhoto).error, 'slide_count');
    assert.equal(ok({ slides: many(10) }, noPhoto).error, 'slide_count');
    assert.equal(ok({ slides: many(5) }, noPhoto).error, undefined); assert.equal(ok({ slides: many(9) }, noPhoto).error, undefined);
    assert.equal(ok({ slides: 'no' }).error, 'slide_count');
  });
  test('missing or unusable pieces are refused with a fixed code', () => {
    const cases = [[{ concept: '' }, 'missing_concept'], [{ visualTheme: '  ' }, 'missing_visualTheme'], [{ designSystem: undefined }, 'missing_designSystem']];
    for (const [over, code] of cases) assert.equal(ok(over).error, code);
    const withSlide = (i, over) => { const s = raw().slides; s[i] = { ...s[i], ...over }; return ok({ slides: s }).error; };
    assert.equal(withSlide(1, { role: 'villain' }), 'bad_role');
    assert.equal(withSlide(1, { headline: '' }), 'missing_headline');
    assert.equal(withSlide(1, { visual: '' }), 'missing_visual');
    assert.equal(withSlide(1, { headline: 'one two three four five six seven eight nine ten eleven twelve thirteen' }), 'headline_too_long');
    assert.equal(withSlide(1, { headline: 'x'.repeat(91) }), 'headline_too_long');
    assert.equal(withSlide(1, { body: Array(41).fill('w').join(' ') }), 'body_too_long');
    assert.equal(withSlide(1, { body: 'x'.repeat(221) }), 'body_too_long');
    assert.equal(sp.validateStoryPlan(null).error, 'not_an_object');
    const s = raw().slides; s[2] = null; assert.equal(ok({ slides: s }).error, 'bad_slide');
  });
  test('every code the validator can return has a sentence to tell the model', () => {
    for (const code of ['not_an_object', 'missing_concept', 'missing_visualTheme', 'missing_designSystem', 'slide_count', 'bad_slide', 'bad_role', 'missing_headline', 'headline_too_long', 'body_too_long', 'missing_visual', 'bad_structure', 'archetype_signature_missing']) {
      assert.ok(sp.REJECTION_TEXT[code], code);
    }
  });
  test('enum values are normalised; unsupported layout/transition fall back with a warning', () => {
    const s = raw().slides; s[1] = { ...s[1], role: 'Problem', layout: 'holographic', transition: 'teleport' }; s[2] = { ...s[2], layout: 'Photo Split' };
    const r = ok({ slides: s, format: 'Problem Solution' });
    assert.equal(r.plan.slides[1].role, 'problem'); assert.equal(r.plan.slides[1].layout, 'statement');
    assert.equal(r.plan.slides[1].transition, 'shape_continues'); assert.equal(r.plan.slides[2].layout, 'photo_split'); assert.equal(r.plan.format, 'problem_solution');
    assert.equal(r.warnings.filter((w) => /slide 2/.test(w)).length, 2);
    assert.match(ok({ format: 'viral' }).warnings.join(), /format/); assert.equal(ok({ format: 'viral' }).plan.format, 'educational_story');
  });
  test('control characters are stripped from every piece of text', () => {
    const s = raw().slides; s[1] = { ...s[1], headline: 'a\u0000b\nc', visual: 'v\u0007v' };
    const r = ok({ slides: s, concept: 'c\u0000c' });
    assert.equal(r.plan.slides[1].headline, 'a b c'); assert.equal(r.plan.slides[1].visual, 'v v'); assert.equal(r.plan.concept, 'c c');
  });
});

describe('design system', () => {
  test('the brand\'s own colours always win; the AI fills only what is left', () => {
    const d = ok({}, { brandColors: ['#0b6e4f', '#F7F3E8'] }).plan.designSystem;
    assert.equal(d.primaryColor, '#0B6E4F'); assert.equal(d.secondaryColor, '#F7F3E8'); assert.equal(d.accentColor, '#FCA311');
    assert.deepEqual(d.colorSources, { primary: 'brand', secondary: 'brand', accent: 'ai' });
  });
  test('with no brand colours the AI palette is used, and bad colours fall back to safe defaults', () => {
    assert.deepEqual(ok().plan.designSystem.colorSources, { primary: 'ai', secondary: 'ai', accent: 'ai' });
    const bad = ok({ designSystem: { ...raw().designSystem, primaryColor: 'red', secondaryColor: 'javascript:1', accentColor: '#12' } }).plan.designSystem;
    assert.deepEqual(bad.colorSources, { primary: 'default', secondary: 'default', accent: 'default' });
    assert.match(bad.primaryColor, /^#[0-9A-F]{6}$/); assert.notEqual(bad.secondaryColor, bad.primaryColor);
  });
  test('brand colours that are not hex codes are ignored, short hex is expanded', () => {
    assert.equal(sp.normalizeHex('#abc'), '#AABBCC'); assert.equal(sp.normalizeHex('blue'), null); assert.equal(sp.normalizeHex('#12345'), null); assert.equal(sp.normalizeHex(5), null);
    assert.equal(ok({}, { brandColors: ['Ocean Blue', '#abc'] }).plan.designSystem.primaryColor, '#AABBCC'); // the first USABLE brand colour is the primary
    assert.equal(ok({}, { brandColors: ['Ocean Blue'] }).plan.designSystem.primaryColor, '#14213D');
  });
  test('unsupported style values fall back with a warning, the rest of the system is kept', () => {
    const r = ok({ designSystem: { ...raw().designSystem, imageTreatment: 'sepia', graphicLanguage: 'fireworks' } });
    assert.equal(r.plan.designSystem.imageTreatment, 'natural'); assert.equal(r.plan.designSystem.graphicLanguage, 'geometric_shapes'); assert.equal(r.plan.designSystem.backgroundStyle, 'gradient');
    assert.equal(r.warnings.length, 2);
  });
  test('text and accent colours are always readable on their background', () => {
    assert.equal(sp.textOn('#FFFFFF'), '#111111'); assert.equal(sp.textOn('#101820'), '#FFFFFF');
    assert.equal(sp.accentOn('#FFF59D', '#FFFFFF'), '#111111'); assert.equal(sp.accentOn('#FCA311', '#14213D'), '#FCA311');
  });
});

describe('text fitting', () => {
  const box = { width: 912, maxHeight: 400, maxSize: 96, minSize: 40, charW: 0.74 };
  test('whatever the text, it fits its box', () => {
    for (const text of ['Hi', 'x'.repeat(90), 'word '.repeat(17).trim(), 'W'.repeat(40), 'Antidisestablishmentarianism '.repeat(3)]) {
      const r = render.fitText({ text, ...box });
      assert.ok(r.lines.length * r.size * 1.18 <= box.maxHeight + 0.001, text.slice(0, 12));
      for (const l of r.lines) assert.ok(l.length * r.size * box.charW <= box.width + r.size, 'line too wide');
    }
  });
  test('short text uses the largest size; only an impossible fit is cut, with an ellipsis', () => {
    assert.equal(render.fitText({ text: 'Hi', ...box }).size, 96);
    const cut = render.fitText({ text: 'long '.repeat(200), width: 300, maxHeight: 100, maxSize: 40, minSize: 30, charW: 0.6 });
    assert.equal(cut.truncated, true); assert.ok(cut.lines[cut.lines.length - 1].endsWith('…')); assert.ok(cut.height <= 100);
    assert.equal(render.fitText({ text: 'fits fine', ...box }).truncated, false);
  });
  test('a word longer than a line is broken rather than left to run off the frame', () => {
    assert.ok(render.wrap('A'.repeat(50), 20).every((l) => l.length <= 20)); assert.equal(render.wrap('', 10).length, 0);
  });
});

const planFor = (over = {}, brand, opts) => sp.validateStoryPlan(raw(over), { archetype: 'editorial', brandColors: brand, ...opts }).plan;
// a validated plan with one slide replaced by hand, to draw layouts the editorial archetype would not allow
const withSlide = (index, patch, planOver = {}) => { const plan = planFor(); plan.slides[index] = { ...plan.slides[index], ...patch }; Object.assign(plan.designSystem, planOver); return plan; };

describe('slide drawing', () => {
  const SAMPLE = {
    compare: { leftLabel: 'Old way', leftText: 'Stuff everything in', rightLabel: 'New way', rightText: 'Heaviest item against your back' },
    stat: { value: '73%', label: 'of travelers carry a laptop', bars: [{ label: 'Laptop', value: 73 }, { label: 'Tablet', value: 40 }] },
    items: ['Laptop against back', 'Chargers low', 'Straps snug'],
  };
  const patchFor = (layout) => ({ layout, ...(layout === 'split_compare' || layout === 'before_after' ? { compare: SAMPLE.compare } : {}), ...(layout === 'big_stat' ? { stat: SAMPLE.stat } : {}), ...(layout === 'checklist' ? { items: SAMPLE.items } : {}) });

  test('every layout, typeface, background and graphic language produces an image that can be drawn', async () => {
    for (const layout of sp.LAYOUTS) for (const typography of sp.TYPOGRAPHY) for (const hasPhoto of [true, false]) {
      const { svg } = render.buildSlideSvg({ plan: withSlide(3, patchFor(layout), { typography }), index: 3, hasPhoto });
      const info = await sharp(Buffer.from(svg)).png().toBuffer().then((b) => sharp(b).metadata());
      assert.equal(info.width, 1080, `${layout}/${typography}`);
    }
    for (const backgroundStyle of sp.BACKGROUND_STYLES) for (const graphicLanguage of sp.GRAPHIC_LANGUAGES) {
      const { svg } = render.buildSlideSvg({ plan: withSlide(1, {}, { backgroundStyle, graphicLanguage }), index: 1, hasPhoto: false });
      assert.ok((await sharp(Buffer.from(svg)).png().toBuffer()).length > 1000, `${backgroundStyle}/${graphicLanguage}`);
    }
  });
  test('hostile text cannot break out of the image markup, including in structured content', async () => {
    const bad = '<script>alert(1)</script> & "q" \'s\' </text><rect fill="red"/>';
    const cases = [
      ['statement', { headline: bad, body: bad }],
      ['split_compare', { compare: { leftLabel: bad, leftText: bad, rightLabel: bad, rightText: bad } }],
      ['before_after', { compare: { leftLabel: bad, leftText: bad, rightLabel: bad, rightText: bad } }],
      ['big_stat', { stat: { value: bad, label: bad, bars: [{ label: bad, value: 3 }, { label: bad, value: 4 }] } }],
      ['checklist', { items: [bad, bad, bad] }],
    ];
    for (const [layout, extra] of cases) {
      const { svg } = render.buildSlideSvg({ plan: withSlide(1, { layout, compare: SAMPLE.compare, stat: SAMPLE.stat, items: SAMPLE.items, ...extra }), index: 1, hasPhoto: true });
      assert.ok(!svg.includes('<script') && !svg.includes('<rect fill="red"/>'), layout);
      assert.ok(svg.includes('&lt;script&gt;'), layout);
      await sharp(Buffer.from(svg)).png().toBuffer();
    }
  });
  test('content at its maximum length still fits every layout', async () => {
    const long = 'Wordy '.repeat(40).trim().slice(0, sp.LIMITS.compareText);
    const cases = {
      split_compare: { compare: { leftLabel: 'L'.repeat(24), leftText: long, rightLabel: 'R'.repeat(24), rightText: long } },
      before_after: { compare: { leftLabel: 'L'.repeat(24), leftText: long, rightLabel: 'R'.repeat(24), rightText: long } },
      big_stat: { stat: { value: '1,234,567.8', label: (long + ' ' + long).slice(0, sp.LIMITS.statLabel), bars: Array.from({ length: sp.MAX_BARS }, (_, i) => ({ label: 'B'.repeat(24), value: i + 1 })) } },
      checklist: { items: Array.from({ length: 5 }, () => 'I'.repeat(sp.LIMITS.item)) },
    };
    for (const [layout, extra] of Object.entries(cases)) {
      const plan = withSlide(3, { layout, headline: 'H '.repeat(40).trim().slice(0, 90), body: 'b'.repeat(120), ...extra });
      const built = render.buildSlideSvg({ plan, index: 3, hasPhoto: true });
      assert.equal(built.text.truncated, false, layout);
    }
  });
  test('photo layouts without a photo are drawn as text layouts, close-ups too', () => {
    const plan = planFor();
    assert.equal(render.buildSlideSvg({ plan, index: 0, hasPhoto: false }).layout, 'statement');
    assert.equal(render.buildSlideSvg({ plan, index: 0, hasPhoto: true }).layout, 'photo_full');
    assert.equal(render.buildSlideSvg({ plan: withSlide(1, { layout: 'closeup' }), index: 1, hasPhoto: false }).layout, 'statement');
    assert.equal(render.buildSlideSvg({ plan: withSlide(1, { layout: 'closeup' }), index: 1, hasPhoto: true }).layout, 'closeup');
  });
  test('the swipe cue is drawn only where the story asks for it, never on the last frame', () => {
    const cue = (svg) => (svg.match(/l 16 16 l -16 16/g) || []).length;
    const plan = planFor({ slides: raw().slides.map((s) => ({ ...s, transition: 'swipe_cue' })) });
    assert.equal(cue(render.buildSlideSvg({ plan, index: 0, hasPhoto: false }).svg), 3);
    assert.equal(cue(render.buildSlideSvg({ plan, index: 4, hasPhoto: false }).svg), 0);
    const none = planFor({ slides: raw().slides.map((s) => ({ ...s, transition: 'none' })) });
    assert.equal(cue(render.buildSlideSvg({ plan: none, index: 0, hasPhoto: false }).svg), 0);
  });
  test('a boundary shape is drawn on BOTH frames either side of the edge, at the same wide position', () => {
    const plan = planFor({ slides: raw().slides.map((s, i) => ({ ...s, transition: i === 1 ? 'shape_continues' : 'none' })) });
    const a = render.buildSlideSvg({ plan, index: 1, hasPhoto: false }).svg;
    const b = render.buildSlideSvg({ plan, index: 2, hasPhoto: false }).svg;
    assert.ok(a.includes('<circle cx="2160"') && b.includes('<circle cx="2160"'));
    assert.ok(a.includes('translate(-1080,0)') && b.includes('translate(-2160,0)'));
    assert.ok(a.includes(`r="64" fill="${plan.designSystem.accentColor}"`));
  });
  test('a progress bar shows where each frame is in the story', () => {
    const plan = planFor();
    const fill = (i) => Number(render.buildSlideSvg({ plan, index: i, hasPhoto: false }).svg.match(/width="(\d+)" height="6" rx="3" fill="#[0-9A-F]{6}"\/><\/svg>/)[1]);
    assert.deepEqual([0, 1, 2, 3, 4].map(fill), [0, 1, 2, 3, 4].map((i) => Math.round(912 * (i + 1) / 5)));
  });
  test('the same plan always draws the same frame; a different story draws different shared graphics', () => {
    const one = render.buildSlideSvg({ plan: planFor(), index: 1, hasPhoto: false }).svg;
    assert.equal(one, render.buildSlideSvg({ plan: planFor(), index: 1, hasPhoto: false }).svg);
    assert.notEqual(one, render.buildSlideSvg({ plan: planFor({ concept: 'A different idea entirely' }), index: 1, hasPhoto: false }).svg);
  });
  test('the design system is applied: brand colours reach the frame', () => {
    const plan = planFor({}, ['#0B6E4F', '#F7F3E8']);
    assert.ok(render.buildSlideSvg({ plan, index: 0, hasPhoto: false }).svg.includes('#0B6E4F'));
    assert.ok(render.buildSlideSvg({ plan, index: 1, hasPhoto: false }).svg.includes('#F7F3E8')); // frames alternate between the two brand colours
  });
  test('numbered frames count up through the story', () => {
    const plan = planFor();
    [1, 2, 3].forEach((i) => { plan.slides[i].layout = 'numbered'; });
    assert.ok(render.buildSlideSvg({ plan, index: 1, hasPhoto: false }).svg.includes('>01<'));
    assert.ok(render.buildSlideSvg({ plan, index: 3, hasPhoto: false }).svg.includes('>03<'));
  });
});

describe('carousel pixels', () => {
  const photo = () => sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } })
    .composite([{ input: Buffer.from('<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><rect x="500" y="100" width="200" height="400" fill="#CC3333"/></svg>') }]).png().toBuffer();
  const px = async (buf, x, y) => { const { data } = await sharp(buf).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return [...data]; };

  test('every frame is a 1080 square and the frames are different pictures', async () => {
    const frames = await render.renderCarousel({ plan: planFor(), photoBuffer: await photo() });
    assert.equal(frames.length, 5);
    for (const f of frames) { const m = await sharp(f.buffer).metadata(); assert.deepEqual([m.width, m.height], [1080, 1080]); }
    assert.equal(new Set(frames.map((f) => f.buffer.toString('base64'))).size, 5);
  });
  test('the photo pans across the story: two photo frames show different crops of one image', async () => {
    const slides = raw().slides.map((s, i) => (i === 2 ? { ...s, layout: 'photo_full' } : s));
    const frames = await render.renderCarousel({ plan: planFor({ slides }), photoBuffer: await photo() });
    assert.notDeepEqual(await px(frames[0].buffer, 800, 250), await px(frames[2].buffer, 800, 250));
  });
  test('the image treatment is applied to the photo', async () => {
    const mono = planFor({ designSystem: { ...raw().designSystem, imageTreatment: 'mono' } });
    const m = await render.renderCarousel({ plan: mono, photoBuffer: await photo() });
    const n = await render.renderCarousel({ plan: planFor(), photoBuffer: await photo() });
    const [r, g, b] = await px(m[0].buffer, 500, 60);
    assert.ok(Math.abs(r - g) < 4 && Math.abs(g - b) < 4, 'greyscale');
    const [nr, , nb] = await px(n[0].buffer, 500, 60);
    assert.ok(nb - nr > 40, 'natural keeps the blue');
  });
  test('without a photo nothing fails and photo layouts are drawn as text layouts', async () => {
    const frames = await render.renderCarousel({ plan: planFor(), photoBuffer: null });
    assert.equal(frames[0].layout, 'statement'); assert.equal(frames[0].requestedLayout, 'photo_full');
  });
});
