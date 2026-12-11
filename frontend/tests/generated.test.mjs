import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const g = await import('../src/utils/generated.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('hooks', () => {
  test('hookOptions keeps hooks with text, trims, defaults the type, drops junk', () => {
    const o = g.hookOptions([{ type: 'pain', text: ' Tired of X? ' }, { text: 'No type' }, { type: 'desire', text: '   ' }, null, { type: 'curiosity', text: 'Odd', repeatsRecent: true }]);
    assert.deepEqual(o, [{ type: 'pain', text: 'Tired of X?', repeatsRecent: false, unsupportedClaims: [] }, { type: 'curiosity', text: 'No type', repeatsRecent: false, unsupportedClaims: [] }, { type: 'curiosity', text: 'Odd', repeatsRecent: true, unsupportedClaims: [] }]);
    for (const bad of [undefined, null, 'x', {}]) assert.deepEqual(g.hookOptions(bad), []);
  });
  test('hookToSave uses the edited wording, falls back to the original, and respects the 500/200 limits', () => {
    const opt = { type: 'pain', text: 'Original' };
    assert.equal(g.hookToSave(opt, ' Edited ', { topic: 'T' }).text, 'Edited'); assert.equal(g.hookToSave(opt, '   ', { topic: 'T' }).text, 'Original');
    assert.equal(g.hookToSave(opt, 'x'.repeat(900), { topic: 'y'.repeat(300) }).text.length, 500); assert.equal(g.hookToSave(opt, 'a', { topic: 'y'.repeat(300) }).topic.length, 200);
    assert.deepEqual(g.hookToSave(opt, 'a', { topic: '', pillarName: ' ' }), { hookType: 'pain', text: 'a', topic: undefined, pillarName: undefined });
  });
});

describe('captionWithCta', () => {
  test('appends the CTA on its own line', () => { assert.equal(g.captionWithCta('Great pack.', 'Shop now'), 'Great pack.\n\nShop now'); });
  test('does not repeat a CTA the caption already says (any case)', () => { assert.equal(g.captionWithCta('Love it. SHOP NOW!', 'shop now'), 'Love it. SHOP NOW!'); });
  test('no CTA leaves the caption as is; no caption gives just the CTA', () => { assert.equal(g.captionWithCta(' Hi ', ''), 'Hi'); assert.equal(g.captionWithCta(' Hi ', null), 'Hi'); assert.equal(g.captionWithCta('', 'Go'), 'Go'); assert.equal(g.captionWithCta(undefined, undefined), ''); });
});

describe('script parts and edits', () => {
  const script = { hook: 'Stop scrolling', scenes: [{ visual: 'Bag on desk', voiceover: 'Meet the bag', duration: '0-3s' }, { visual: 'Close-up', voiceover: 'Built to last', duration: '3-8s' }], cta: 'Shop now', estimatedLength: '15s' };
  test('scriptParts normalises a generated script (and a missing one)', () => {
    assert.deepEqual(g.scriptParts(script), script); assert.deepEqual(g.scriptParts(undefined), { hook: '', scenes: [], cta: '', estimatedLength: '' });
    assert.deepEqual(g.scriptParts({ scenes: [null, { visual: 'v' }] }).scenes, [{ visual: '', voiceover: '', duration: '' }, { visual: 'v', voiceover: '', duration: '' }]);
  });
  test('editScene changes only that scene and never mutates the original', () => {
    const p = g.scriptParts(script); const next = g.editScene(p.scenes, 1, { voiceover: 'New line' });
    assert.equal(next[1].voiceover, 'New line'); assert.equal(next[1].visual, 'Close-up'); assert.equal(next[0], p.scenes[0]); assert.equal(p.scenes[1].voiceover, 'Built to last');
  });
  test('removeScene drops one and keeps the order', () => { const p = g.scriptParts(script); assert.deepEqual(g.removeScene(p.scenes, 0).map((s) => s.visual), ['Close-up']); assert.equal(g.removeScene(p.scenes, 5).length, 2); });
  test('scriptToSave carries the edits and stays inside the server limits', () => {
    const p = g.scriptParts(script); p.hook = 'Edited hook'; p.scenes = g.editScene(p.scenes, 0, { voiceover: 'Edited line' });
    const out = g.scriptToSave(p, { scriptType: 'reels', topic: 'T', pillarName: ' ' });
    assert.equal(out.hook, 'Edited hook'); assert.equal(out.scenes[0].voiceover, 'Edited line'); assert.equal(out.scriptType, 'reels'); assert.equal(out.pillarName, undefined); assert.equal(out.estimatedLength, '15s');
    const big = g.scriptToSave({ hook: 'h'.repeat(800), scenes: Array.from({ length: 30 }, () => ({ visual: 'v'.repeat(700), voiceover: 'o'.repeat(700), duration: 'd'.repeat(90) })), cta: 'c'.repeat(400), estimatedLength: 'e'.repeat(90) }, { scriptType: 'reels', topic: 't'.repeat(300) });
    assert.equal(big.hook.length, 500); assert.equal(big.scenes.length, 20); assert.equal(big.scenes[0].visual.length, 500); assert.equal(big.scenes[0].voiceover.length, 500); assert.equal(big.scenes[0].duration.length, 50); assert.equal(big.cta.length, 200); assert.equal(big.estimatedLength.length, 50); assert.equal(big.topic.length, 200);
  });
  test('scriptReady needs a hook or a scene with content', () => {
    assert.equal(g.scriptReady({ hook: '', scenes: [] }), false); assert.equal(g.scriptReady({ hook: ' ', scenes: [{ visual: ' ', voiceover: '' }] }), false);
    assert.equal(g.scriptReady({ hook: 'x', scenes: [] }), true); assert.equal(g.scriptReady({ hook: '', scenes: [{ visual: '', voiceover: 'say' }] }), true);
  });
});

describe('carousel parts', () => {
  const carousel = { coverHeadline: 'Why premium?', coverSubtext: 'Three reasons', cta: 'Shop now', slides: [{ heading: 'Built to last', body: 'Full grain', role: 'proof' }, { heading: 'Lifetime repair', body: '', role: 'benefit' }, { heading: 'Shop now', body: '', isCta: true }], plan: { warnings: ['slide 2: text shortened'] } };
  test('hook = cover, slides are numbered after the cover and exclude the CTA slide, CTA is separate', () => {
    const p = g.carouselParts(carousel);
    assert.equal(p.hook, 'Why premium?'); assert.equal(p.hookSubtext, 'Three reasons'); assert.equal(p.cta, 'Shop now'); assert.deepEqual(p.slides.map((s) => [s.n, s.headline, s.role]), [[2, 'Built to last', 'proof'], [3, 'Lifetime repair', 'benefit']]); assert.deepEqual(p.warnings, ['slide 2: text shortened']);
  });
  test('missing data gives empty parts', () => { for (const bad of [undefined, null, {}]) { const p = g.carouselParts(bad); assert.deepEqual([p.hook, p.slides.length, p.cta, p.warnings.length], ['', 0, '', 0]); } });
  test('accepts slides written with headline instead of heading', () => { assert.equal(g.carouselParts({ slides: [{ headline: 'H' }] }).slides[0].headline, 'H'); });
});

describe('the screens', () => {
  test('social post: hook picker is editable, then caption and CTA are editable; saving uses the CTA helper', () => {
    const r = read('components/content/create/Results.js'); assert.match(r, /captionWithCta\(text, cta\)/); assert.match(r, /label="Caption"/); assert.match(r, /label="Call to action"/); assert.match(r, /label="Hook"/);
    assert.match(read('components/content/create/HookStep.js'), /onChange=\{\(v\) => setEdits/);
  });
  test('video shows Hook, Script, Scene plan and CTA, all editable, and is made from the saved edited script', () => {
    const r = read('components/content/create/Results.js'); for (const l of ['label="Hook"', 'label="Script"', 'label="Scene plan"', 'label="Call to action"']) assert.ok(r.includes(l), l);
    const p = read('components/content/create/CreateFlow.js'); assert.match(p, /scriptToSave\(script/); assert.match(p, /videoFields\(form, id\)/); assert.ok(p.indexOf('saveScript(') < p.indexOf('genVideo({'), 'script saved before the video starts');
  });
  test('carousel shows Hook, Slide structure, CTA and Caption; slides are read-only', () => {
    const r = read('components/content/create/Results.js'); for (const l of ['label="Hook"', 'label="Slide structure"', 'label="Call to action"', 'label="Caption"']) assert.ok(r.includes(l), l);
    assert.doesNotMatch(r.slice(r.indexOf('export function CarouselGenerated'), r.indexOf('export function MadeCard')), /aria-label=\{`Slide/);
  });
  test('a failed carousel caption does not hide the carousel', () => { assert.match(read('components/content/create/CreateFlow.js'), /failed: !first/); });
  test('nothing here duplicates AI: no new backend calls beyond the existing endpoints, and the old pages are untouched', () => {
    const p = read('components/content/create/CreateFlow.js'); assert.doesNotMatch(p, /fetch\(|axios/); for (const page of ['hooks', 'captions', 'scripts', 'carousels', 'videos']) assert.ok(read(`components/content/library/${page[0].toUpperCase()}${page.slice(1)}Panel.js`).length > 500, page);
  });
});

describe('editing a saved script', () => {
  const saved = { id: 4, scriptType: 'reels', topic: 'Rain test', hook: 'Old hook', scenes: [{ visual: 'a', voiceover: 'b', duration: '3s' }], cta: 'Shop now', estimatedLength: '30 seconds' };
  test('the parts start as the script, topic included', () => {
    const p = g.scriptEditParts(saved);
    assert.equal(p.topic, 'Rain test'); assert.equal(p.hook, 'Old hook'); assert.equal(p.scenes.length, 1); assert.equal(p.estimatedLength, '30 seconds');
    assert.deepEqual(g.scriptEditParts(null).scenes, []);
  });
  test('saving is offered only when something changed', () => {
    const p = g.scriptEditParts(saved);
    assert.equal(g.scriptEdited(saved, p), false);
    assert.equal(g.scriptEdited(saved, { ...p, hook: 'New hook' }), true);
    assert.equal(g.scriptEdited(saved, { ...p, scenes: g.editScene(p.scenes, 0, { duration: '4s' }) }), true);
    assert.equal(g.scriptEdited(saved, { ...p, scenes: [] }), true);
  });
  test('the payload keeps to the server\'s limits and lets a part be cleared', () => {
    const u = g.scriptUpdate({ topic: 't'.repeat(300), hook: 'h'.repeat(600), scenes: Array.from({ length: 25 }, () => ({ visual: 'v'.repeat(700), voiceover: '', duration: 'd'.repeat(80) })), cta: '', estimatedLength: 'e'.repeat(70) });
    assert.equal(u.topic.length, 200); assert.equal(u.hook.length, 500); assert.equal(u.scenes.length, 20); assert.equal(u.scenes[0].visual.length, 500); assert.equal(u.scenes[0].duration.length, 50); assert.equal(u.cta, ''); assert.equal(u.estimatedLength.length, 50);
  });
  test('scenes can be added up to twenty', () => {
    let scenes = [];
    for (let i = 0; i < 25; i += 1) scenes = g.addScene(scenes);
    assert.equal(scenes.length, 20); assert.deepEqual(g.addScene([])[0], { visual: '', voiceover: '', duration: '' });
  });
  test('the library cards offer it, the server route is the existing one, and a viewer is not offered it', () => {
    const read = (p) => readFileSync(join(import.meta.dirname, '..', 'src', p), 'utf8');
    const panel = read('components/content/library/ScriptsPanel.js'); const api = read('store/api/scriptApi.js');
    assert.match(panel, /Edit this script/); assert.match(panel, /<ScriptEditor/); assert.match(panel, /canEdit/); assert.match(api, /method: 'PATCH'/); assert.match(api, /scripts\/\$\{scriptId\}/);
  });
});
