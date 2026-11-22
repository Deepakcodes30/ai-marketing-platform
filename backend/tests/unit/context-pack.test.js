require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildPack, matchProductInTopic, missingProductFacts } = require('../../src/services/contextPack.service');

const org = { name: 'Roam', industry: 'Retail', country: 'India', businessType: 'D2C', businessStage: 'Growing', currency: 'INR', description: 'Travel gear.' };
const prod = (id, name, over = {}) => ({ id, name, description: `${name} description`, price: 1999, features: ['f1'], benefits: ['b1'], images: ['u'], variants: [], ...over });
const persona = (id, name, over = {}) => ({ id, name, isPrimary: false, goals: ['g'], painPoints: ['p'], ...over });
const ctx = (over = {}) => ({
  organization: org, brandProfile: null, brandVoice: { id: 4, wordsToUse: ['calm'] }, products: [prod(1, 'Roam Backpack'), prod(2, 'City Tote'), prod(3, 'Duffel')],
  latestImport: null, contentPillars: [{ id: 1, name: 'Education', objective: 'teach' }, { id: 2, name: 'Stories', objective: 'tell' }],
  personas: [persona(10, 'Frequent flyer', { isPrimary: true }), persona(11, 'Student')], latestCustomerLanguageReport: null,
  competitors: [{ id: 1, name: 'Rival', reports: [{ createdAt: new Date(), analyzedData: { positioningSummary: 'cheap', offers: [] } }] }],
  activeGoals: [{ id: 1, metric: 'revenue', targetValue: 1000, checkins: [] }, { id: 2, metric: 'leads', targetValue: 5, checkins: [] }, { id: 3, metric: 'roas', targetValue: 3, checkins: [] }],
  latestStrategy: { id: 5 }, latestContentStrategy: { id: 6 }, availability: { accounts: 'lots of detail' }, ...over,
});
const pack = (request, over, task = 'social_post') => buildPack({ organizationId: 1, task, request, context: ctx(over) });

describe('task context packs: one source of truth, a narrow view for each task', () => {
  test('only the chosen product appears, with its facts; the rest of the catalogue is left out', async () => {
    const p = await pack({ topic: 'Spring launch', productId: undefined, productName: 'City Tote' });
    assert.match(p.text, /City Tote/); assert.doesNotMatch(p.text, /Roam Backpack|Duffel/);
    assert.equal(p.selection.productId, 2); assert.equal(p.selection.productSource, 'named');
  });
  test('a product named in the topic is picked up; no product means none is forced', async () => {
    const hit = await pack({ topic: 'Why the Duffel beats a suitcase' });
    assert.equal(hit.selection.productId, 3); assert.equal(hit.selection.productSource, 'matched_from_topic');
    const none = await pack({ topic: 'Five packing tips' });
    assert.equal(none.selection.productId, null); assert.match(none.text, /No product is selected for this piece/); assert.doesNotMatch(none.text, /No products have been added/);
  });
  test('the audience is the chosen persona, else the primary one, and only that one is sent', async () => {
    const primary = await pack({ topic: 'x' });
    assert.equal(primary.selection.personaId, 10); assert.equal(primary.audienceSpecificity, 'primary'); assert.doesNotMatch(primary.text, /Student/);
    const low = await pack({ topic: 'x' }, { personas: [persona(11, 'Student')] });
    assert.equal(low.audienceSpecificity, 'low'); assert.match(low.text, /No main audience is set/);
    const none = await pack({ topic: 'x' }, { personas: [] });
    assert.equal(none.audienceSpecificity, 'low'); assert.ok(none.notes.some((n) => n.code === 'NO_AUDIENCE'));
  });
  test('competitor reports and connected-account detail are not sent to a post; goals are capped', async () => {
    const p = await pack({ topic: 'x' });
    assert.doesNotMatch(p.text, /Rival|lots of detail/);
    assert.equal(p.sources.goalIds.length, 2);
  });
  test('the person\'s own choices come first, and their words are labelled as direction, not fact', async () => {
    const p = await pack({ topic: 'Spring launch', objective: 'conversion', tone: 'Playful', cta: 'Shop now', hookStyle: 'Question', direction: 'Mention the rainy season' });
    assert.ok(p.text.startsWith('This request'));
    assert.match(p.text, /Goal: drive sales or sign-ups/); assert.match(p.text, /Tone: Playful/); assert.match(p.text, /Call to action: Shop now/);
    assert.match(p.text, /their words, not a verified business fact/);
  });
  test('a chosen product with facts missing is flagged, never invented', async () => {
    const bare = prod(2, 'City Tote', { description: null, features: [], benefits: null, price: null, images: [] });
    assert.deepEqual(missingProductFacts(bare), ['description', 'features', 'benefits', 'price', 'photos']);
    const p = await pack({ topic: 'x', productName: 'City Tote' }, { products: [bare] });
    const note = p.notes.find((n) => n.code === 'PRODUCT_FACTS_MISSING');
    assert.ok(note); assert.match(note.message, /Add them under Products/);
  });
  test('whole-word matching: "tote" inside another word does not pick a product', () => {
    assert.equal(matchProductInTopic([prod(1, 'Tote')], 'Our promoter loves it'), null);
    assert.equal(matchProductInTopic([prod(1, 'Tote')], 'The tote is back').id, 1);
  });
  test('unknown tasks are refused; the pack carries the brand voice and the facts the claim guard needs', async () => {
    await assert.rejects(() => pack({ topic: 'x' }, {}, 'nonsense'));
    const p = await pack({ topic: 'Spring', direction: 'Say 20% off' });
    assert.equal(p.brandVoice.id, 4); assert.match(p.facts.ownWords, /20% off/);
  });
});
