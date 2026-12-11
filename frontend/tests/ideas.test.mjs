import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const i = await import('../src/utils/ideas.js');
const c = await import('../src/utils/createContent.js');
const g = await import('../src/utils/generated.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const idea = { id: 12, contentType: 'problem_solution', format: 'carousel', archetype: 'comparison', angle: 'The rainy-commute stress test', audience: 'Frequent flyers', insight: 'Waterproofing beats size', desiredEmotion: 'relief', productName: 'Roam Backpack', pillarName: 'Education', evidence: ['Waterproof laptop backpack'], status: 'suggested' };

describe('an idea becomes the start of a piece', () => {
  test('its format decides what is made: carousel, video, otherwise a post', () => {
    assert.equal(i.typeForIdea({ format: 'carousel' }), 'carousel'); assert.equal(i.typeForIdea({ format: 'video' }), 'video');
    for (const f of ['image', 'story', 'text', undefined]) assert.equal(i.typeForIdea({ format: f }), 'post');
  });
  test('its content type suggests a goal, and unknown ones fall back to awareness', () => {
    assert.equal(i.goalForIdea({ contentType: 'educational' }), 'education'); assert.equal(i.goalForIdea({ contentType: 'offer_promotion' }), 'conversion');
    assert.equal(i.goalForIdea({ contentType: 'behind_the_scenes' }), 'community'); assert.equal(i.goalForIdea({ contentType: 'nonsense' }), 'awareness'); assert.equal(i.goalForIdea(null), 'awareness');
    for (const t of ['problem_solution', 'myth_busting', 'social_proof', 'comparison', 'storytelling', 'how_to', 'product_showcase']) assert.ok(c.GOALS.some((x) => x.key === i.goalForIdea({ contentType: t })), t);
  });
  test('the form is filled from the idea: subject, goal, idea id, and the product and pillar found by name in the person\'s own lists', () => {
    const p = i.ideaToForm(idea, { products: [{ id: 4, name: 'roam backpack' }, { id: 5, name: 'City Tote' }], pillars: [{ id: 2, name: 'Education' }] });
    assert.deepEqual(p, { type: 'carousel', goal: 'conversion', promo: 'The rainy-commute stress test', opportunityId: '12', productId: '4', pillarId: '2', archetype: 'comparison', platforms: [] });
  });
  test('no match leaves product and pillar empty; a long angle is cut to the engine\'s limit; a post gets the default platforms', () => {
    const p = i.ideaToForm({ ...idea, format: 'text', angle: 'x'.repeat(500) }, { products: [], pillars: [], defaultPlatforms: ['instagram'] });
    assert.equal(p.productId, ''); assert.equal(p.pillarId, ''); assert.ok(p.promo.length <= c.TOPIC_LIMITS.post.max); assert.ok(p.promo.endsWith('…')); assert.deepEqual(p.platforms, ['instagram']); assert.equal(p.archetype, '');
    assert.equal(c.promoProblem('post', p.promo), null);
  });
  test('only ideas not yet used or dismissed are offered, a handful at most', () => {
    const list = [{ id: 1, status: 'used' }, { id: 2, status: 'suggested' }, { id: 3, status: 'dismissed' }, { id: 4, status: 'approved' }, ...Array.from({ length: 8 }, (_, k) => ({ id: 10 + k, status: 'suggested' }))];
    assert.deepEqual(i.offerable(list).map((x) => x.id), [2, 4, 10, 11, 12]); assert.deepEqual(i.offerable(undefined), []);
  });
});

describe('the idea travels with the request', () => {
  const form = { type: 'post', goal: 'conversion', promo: 'The rainy-commute stress test', opportunityId: '12', platforms: ['instagram'] };
  test('every first request carries the idea id; without an idea there is no such field', () => {
    assert.equal(c.requestFor(form).args.opportunityId, 12); assert.equal(c.requestFor({ ...form, type: 'carousel' }).args.opportunityId, 12); assert.equal(c.requestFor({ ...form, type: 'video' }).args.opportunityId, 12);
    assert.equal(c.captionsRequest(form, 3).opportunityId, 12); assert.equal(c.carouselCaptionRequest(form, []).opportunityId, 12);
    assert.ok(!('opportunityId' in c.requestFor({ ...form, opportunityId: '' }).args));
  });
  test('a saved script keeps the idea it was written from', () => {
    const parts = { hook: 'h', scenes: [{ visual: 'v', voiceover: 'o', duration: '0-3s' }], cta: 'c' };
    assert.equal(g.scriptToSave(parts, { scriptType: 'reels', topic: 't', opportunityId: 12 }).opportunityId, 12);
    assert.ok(!('opportunityId' in g.scriptToSave(parts, { scriptType: 'reels', topic: 't' })));
  });
});

describe('where it shows', () => {
  test('the ideas panel sits under the first question, is hidden until asked for, and uses the engine\'s own endpoints', () => {
    const panel = read('components/content/create/IdeasPanel.js'); const api = read('store/api/contentOpportunityApi.js'); const page = read('pages/content/create.js');
    assert.match(panel, /useState\(false\)/); assert.match(panel, /Use this idea/); assert.match(panel, /<CreditCost action="opportunity_generate"/);
    assert.match(api, /content-opportunities\/generate/); assert.match(api, /content-opportunities`/);
    assert.match(page, /<IdeasPanel/); assert.match(page, /<TypeStep onPick=\{pick\} \/>\s*<IdeasPanel/); assert.match(page, /storeIdea\(idea\)/);
  });
  test('the form shows which idea it is built on and lets the person drop it', () => {
    const s = read('components/content/create/DetailsStep.js'); assert.match(s, /id="idea-card"/); assert.match(s, /Write without this idea/);
  });
  test('the script review and the video\'s own review are shown', () => {
    assert.match(read('components/content/create/Results.js'), /id="script-review"/); assert.match(read('components/content/library/VideosPanel.js'), /video\.qualityStatus/);
  });
});

describe('dismissing and deleting ideas', () => {
  test('the dismissed ones are those the person said no to, and they are never offered', async () => {
    const ideasU = await import('../src/utils/ideas.js');
    const list = [{ id: 1, status: 'suggested' }, { id: 2, status: 'dismissed' }, { id: 3, status: 'used' }, { id: 4, status: 'dismissed' }, null];
    assert.deepEqual(ideasU.dismissedIdeas(list).map((i) => i.id), [2, 4]);
    assert.deepEqual(ideasU.offerable(list).map((i) => i.id), [1]);
    assert.deepEqual(ideasU.dismissedIdeas(undefined), []);
  });
  test('the panel can dismiss, bring back and delete (after asking), and a viewer is not offered them', () => {
    const panel = read('components/content/create/IdeasPanel.js'); const api = read('store/api/contentOpportunityApi.js');
    assert.match(panel, /Not for me/); assert.match(panel, /'dismissed'/); assert.match(panel, /Bring back/); assert.match(panel, /'suggested'/); assert.match(panel, /Delete for good/);
    assert.match(panel, /canEdit/); assert.match(panel, /role/);
    assert.match(api, /method: 'DELETE'/); assert.match(api, /content-opportunities\/\$\{opportunityId\}/);
  });
});
