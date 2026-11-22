const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const sharp = require('sharp');
const arche = require('../../src/services/carousel/archetypes');
const sp = require('../../src/services/carousel/storyPlan');
const render = require('../../src/services/carousel/render');
const master = require('../../src/services/carousel/master');
const opp = require('../../src/services/contentOpportunity.service');
const gemini = require('../../src/services/image/gemini.provider');

const KEYS = ['editorial', 'educational', 'product_led', 'comparison', 'storytelling', 'data', 'contrarian', 'before_after', 'list', 'founder_pov'];
const GROUND = 'Our bag weighs 1.1 kg and 73% of customers carry a 16 inch laptop. Padded straps cut shoulder strain by 40%. Price 4,999.';

describe('archetype definitions', () => {
  test('there are ten, each internally consistent', () => {
    assert.deepEqual([...arche.ARCHETYPE_KEYS].sort(), [...KEYS].sort());
    for (const k of KEYS) {
      const a = arche.ARCHETYPES[k];
      assert.ok(a.label && a.summary && a.when && a.guide, k);
      assert.ok(a.layouts.every((l) => sp.LAYOUTS.includes(l)), `${k} layouts exist`);
      assert.ok(a.layouts.includes('cta_card'), `${k} can close with a call to action`);
      if (a.signature) {
        assert.ok(a.signature.layouts.every((l) => a.layouts.includes(l)), `${k} signature is allowed`);
        assert.ok(a.signature.min >= 1);
      }
      if (a.design.typography) assert.ok(sp.TYPOGRAPHY.includes(a.design.typography), k);
      if (a.design.graphicLanguage) assert.ok(sp.GRAPHIC_LANGUAGES.includes(a.design.graphicLanguage), k);
      for (const role of sp.ROLES) assert.ok(a.layouts.includes(arche.defaultLayoutFor(k, role)), `${k}/${role}`);
      assert.equal(arche.defaultLayoutFor(k, 'cta'), 'cta_card');
    }
  });
  test('they genuinely differ: typefaces, signature layouts and visual strategy are not all the same', () => {
    const faces = new Set(KEYS.map((k) => arche.ARCHETYPES[k].design.typography));
    assert.ok(faces.size >= 4);
    const sigs = new Set(KEYS.map((k) => (arche.ARCHETYPES[k].signature ? arche.ARCHETYPES[k].signature.layouts.join() : 'none')));
    assert.ok(sigs.size >= 8);
    assert.ok(KEYS.some((k) => arche.ARCHETYPES[k].backdrop) && KEYS.some((k) => !arche.ARCHETYPES[k].backdrop));
    assert.deepEqual(arche.ARCHETYPES.contrarian.design, { typography: 'condensed_impact', graphicLanguage: 'none', backgroundStyle: 'solid' });
  });
  test('every content type the opportunity engine can produce has a fitting order of archetypes', () => {
    for (const t of opp.CONTENT_TYPES) {
      const prefs = arche.PREFERENCES_BY_CONTENT_TYPE[t];
      assert.ok(prefs && prefs.length >= 3, t);
      assert.ok(prefs.every((k) => KEYS.includes(k)), t);
    }
  });
  test('the planner is told each archetype\'s signature in plain words', () => {
    assert.match(arche.describeOne('before_after'), /MUST include at least 1 frame using the layout: before_after/);
    assert.match(arche.describeOne('list'), /at least 2 frames using one of these layouts: numbered, checklist/);
    assert.match(arche.describeOne('storytelling'), /no required layout/);
    assert.equal(arche.describeAll().split('\n').length, 10);
  });
  test('names are normalised, unknown ones are refused', () => {
    assert.equal(arche.normalizeArchetype('Before / After'), 'before_after'); assert.equal(arche.normalizeArchetype(' Founder-POV '), 'founder_pov');
    assert.equal(arche.normalizeArchetype('carnival'), null); assert.equal(arche.normalizeArchetype(undefined), null); assert.equal(arche.normalizeArchetype(5), null);
  });
});

describe('the engine chooses archetypes', () => {
  const c = (contentType, archetype) => ({ contentType, archetype });
  test('a valid choice is kept', () => {
    const r = arche.assignArchetypes([c('educational', 'data'), c('myth_busting', 'contrarian')], { hasNumbers: true });
    assert.deepEqual(r.archetypes, ['data', 'contrarian']); assert.deepEqual(r.adjusted, {});
  });
  test('a missing or invalid choice becomes the best fit for the idea', () => {
    const r = arche.assignArchetypes([c('myth_busting', undefined), c('how_to', 'nonsense'), c('product_showcase', null)]);
    assert.deepEqual(r.archetypes, ['contrarian', 'list', 'product_led']); assert.equal(r.adjusted.archetype_missing_or_invalid, 3);
  });
  test('a data carousel needs real numbers: without them it becomes the next best fit', () => {
    const r = arche.assignArchetypes([c('myth_busting', 'data')], { hasNumbers: false });
    assert.equal(r.archetypes[0], 'contrarian'); assert.equal(r.adjusted.data_without_numbers, 1);
    assert.equal(arche.assignArchetypes([c('educational', 'data')], { hasNumbers: false }).archetypes[0], 'educational');
  });
  test('no archetype may take more than half of a batch: ideas that all pick the same one are spread out', () => {
    const batch = Array.from({ length: 6 }, () => c('educational', 'educational'));
    const r = arche.assignArchetypes(batch);
    const counts = r.archetypes.reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
    assert.ok(Math.max(...Object.values(counts)) <= 3, JSON.stringify(counts)); assert.ok(Object.keys(counts).length >= 2);
    assert.equal(r.adjusted.archetype_rebalanced, 3);
    assert.equal(arche.assignArchetypes([c('educational', 'educational')]).archetypes[0], 'educational'); // a single idea is never moved
  });
  test('an archetype already used for half of the last six is avoided when there is an alternative', () => {
    const r = arche.assignArchetypes([c('educational', 'educational')], { recent: ['educational', 'educational', 'educational', 'list', 'editorial', 'educational'] });
    assert.notEqual(r.archetypes[0], 'educational'); assert.equal(r.adjusted.archetype_rebalanced, 1);
    assert.equal(arche.assignArchetypes([c('educational', 'educational')], { recent: ['editorial', 'list'] }).archetypes[0], 'educational'); // too little history to judge
  });
  test('the same input always gives the same answer', () => {
    const batch = [c('educational', 'educational'), c('educational', 'educational'), c('how_to', 'list')];
    assert.deepEqual(arche.assignArchetypes(batch, { recent: ['list'] }), arche.assignArchetypes(batch, { recent: ['list'] }));
  });
  test('"has numbers" means a real figure, not digits inside a name or code', () => {
    assert.equal(opp.hasNumbers('Org abc12ef1'), false); assert.equal(opp.hasNumbers('weighs 1.1 kg'), true); assert.equal(opp.hasNumbers('73% of'), true);
    assert.equal(opp.hasNumbers('price 4,999'), true); assert.equal(opp.hasNumbers('SKU 12ab'), false); assert.equal(opp.hasNumbers(''), false);
  });
});

const S = (role, layout, extra = {}) => ({ role, headline: `${role} headline`, body: 'A short supporting line.', visual: 'v', layout, transition: 'shape_continues', ...extra });
const DS = { backgroundStyle: 'gradient', primaryColor: '#14213D', secondaryColor: '#F4EFE6', accentColor: '#FCA311', typography: 'bold_sans', imageTreatment: 'natural', graphicLanguage: 'geometric_shapes' };
const STAT = { value: '73%', label: 'of customers carry a 16 inch laptop', bars: [{ label: 'Laptop', value: 73 }, { label: 'Strain cut', value: 40 }] };
const CMP = { leftLabel: 'Old', leftText: 'Stuff it in', rightLabel: 'New', rightText: 'Heavy item on your back' };
const ITEMS = ['Laptop against back', 'Chargers low', 'Straps snug'];
const make = (slides, extra = {}) => ({ archetype: undefined, concept: 'c', format: 'educational_story', visualTheme: 'warm light', designSystem: DS, slides, ...extra });
const val = (archetype, slides, opts = {}, extra) => sp.validateStoryPlan(make(slides, extra), { archetype, groundingText: GROUND, photoAvailable: true, ...opts });
// a minimal valid story per archetype
const STORY = {
  editorial: [S('hook', 'photo_full'), S('problem', 'statement'), S('insight', 'quote'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
  educational: [S('hook', 'statement'), S('problem', 'statement'), S('step', 'numbered'), S('recap', 'checklist', { items: ITEMS }), S('cta', 'cta_card', { transition: 'none' })],
  product_led: [S('hook', 'photo_full'), S('problem', 'closeup'), S('insight', 'closeup'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
  comparison: [S('hook', 'statement'), S('problem', 'split_compare', { compare: CMP }), S('insight', 'statement'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
  storytelling: [S('hook', 'photo_full'), S('problem', 'statement'), S('insight', 'quote'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
  data: [S('hook', 'statement'), S('problem', 'big_stat', { stat: STAT }), S('insight', 'statement'), S('proof', 'checklist', { items: ITEMS }), S('cta', 'cta_card', { transition: 'none' })],
  contrarian: [S('hook', 'poster'), S('problem', 'poster'), S('insight', 'statement'), S('proof', 'statement'), S('cta', 'cta_card', { transition: 'none' })],
  before_after: [S('hook', 'statement'), S('problem', 'before_after', { compare: { leftText: 'Aching', rightText: 'Comfortable' } }), S('insight', 'statement'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
  list: [S('hook', 'statement'), S('step', 'numbered'), S('step', 'numbered'), S('recap', 'checklist', { items: ITEMS }), S('cta', 'cta_card', { transition: 'none' })],
  founder_pov: [S('hook', 'quote'), S('problem', 'statement'), S('insight', 'photo_full'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })],
};

describe('plans are built as their archetype', () => {
  test('each archetype\'s own story is accepted, and carries the archetype', () => {
    for (const k of KEYS) { const r = val(k, STORY[k]); assert.ok(r.plan, `${k}: ${r.error}`); assert.equal(r.plan.archetype, k); assert.deepEqual(r.warnings.filter((w) => /not part of|needs/.test(w)), [], k); }
  });
  test('a story without its archetype\'s signature is refused', () => {
    for (const k of KEYS.filter((x) => arche.ARCHETYPES[x].signature)) {
      const plain = [S('hook', 'statement'), S('problem', 'statement'), S('insight', 'statement'), S('solution', 'statement'), S('cta', 'cta_card', { transition: 'none' })];
      assert.equal(val(k, plain).error, 'archetype_signature_missing', k);
    }
    assert.ok(val('storytelling', [S('hook', 'statement'), S('problem', 'statement'), S('insight', 'statement'), S('solution', 'statement'), S('cta', 'cta_card', { transition: 'none' })]).plan);
  });
  test('the signature must appear as often as the archetype requires', () => {
    const one = [S('hook', 'poster'), S('problem', 'statement'), S('insight', 'statement'), S('proof', 'statement'), S('cta', 'cta_card', { transition: 'none' })];
    assert.equal(val('contrarian', one).error, 'archetype_signature_missing'); // needs two poster frames
  });
  test('a signature that can only be drawn from a photo is waived when there is no photo', () => {
    const plain = [S('hook', 'statement'), S('problem', 'statement'), S('insight', 'statement'), S('solution', 'statement'), S('cta', 'cta_card', { transition: 'none' })];
    assert.equal(val('editorial', plain).error, 'archetype_signature_missing');
    assert.ok(val('editorial', plain, { photoAvailable: false }).plan);
    assert.ok(val('product_led', plain, { photoAvailable: false }).plan);
    assert.equal(val('comparison', plain, { photoAvailable: false }).error, 'archetype_signature_missing'); // this one never needed a photo
  });
  test('layouts the archetype does not allow are replaced, with a warning', () => {
    const slides = [S('hook', 'poster'), S('problem', 'big_stat', { stat: STAT }), S('insight', 'quote'), S('solution', 'photo_split'), S('cta', 'cta_card', { transition: 'none' })];
    const r = val('editorial', slides);
    assert.equal(r.plan.slides[0].layout, 'photo_full'); assert.equal(r.plan.slides[1].layout, 'statement');
    assert.equal(r.warnings.filter((w) => /not part of the editorial archetype/.test(w)).length, 2);
  });
  test('the archetype, once chosen, cannot be overridden by the model; without one the model\'s choice is used', () => {
    assert.equal(val('list', STORY.list, {}, { archetype: 'data' }).plan.archetype, 'list');
    const free = sp.validateStoryPlan(make(STORY.data, { archetype: 'Data' }), { groundingText: GROUND });
    assert.equal(free.plan.archetype, 'data');
    const none = sp.validateStoryPlan(make(STORY.educational, { archetype: 'carnival' }), { groundingText: GROUND });
    assert.equal(none.plan.archetype, 'educational'); assert.match(none.warnings.join(), /archetype was not a supported value/);
  });
  test('the archetype owns the typeface and the background character', () => {
    const c = val('contrarian', STORY.contrarian).plan.designSystem;
    assert.deepEqual([c.typography, c.graphicLanguage, c.backgroundStyle], ['condensed_impact', 'none', 'solid']);
    assert.equal(val('editorial', STORY.editorial).plan.designSystem.typography, 'editorial_serif');
    assert.equal(val('data', STORY.data).plan.designSystem.graphicLanguage, 'thin_lines');
    assert.equal(val('list', STORY.list).plan.designSystem.typography, 'bold_sans');
    assert.equal(val('list', STORY.list).plan.designSystem.primaryColor, '#14213D'); // palette stays the brand's / the model's
  });
});

describe('structured slide content', () => {
  const only = (archetype, slide) => { const slides = JSON.parse(JSON.stringify(STORY[archetype])); slides[1] = slide; return val(archetype, slides); };
  test('numbers in a statistic must come from the business facts', () => {
    assert.deepEqual([...sp.numbersIn('1,200 and 73% and 3.50 and 4.0')].sort(), ['1200', '3.50', '4', '73'].sort());
    const ok = only('data', S('problem', 'big_stat', { stat: STAT }));
    assert.equal(ok.plan.slides[1].layout, 'big_stat'); assert.equal(ok.plan.slides[1].stat.bars.length, 2);
    const invented = only('data', S('problem', 'big_stat', { stat: { ...STAT, value: '91%' } }));
    assert.equal(invented.error, 'archetype_signature_missing'); // the only stat was invented, so the carousel is refused rather than shipped with a made-up number
    const two = JSON.parse(JSON.stringify(STORY.data)); two[2] = S('insight', 'big_stat', { stat: { value: '88%', label: 'made up' } });
    const r = val('data', two);
    assert.equal(r.plan.slides[2].layout, 'statement'); assert.match(r.warnings.join(), /statistic is not in the business facts/);
    assert.ok(!r.plan.slides[2].stat);
  });
  test('a statistic needs a value with a number, and a label', () => {
    for (const stat of [{ value: 'Most', label: 'x' }, { value: '73%', label: '' }, { value: '', label: 'x' }, null, 'seventy']) {
      assert.equal(only('data', S('problem', 'big_stat', { stat })).error, 'archetype_signature_missing');
    }
  });
  test('bars are drawn only for grounded numbers, and only when there are at least two', () => {
    const r = only('data', S('problem', 'big_stat', { stat: { ...STAT, bars: [{ label: 'Laptop', value: 73 }, { label: 'Invented', value: 99 }, { label: 'Strain', value: 40 }] } }));
    assert.deepEqual(r.plan.slides[1].stat.bars.map((b) => b.value), [73, 40]);
    const one = only('data', S('problem', 'big_stat', { stat: { ...STAT, bars: [{ label: 'Laptop', value: 73 }] } }));
    assert.deepEqual(one.plan.slides[1].stat.bars, []);
  });
  test('comparison layouts need both sides; before/after gets default labels', () => {
    const missing = only('comparison', S('problem', 'split_compare', { compare: { leftText: 'only one side' } }));
    assert.equal(missing.error, 'archetype_signature_missing');
    const ba = only('before_after', S('problem', 'before_after', { compare: { leftText: 'Aching', rightText: 'Comfortable' } }));
    assert.deepEqual([ba.plan.slides[1].compare.leftLabel, ba.plan.slides[1].compare.rightLabel], ['Before', 'After']);
    const cmp = only('comparison', S('problem', 'split_compare', { compare: { ...CMP, leftText: 'x'.repeat(200) } }));
    assert.equal(cmp.plan.slides[1].compare.leftText.length, sp.LIMITS.compareText);
  });
  test('a checklist needs three to five items; extra items are cut, too few means the layout is not used', () => {
    const long = only('educational', S('recap', 'checklist', { items: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }));
    assert.equal(long.plan.slides[1].items.length, 5);
    const few = JSON.parse(JSON.stringify(STORY.educational)); few[3] = S('recap', 'checklist', { items: ['a', 'b'] });
    const r = val('educational', few);
    assert.equal(r.plan.slides[3].layout, 'statement'); assert.match(r.warnings.join(), /checklist needs items/);
  });
  test('the planner is told how to fill each of these, and not to invent numbers', () => {
    const p = sp.buildSystemPrompt({ archetype: 'data' });
    for (const needle of ['split_compare and before_after: "compare"', 'big_stat: "stat"', 'checklist: "items"', 'Never invent or round a number', 'build exactly this', 'data - Statistics, charts and annotations']) assert.ok(p.includes(needle), needle);
    const free = sp.buildSystemPrompt({});
    assert.ok(free.includes('choose the one that fits the topic') && KEYS.every((k) => free.includes(`- ${k} -`)));
    assert.ok(!sp.buildSystemPrompt({ archetype: 'nope' }).includes('already chosen'));
  });
});

describe('the machine can draw text at all', () => {
  // Carousel slides are SVG turned into pictures by the system's fonts. With no usable font installed every letter becomes the same empty box, so
  // two different words come out identical - and every check below then fails for a reason that has nothing to do with the layouts.
  test('two different words render differently (fails with a clear message when the server has no fonts)', async () => {
    const draw = (word) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect width="400" height="120" fill="#fff"/><text x="10" y="90" font-family="Inter, 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif" font-size="80" font-weight="800">${word}</text></svg>`)).raw().toBuffer();
    const [a, b] = await Promise.all([draw('iiii'), draw('WWWW')]);
    assert.ok(!a.equals(b), 'This machine has no usable fonts: all text renders as identical empty boxes. Check that backend/assets/fonts is present (the app loads its bundled fonts from there) or install a font package on the server.');
  });
});

describe('every archetype draws as itself', () => {
  test('each archetype\'s story renders, in 1080 squares, with and without a photo, and the frames differ', async () => {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).png().toBuffer();
    for (const k of KEYS) for (const photoBuffer of [photo, null]) {
      const r = val(k, STORY[k], { photoAvailable: !!photoBuffer });
      const frames = await render.renderCarousel({ plan: r.plan, photoBuffer });
      assert.equal(frames.length, 5, k);
      for (const f of frames) { const m = await sharp(f.buffer).metadata(); assert.deepEqual([m.width, m.height], [1080, 1080], k); assert.equal(f.truncated, false, `${k} text fits`); }
      assert.equal(new Set(frames.map((f) => f.buffer.toString('base64'))).size, 5, k);
    }
  });
  test('different archetypes make visibly different carousels, not one template in other words', async () => {
    const sig = async (k) => { const r = val(k, STORY[k], { photoAvailable: false }); const f = await render.renderCarousel({ plan: r.plan, photoBuffer: null }); return sharp(f[1].buffer).resize(8, 8).raw().toBuffer().then((b) => b.toString('base64')); };
    const all = await Promise.all(KEYS.map(sig));
    assert.ok(new Set(all).size >= 9);
  });
  test('contrarian alternates solid colour frames; the others keep the shared system', () => {
    const r = val('contrarian', STORY.contrarian).plan;
    const bg = (i) => render.buildSlideSvg({ plan: r, index: i, hasPhoto: false }).bg;
    assert.deepEqual([bg(0), bg(1)], [r.designSystem.primaryColor, r.designSystem.accentColor]);
  });
  test('before/after: the left half is muted, the right half is vivid', async () => {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).composite([{ input: Buffer.from('<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><rect x="200" y="100" width="400" height="400" fill="#CC3333"/></svg>') }]).png().toBuffer();
    const r = val('before_after', STORY.before_after);
    const frames = await render.renderCarousel({ plan: r.plan, photoBuffer: photo });
    const px = async (x, y) => [...(await sharp(frames[1].buffer).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    const [lr, lg, lb] = await px(200, 560); const [rr, rg, rb] = await px(880, 560);
    assert.ok(Math.abs(lr - lg) < 5 && Math.abs(lg - lb) < 5, 'before is greyscale');
    assert.ok(Math.max(rr, rg, rb) - Math.min(rr, rg, rb) > 30, 'after has colour');
  });
  test('close-ups are different tight crops of the photo', async () => {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#3366CC' } }).composite([{ input: Buffer.from('<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><circle cx="250" cy="200" r="120" fill="#CC3333"/></svg>') }]).png().toBuffer();
    const r = val('product_led', STORY.product_led);
    const frames = await render.renderCarousel({ plan: r.plan, photoBuffer: photo });
    assert.equal(frames[1].layout, 'closeup'); assert.equal(frames[2].layout, 'closeup');
    assert.notEqual(frames[1].buffer.toString('base64'), frames[2].buffer.toString('base64'));
  });
});

// ---------------------------------------------------------------- master composition

const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'];
describe('master grid', () => {
  test('the grid is chosen from what the provider can return, to keep as many swipes continuous as possible', () => {
    const g = (n) => master.chooseGrid(n, RATIOS);
    assert.deepEqual([g(5), g(6)].map((x) => [x.cols, x.rows, x.requestedAspect, x.exact, x.cropFraction]), [[3, 2, '3:2', true, 0], [3, 2, '3:2', true, 0]]);
    assert.deepEqual([g(7), g(8), g(9)].map((x) => [x.cols, x.rows, x.requestedAspect]), [[3, 3, '1:1'], [3, 3, '1:1'], [3, 3, '1:1']]);
  });
  test('a provider that only does one shape gets a cropped grid, and says how much is cropped', () => {
    const g = master.chooseGrid(6, ['1:1']);
    assert.equal(g.exact, false); assert.equal(g.requestedAspect, '1:1'); assert.ok(g.cropFraction > 0.2);
    assert.equal(master.chooseGrid(6, []).requestedAspect !== undefined, true); // no capability list: falls back to the app's own list
    assert.equal(master.chooseGrid(6, undefined).exact, false);
  });
  test('the continuity map says exactly which swipes share an edge', () => {
    const m6 = master.continuityMap(master.chooseGrid(6, RATIOS), 6);
    assert.deepEqual(m6.seams.map((s) => s.continuous), [true, true, false, true, true]); assert.equal(m6.continuous, 4); assert.equal(m6.total, 5);
    assert.deepEqual(m6.seams[2], { from: 3, to: 4, continuous: false });
    const m9 = master.continuityMap(master.chooseGrid(9, RATIOS), 9);
    assert.deepEqual(m9.seams.map((s) => s.continuous), [true, true, false, true, true, false, true, true]);
    const m7 = master.continuityMap(master.chooseGrid(7, RATIOS), 7);
    assert.deepEqual(m7.seams.map((s) => s.continuous), [true, true, false, true, true, false]);
  });
  test('the scrim is strong enough for readable text on ANY picture, and only as strong as that needs', () => {
    for (const primary of ['#14213D', '#F4EFE6', '#0B6E4F', '#FCA311', '#5B4FE5', '#000000', '#FFFFFF', '#808080']) {
      const a = master.scrimAlpha(primary);
      assert.ok(a >= 0.5 && a <= 0.92, primary);
      const fg = sp.textOn(primary); const worst = fg === '#FFFFFF' ? '#FFFFFF' : '#000000';
      const blended = render.mix(primary, worst, 1 - a);
      const ratio = sp.contrastRatio(fg, blended);
      assert.ok(ratio >= 4.5 || a === 0.92, `${primary} contrast ${ratio.toFixed(2)} at ${a}`);
    }
    assert.ok(master.scrimAlpha('#000000') < master.scrimAlpha('#808080'));
  });
  test('the prompt describes a text-free background and never the product', () => {
    const plan = val('editorial', STORY.editorial).plan;
    const p = master.buildMasterPrompt({ plan, grid: master.chooseGrid(5, RATIOS) });
    for (const needle of ['3 by 2 grid', 'warm light', '#14213D', '#F4EFE6', '#FCA311', 'Do NOT include any text', 'products']) assert.ok(p.includes(needle), needle);
  });
  test('which archetypes use a generated backdrop, and the explicit override either way', () => {
    assert.equal(master.wantsBackdrop('editorial'), true); assert.equal(master.wantsBackdrop('contrarian'), false);
    assert.equal(master.wantsBackdrop('contrarian', true), true); assert.equal(master.wantsBackdrop('editorial', false), false);
    assert.equal(master.wantsBackdrop('editorial', null), true);
  });
});

// a master whose brightness rises smoothly from left to right across the WHOLE picture: any edge that is not continuous shows as a jump
const gradientMaster = (w, h) => {
  const row = Buffer.alloc(w * 3);
  for (let x = 0; x < w; x += 1) { const v = Math.round((x / (w - 1)) * 255); row[x * 3] = v; row[x * 3 + 1] = Math.round(v * 0.6); row[x * 3 + 2] = 255 - v; }
  return sharp(Buffer.concat(Array.from({ length: h }, () => row)), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
};
const column = async (buf, x) => [...(await sharp(buf).extract({ left: x, top: 200, width: 1, height: 600 }).removeAlpha().raw().toBuffer())];
const meanAbsDiff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

describe('master slicing', () => {
  test('slices are slide-sized, one per slide, in reading order', async () => {
    const grid = master.chooseGrid(6, RATIOS);
    const { slices, width, height } = await master.sliceMaster(await gradientMaster(1536, 1024), grid, 6);
    assert.equal(slices.length, 6); assert.deepEqual([width, height], [3240, 2160]);
    for (const s of slices) { const m = await sharp(s).metadata(); assert.deepEqual([m.width, m.height], [1080, 1080]); }
  });
  test('neighbouring slides in a row share their edge: no jump at the seam. A swipe that wraps to the next row does jump, exactly as the map says', async () => {
    const grid = master.chooseGrid(6, RATIOS);
    const { slices } = await master.sliceMaster(await gradientMaster(1536, 1024), grid, 6);
    const map = master.continuityMap(grid, 6);
    for (let i = 0; i < 5; i += 1) {
      const seam = meanAbsDiff(await column(slices[i], 1079), await column(slices[i + 1], 0));
      const inner = meanAbsDiff(await column(slices[i], 1078), await column(slices[i], 1079));
      if (map.seams[i].continuous) assert.ok(seam <= inner * 1.5 + 4, `seam ${i + 1}->${i + 2}: ${seam.toFixed(1)} vs inner ${inner.toFixed(1)}`);
      else assert.ok(seam > 100, `row wrap ${i + 1}->${i + 2} should jump: ${seam.toFixed(1)}`);
    }
  });
  test('the same holds for the 3x3 grid', async () => {
    const grid = master.chooseGrid(8, RATIOS);
    const { slices } = await master.sliceMaster(await gradientMaster(1024, 1024), grid, 8);
    assert.equal(slices.length, 8);
    const map = master.continuityMap(grid, 8);
    for (let i = 0; i < 7; i += 1) {
      const seam = meanAbsDiff(await column(slices[i], 1079), await column(slices[i + 1], 0));
      assert.equal(seam < 12, map.seams[i].continuous, `seam ${i + 1}->${i + 2} (${seam.toFixed(1)})`);
    }
  });
  test('a picture of any shape or size is fitted to the grid, never trusted', async () => {
    const grid = master.chooseGrid(6, RATIOS);
    for (const [w, h] of [[1024, 1024], [800, 1200], [2000, 500], [300, 300]]) {
      const { slices } = await master.sliceMaster(await gradientMaster(w, h), grid, 6);
      assert.equal(slices.length, 6, `${w}x${h}`);
      const m = await sharp(slices[5]).metadata(); assert.deepEqual([m.width, m.height], [1080, 1080]);
    }
  });
  test('the image treatment is applied to the whole picture before it is cut', async () => {
    const grid = master.chooseGrid(5, RATIOS);
    const { slices } = await master.sliceMaster(await gradientMaster(900, 600), grid, 5, { imageTreatment: 'mono' });
    for (const s of [slices[0], slices[4]]) { const [r, g, b] = [...(await sharp(s).extract({ left: 500, top: 500, width: 1, height: 1 }).removeAlpha().raw().toBuffer())]; assert.ok(Math.abs(r - g) < 6 && Math.abs(g - b) < 6); }
  });
});

describe('generating the master', () => {
  const plan = () => val('editorial', STORY.editorial).plan;
  const provider = (impl, ratios = RATIOS) => ({ capabilities: { exactAspectRatios: ratios }, calls: [], generateImage: async function gen(o) { this.calls.push(o); return impl(o); } });
  const bound = (p) => ({ capabilities: p.capabilities, generateImage: (o) => p.generateImage(o), calls: p.calls });

  test('asks for one text-free picture in the grid\'s own shape, with no product photo', async () => {
    const p = provider(async () => gradientMaster(1536, 1024));
    const made = await master.generateMaster({ plan: plan(), imageProvider: bound(p), timeoutMs: 5000 });
    assert.equal(p.calls.length, 1);
    assert.equal(p.calls[0].aspectRatio, '3:2'); assert.equal(p.calls[0].exactAspect, true); assert.deepEqual(p.calls[0].referenceImages, []); assert.equal(p.calls[0].operation, 'carouselMaster');
    assert.match(p.calls[0].prompt, /Do NOT include any text/);
    assert.deepEqual(made.received, { width: 1536, height: 1024 }); assert.equal(made.grid.cols, 3);
  });
  test('anything unusable throws, so the carousel can fall back: provider error, not an image, too small, too slow', async () => {
    const run = (impl, timeoutMs = 5000) => master.generateMaster({ plan: plan(), imageProvider: bound(provider(impl)), timeoutMs });
    await assert.rejects(run(async () => { throw new Error('quota'); }), /quota/);
    await assert.rejects(run(async () => Buffer.from('this is not an image')));
    await assert.rejects(run(async () => gradientMaster(100, 100)), /too small/);
    await assert.rejects(run(() => new Promise(() => {}), 50), /too long/);
  });
});

describe('image provider request', () => {
  test('by default only the prompt carries the aspect ratio, as every existing caller has always worked', () => {
    const r = gemini.buildRequest({ prompt: 'a bag', aspectRatio: '1:1', referenceImages: [{ buffer: Buffer.from('x'), mimeType: 'image/png' }] });
    assert.equal(r.config.imageConfig, undefined); assert.deepEqual(r.config.responseModalities, ['Text', 'Image']);
    assert.equal(r.contents[0].parts.length, 2); assert.match(r.contents[0].parts[1].text, /a bag \(aspect ratio: 1:1\)/); assert.equal(r.contents[0].parts[0].inlineData.mimeType, 'image/png');
  });
  test('an exact aspect is sent to the model itself, but only when the provider supports that ratio', () => {
    assert.deepEqual(gemini.buildRequest({ prompt: 'p', aspectRatio: '3:2', exactAspect: true }).config.imageConfig, { aspectRatio: '3:2' });
    assert.equal(gemini.buildRequest({ prompt: 'p', aspectRatio: '7:5', exactAspect: true }).config.imageConfig, undefined);
    assert.equal(gemini.buildRequest({ prompt: 'p', aspectRatio: '3:2' }).config.imageConfig, undefined);
    assert.ok(gemini.capabilities.exactAspectRatios.includes('3:2') && gemini.capabilities.exactAspectRatios.includes('1:1'));
  });
});
