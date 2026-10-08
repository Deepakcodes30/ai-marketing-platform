const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const opp = require('../../src/services/contentOpportunity.service');
const brief = require('../../src/services/creativeBrief.service');

const CONTEXT = 'Business: Acme Packs. Description: Waterproof laptop backpack with padded straps and a hidden charger pocket for frequent business travelers.';
const good = (over = {}) => ({
  contentType: 'problem_solution', audience: 'frequent business travelers', painPoint: 'backpacks get uncomfortable with a laptop and chargers',
  insight: 'weight distribution matters more than bag size', angle: 'Most people pick a backpack by capacity, not by how it carries weight',
  desiredEmotion: 'surprise', businessObjective: 'build product authority', format: 'carousel',
  evidence: ['waterproof laptop backpack with padded straps'], ...over,
});

describe('opportunity validation', () => {
  test('a complete, grounded idea is accepted', () => {
    const { accepted, dropped } = opp.validateOpportunities([good()], CONTEXT);
    assert.equal(accepted.length, 1); assert.deepEqual(dropped, {});
    assert.match(accepted[0].fingerprint, /^[0-9a-f]{64}$/);
  });
  test('enum values are normalised, unknown ones drop the idea', () => {
    assert.equal(opp.validateOpportunities([good({ contentType: 'Problem Solution', desiredEmotion: ' SURPRISE ', format: 'Carousel' })], CONTEXT).accepted.length, 1);
    for (const bad of [{ contentType: 'viral' }, { format: 'hologram' }, { desiredEmotion: 'rage' }]) {
      const r = opp.validateOpportunities([good(bad)], CONTEXT);
      assert.equal(r.accepted.length, 0); assert.equal(r.dropped.bad_enum, 1);
    }
  });
  test('an idea with a missing or blank field is dropped', () => {
    for (const f of ['audience', 'painPoint', 'insight', 'angle', 'businessObjective']) {
      assert.equal(opp.validateOpportunities([good({ [f]: '   ' })], CONTEXT).dropped.missing_field, 1, f);
    }
  });
  test('evidence that is not in the business context is not accepted - the idea has no basis', () => {
    const r = opp.validateOpportunities([good({ evidence: ['clinically proven to cure back pain in six weeks'] })], CONTEXT);
    assert.equal(r.accepted.length, 0); assert.equal(r.dropped.ungrounded, 1);
    assert.equal(opp.validateOpportunities([good({ evidence: [] })], CONTEXT).dropped.ungrounded, 1);
    assert.equal(opp.validateOpportunities([good({ evidence: 'waterproof laptop backpack' })], CONTEXT).dropped.ungrounded, 1);
  });
  test('only the grounded evidence is kept, and at most four', () => {
    const r = opp.validateOpportunities([good({ evidence: ['waterproof laptop backpack with padded straps', 'made of recycled moon dust', 'hidden charger pocket for business travelers'] })], CONTEXT);
    assert.equal(r.accepted[0].evidence.length, 2);
    assert.ok(!r.accepted[0].evidence.some((e) => /moon/.test(e)));
  });
  test('the same idea twice in one batch is stored once, even reworded in word order', () => {
    const a = good();
    const b = good({ angle: 'Most people pick a backpack by capacity, not by how weight is carried' });
    const same = good({ painPoint: 'backpacks get uncomfortable with a laptop and chargers.' });
    const r = opp.validateOpportunities([a, same, b], CONTEXT);
    assert.equal(r.dropped.duplicate_in_batch >= 1, true);
    assert.equal(opp.fingerprintOf(a), opp.fingerprintOf(same));
  });
  test('control characters are stripped and long text is capped; junk entries do not throw', () => {
    const r = opp.validateOpportunities([null, 'x', 5, good({ audience: 'a\u0000b\nc'.padEnd(900, 'z') })], CONTEXT);
    assert.equal(r.dropped.not_an_object, 3);
    assert.ok(!/[\u0000-\u001F]/.test(r.accepted[0].audience)); assert.equal(r.accepted[0].audience.length, 300);
    assert.deepEqual(opp.validateOpportunities(undefined, CONTEXT).accepted, []);
  });
});

const draft = (over = {}) => ({
  concept: 'The bag that carries like it weighs half', storyArc: 'Heavy laptop -> relief -> proof', hook: 'Your backpack is not too small. It is badly balanced.',
  visualDirection: { style: 'premium editorial', composition: 'large product, top-third negative space', lighting: 'soft window light', background: 'warm grey plaster', camera: '50mm, eye level', visualMotif: 'a balance line', texture: 'matte canvas', graphicElements: ['thin line', 'arrow'] },
  typography: { headlineStyle: 'bold condensed serif', bodyStyle: 'light grotesk', alignment: 'left' }, ...over,
});

describe('creative brief validation and rendering', () => {
  test('a complete draft is accepted and the model cannot supply the brand block', () => {
    const r = brief.validateBriefDraft(draft({ brand: { colors: ['#000'], tone: 'rude' } }));
    assert.ok(r.brief); assert.equal(r.brief.brand, undefined);
  });
  test('any missing piece the image model depends on is refused', () => {
    assert.ok(brief.validateBriefDraft(null).error);
    for (const f of ['concept', 'storyArc', 'hook']) assert.match(brief.validateBriefDraft(draft({ [f]: '' })).error, new RegExp(f));
    assert.match(brief.validateBriefDraft(draft({ visualDirection: undefined })).error, /visualDirection/);
    assert.match(brief.validateBriefDraft(draft({ visualDirection: { ...draft().visualDirection, lighting: '' } })).error, /lighting/);
    assert.match(brief.validateBriefDraft(draft({ typography: { headlineStyle: 'x', bodyStyle: 'y' } })).error, /alignment/);
  });
  test('graphic elements are capped and cleaned', () => {
    const r = brief.validateBriefDraft(draft({ visualDirection: { ...draft().visualDirection, graphicElements: Array.from({ length: 12 }, (_, i) => `e${i}`).concat(['', 5]) } }));
    assert.equal(r.brief.visualDirection.graphicElements.length, 6);
  });
  test('the brand block comes from the saved profile and voice', () => {
    const b = brief.buildBrandBlock({ brandProfile: { brandColors: ['#112233', ' #fff '], visualStyle: 'warm minimal' }, brandVoice: { emotionalTone: 'confident', sentenceStyle: 'short' } });
    assert.deepEqual(b, { colors: ['#112233', '#fff'], tone: 'confident. short', visualStyle: 'warm minimal' });
    assert.deepEqual(brief.buildBrandBlock({}), { colors: [], tone: '', visualStyle: '' });
  });
  test('the image model gets every part of the brief, the brand, and a no-text instruction', () => {
    const stored = { ...draft().visualDirection && draft(), creativeType: 'social_post', brand: { colors: ['#112233'], tone: 'confident', visualStyle: 'warm minimal' } };
    const p = brief.renderBriefForImageModel(stored, { creativeType: 'social_post', productDescription: 'A waterproof backpack', extraDirection: 'make it Diwali' });
    for (const needle of ['The bag that carries', 'Heavy laptop', 'premium editorial', 'soft window light', '50mm', 'a balance line', 'matte canvas', 'thin line; arrow', 'bold condensed serif', '#112233', 'warm minimal', 'confident', 'A waterproof backpack', 'make it Diwali', 'Do not include any text']) {
      assert.ok(p.includes(needle), needle);
    }
    assert.equal(p, brief.renderBriefForImageModel(stored, { creativeType: 'social_post', productDescription: 'A waterproof backpack', extraDirection: 'make it Diwali' }));
  });
});
