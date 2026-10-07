require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

describe('lookalike audiences', () => {
  test('defaults are safe', () => {
    assert.deepEqual(b.validateLookalikeSpec(true), { sourceType: 'WEBSITE_VISITORS', ratio: 1 });
    assert.deepEqual(b.validateLookalikeSpec(undefined), { sourceType: 'WEBSITE_VISITORS', ratio: 1 });
  });
  test('an unknown source type falls back rather than being sent to Meta', () => {
    assert.equal(b.validateLookalikeSpec({ sourceType: 'EVERYONE' }).sourceType, 'WEBSITE_VISITORS');
  });
  test('ratio must be a whole number from 1 to 10', () => {
    for (const bad of [0, 11, -1, 2.5, '3', null, NaN]) assert.equal(b.validateLookalikeSpec({ ratio: bad }).ratio, 1, String(bad));
    for (const ok of [1, 5, 10]) assert.equal(b.validateLookalikeSpec({ ratio: ok }).ratio, ok);
  });
  test('high-value purchasers get a positive threshold', () => {
    assert.equal(b.validateLookalikeSpec({ sourceType: 'HIGH_VALUE_PURCHASERS' }).highValueThreshold, 50);
    assert.equal(b.validateLookalikeSpec({ sourceType: 'HIGH_VALUE_PURCHASERS', highValueThreshold: -5 }).highValueThreshold, 50);
    assert.equal(b.validateLookalikeSpec({ sourceType: 'HIGH_VALUE_PURCHASERS', highValueThreshold: 120 }).highValueThreshold, 120);
    assert.equal('highValueThreshold' in b.validateLookalikeSpec({ sourceType: 'WEBSITE_VISITORS', highValueThreshold: 9 }), false);
  });
});

describe('placements', () => {
  test('automatic placement adds no restriction and removes any old one', () => {
    const out = b.applyPlacementTargeting({ geo_locations: {}, publisher_platforms: ['facebook'], facebook_positions: ['feed'] }, 'AUTOMATIC');
    assert.deepEqual(out, { geo_locations: {} });
  });
  test('Reels and Story set exactly their positions and replace earlier ones', () => {
    const reels = b.applyPlacementTargeting({ facebook_positions: ['feed'], device_platforms: ['desktop'] }, 'REELS');
    assert.deepEqual(reels.facebook_positions, ['facebook_reels']);
    assert.deepEqual(reels.instagram_positions, ['reels']);
    assert.ok(!('device_platforms' in reels));
    assert.deepEqual(b.applyPlacementTargeting({}, 'STORY').instagram_positions, ['story']);
  });
  test('an unknown placement fails to "no restriction", never to something arbitrary', () => {
    assert.deepEqual(b.applyPlacementTargeting({ geo_locations: {} }, 'MARS'), { geo_locations: {} });
  });
  test('Reels only accepts vertical video; Story accepts vertical video or image', () => {
    const v = (over) => ({ adName: 'A', aspect: '9:16', sourceType: 'video', ...over });
    assert.deepEqual(b.checkPlacementCompatibility('AUTOMATIC', [v({ aspect: '1:1' })]), []);
    assert.deepEqual(b.checkPlacementCompatibility('REELS', [v()]), []);
    assert.equal(b.checkPlacementCompatibility('REELS', [v({ aspect: '1:1' })]).length, 1);
    assert.equal(b.checkPlacementCompatibility('REELS', [v({ sourceType: 'creative' })]).length, 1);
    assert.deepEqual(b.checkPlacementCompatibility('STORY', [v({ sourceType: 'creative' })]), []);
    assert.equal(b.checkPlacementCompatibility('STORY', [v({ sourceType: 'carousel' })]).length, 1);
    assert.equal(b.checkPlacementCompatibility('REELS', [v(), v({ aspect: '1:1', adName: 'B' })]).length, 1, 'one problem per offending ad');
  });
});

describe('ad variants', () => {
  const ad = (over) => ({ creativeSourceType: 'creative', creativeSourceId: 1, headline: 'H', primaryText: 'P', ...over });
  test('exact duplicates collapse, ignoring case and spacing in the headline', () => {
    const out = b.normalizeAdVariants({ ads: [ad(), ad({ headline: ' h ' }), ad({ headline: 'Other' })] }, 10);
    assert.equal(out.length, 2);
  });
  test('the number of ads is capped', () => {
    const many = Array.from({ length: 12 }, (_, i) => ad({ headline: `H${i}` }));
    assert.ok(b.normalizeAdVariants({ ads: many }, b.MAX_ADS_PER_AD_SET).length <= b.MAX_ADS_PER_AD_SET);
  });
  test('junk entries are dropped', () => {
    assert.equal(b.normalizeAdVariants({ ads: [null, 'x', 5, ad()] }, 10).length, 1);
    assert.equal(b.normalizeAdVariants({}, 10).length, 0);
  });
});
