// Carousel placement follows the story role AND the campaign: category, objective, audience, format and references.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const slideImages = require('../../src/services/carousel/slideImages');

const ROLES = ['hook', 'problem', 'solution', 'proof', 'cta'];
const plan = (visual = () => 'a table by a window') => ({
  concept: 'x', visualTheme: 'light', slides: ROLES.map((role, i) => ({ role, layout: 'photo_full', headline: `h${i}`, visual: visual(role) })),
});
const board = (context, p = plan()) => slideImages.applyStoryboard(p, { context }).storyboard;
const places = (b) => b.map((s) => s.placement);

describe('context-aware carousel placement', () => {
  test('the same story is composed differently for different products, objectives and audiences', () => {
    const plain = places(board({}));
    assert.notDeepEqual(places(board({ category: 'skincare serum' })), plain);
    assert.notDeepEqual(places(board({ category: 'fashion footwear' })), plain);
    assert.equal(places(board({ category: 'fashion footwear' }))[0], 'human_interaction');
    assert.equal(places(board({ category: 'skincare serum' }))[0], 'close_up');
    assert.equal(places(board({ objective: 'summer awareness story' }))[0], 'contextual');
    assert.equal(places(board({ audience: 'fitness runners', category: 'electronics' }))[0], 'human_interaction');
  });

  test('with no context the story roles lead, and nothing repeats', () => {
    const b = board({});
    assert.deepEqual(places(b).slice(0, 4), ['hero', 'contextual', 'human_interaction', 'natural_scene']);
    for (const context of [{}, { category: 'fashion' }, { category: 'beauty', objective: 'sale offer', audience: 'students' }]) {
      const x = board(context);
      assert.equal(new Set(places(x)).size, 5, places(x).join());
      assert.equal(new Set(x.map((s) => s.view)).size, 5);
      assert.ok(x.every((s) => s.why.length));
    }
  });

  test('a slide that describes a close-up or a person gets it', () => {
    const b = board({}, plan((role) => (role === 'cta' ? 'a macro close-up of condensation' : role === 'hook' ? 'a woman holding the drink' : 'a table')));
    assert.equal(b[0].placement, 'human_interaction'); assert.equal(b[4].placement, 'close_up');
  });

  test('the campaign context reaches the image request', () => {
    const made = slideImages.applyStoryboard(plan(), { context: { category: 'beverage Cola', objective: 'summer sales', audience: 'college students' } });
    const { prompt } = slideImages.buildSlideRequest({ plan: made, index: 0, product: { buffer: Buffer.from('p'), mimeType: 'image/png' } });
    assert.match(prompt, /Product category: beverage Cola\. Campaign objective: summer sales\. Audience to appeal to: college students\./);
  });
});
