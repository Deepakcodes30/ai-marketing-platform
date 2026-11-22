require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { checkClaims, claimNotes } = require('../../src/services/qualityJudge/claims');

const product = { name: 'Roam Backpack', description: 'Waterproof laptop backpack, 25L.', usp: 'Hidden charger pocket', price: 1999, features: ['Padded straps'], benefits: ['Keeps gear dry'], variants: [{ name: 'Large', price: 2499 }] };
const facts = { product, brandProfile: { usp: 'Free shipping on every order' }, organization: { description: 'We sell travel gear.' }, ownWords: '' };
const copy = (...texts) => ({ hookText: texts[0], captions: texts.slice(1).map((text) => ({ platform: 'instagram', text })) });
const types = (r) => r.blocked.map((c) => c.type);

describe('the claim guard: every promise must be backed by the business\'s own facts', () => {
  test('a clean post with only verified facts raises nothing', () => {
    const r = checkClaims(copy('Keep your laptop dry', 'The Roam Backpack is waterproof, with padded straps and a hidden charger pocket.'), facts);
    assert.deepEqual(r.blocked, []);
  });
  test('a price that is the real price (or a variant price) is fine; an invented one is blocked', () => {
    assert.deepEqual(checkClaims('Only ₹1,999 for the Roam Backpack.', facts).blocked, []);
    assert.deepEqual(checkClaims('The Large is Rs. 2499.', facts).blocked, []);
    assert.deepEqual(types(checkClaims('Now just ₹999!', facts)), ['price']);
  });
  test('an invented discount, guarantee, deadline, award, statistic or delivery promise is blocked', () => {
    assert.deepEqual(types(checkClaims('Get 30% off today.', facts)), ['discount']);
    assert.ok(types(checkClaims('Backed by our 30-day money-back guarantee.', facts)).includes('guarantee'));
    assert.ok(types(checkClaims('Today only - ends tonight!', facts)).includes('deadline'));
    assert.deepEqual(types(checkClaims('Our award-winning design.', facts)), ['award']);
    assert.deepEqual(types(checkClaims('Loved by 10,000 happy customers.', facts)), ['statistic']);
    assert.deepEqual(types(checkClaims('Next-day delivery across India.', facts)), ['delivery']);
  });
  test('an offer the brand profile does state (free shipping) is supported', () => {
    assert.deepEqual(checkClaims('Free shipping on every order.', facts).blocked, []);
    assert.deepEqual(types(checkClaims('Free returns for 60 days.', facts)).includes('offer'), true);
  });
  test('what the person wrote in their own brief is theirs to claim', () => {
    const own = { ...facts, ownWords: 'Diwali sale: 20% off, ends Sunday' };
    assert.deepEqual(checkClaims('Diwali sale: 20% off, ends Sunday.', own).blocked, []);
    assert.deepEqual(types(checkClaims('Diwali sale: 25% off.', own)), ['discount']);
  });
  test('an invented customer quote is blocked; urgency words only warn', () => {
    assert.deepEqual(types(checkClaims('"This bag changed how I travel every single week" - Priya', facts)), ['testimonial']);
    const r = checkClaims('Selling fast - grab yours.', facts);
    assert.deepEqual(r.blocked, []); assert.equal(r.warnings[0].type, 'urgency');
  });
  test('each finding says where it is and why, and the notes tell the writer what to do', () => {
    const r = checkClaims(copy('Hook', 'Get 30% off today'), facts);
    assert.equal(r.blocked[0].where, 'instagram'); assert.match(r.blocked[0].reason, /not in the product facts/);
    assert.match(claimNotes(r)[0], /Remove or rewrite/);
  });
  test('the same claim twice is reported once', () => { assert.equal(checkClaims(copy('50% off now', '50% off now'), facts).blocked.length, 1); });
});
