require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

const rich = () => ({
  geo_locations: { countries: ['US'] },
  age_min: 21, age_max: 40, genders: [1], interests: [{ id: '1' }], behaviors: [{ id: '2' }],
  custom_audiences: [{ id: '3' }], excluded_custom_audiences: [{ id: '4' }], use_lookalike: true, flexible_spec: [{}], exclusions: {},
});

describe('Meta special ad categories', () => {
  test('the declared categories are exactly Meta\'s real enum', () => {
    assert.deepEqual([...b.VALID_SPECIAL_AD_CATEGORIES].sort(), ['CREDIT', 'EMPLOYMENT', 'FINANCIAL_PRODUCTS_SERVICES', 'HOUSING', 'ISSUES_ELECTIONS_POLITICS', 'NONE', 'ONLINE_GAMBLING_AND_GAMING']);
    assert.ok(!b.VALID_SPECIAL_AD_CATEGORIES.includes('SOCIAL_ISSUES_ELECTIONS_POLITICS'), 'a value Meta never had');
    for (const c of b.VALID_SPECIAL_AD_CATEGORIES) assert.ok(b.SPECIAL_AD_CATEGORY_RULES[c], `${c} has rules`);
  });

  for (const category of ['HOUSING', 'EMPLOYMENT', 'CREDIT', 'FINANCIAL_PRODUCTS_SERVICES']) {
    test(`${category} strips every demographic and audience targeting field, keeps location`, () => {
      const out = b.sanitizeTargetingForSpecialAdCategory(rich(), category);
      for (const k of ['age_min', 'age_max', 'genders', 'interests', 'behaviors', 'custom_audiences', 'excluded_custom_audiences', 'use_lookalike', 'flexible_spec', 'exclusions']) {
        assert.ok(!(k in out), `${category} must not keep ${k}`);
      }
      assert.deepEqual(out.geo_locations, { countries: ['US'] });
    });
  }

  test('a custom-location radius below Meta\'s minimum is raised, in the unit given', () => {
    const miles = b.sanitizeTargetingForSpecialAdCategory({ geo_locations: { custom_locations: [{ latitude: 1, longitude: 1, radius: 3, distance_unit: 'mile' }] } }, 'HOUSING');
    assert.equal(miles.geo_locations.custom_locations[0].radius, 15);
    const km = b.sanitizeTargetingForSpecialAdCategory({ geo_locations: { custom_locations: [{ latitude: 1, longitude: 1, radius: 5, distance_unit: 'kilometer' }] } }, 'CREDIT');
    assert.equal(km.geo_locations.custom_locations[0].radius, 24);
    const big = b.sanitizeTargetingForSpecialAdCategory({ geo_locations: { custom_locations: [{ radius: 40, distance_unit: 'mile' }] } }, 'HOUSING');
    assert.equal(big.geo_locations.custom_locations[0].radius, 40, 'a larger radius is left alone');
  });

  test('online gambling enforces a minimum age of 18 without stripping other targeting', () => {
    const young = b.sanitizeTargetingForSpecialAdCategory({ age_min: 13, interests: [{ id: '1' }] }, 'ONLINE_GAMBLING_AND_GAMING');
    assert.equal(young.age_min, 18);
    assert.deepEqual(young.interests, [{ id: '1' }]);
    assert.equal(b.sanitizeTargetingForSpecialAdCategory({ age_min: 30 }, 'ONLINE_GAMBLING_AND_GAMING').age_min, 30);
    assert.equal(b.sanitizeTargetingForSpecialAdCategory({}, 'ONLINE_GAMBLING_AND_GAMING').age_min, 18, 'missing age_min is set, not left open');
  });

  test('NONE and politics leave targeting alone', () => {
    assert.deepEqual(b.sanitizeTargetingForSpecialAdCategory(rich(), 'NONE'), rich());
    assert.equal(b.sanitizeTargetingForSpecialAdCategory(rich(), 'ISSUES_ELECTIONS_POLITICS').interests.length, 1);
    assert.equal(b.SPECIAL_AD_CATEGORY_RULES.ISSUES_ELECTIONS_POLITICS.requiresManualMetaApproval, true);
  });

  test('an unrecognised category fails closed: location only', () => {
    assert.deepEqual(b.sanitizeTargetingForSpecialAdCategory(rich(), 'SOMETHING_NEW'), { geo_locations: { countries: ['US'] } });
    assert.deepEqual(b.sanitizeTargetingForSpecialAdCategory(rich(), undefined), { geo_locations: { countries: ['US'] } });
  });

  test('sanitising never changes the object it was given', () => {
    const input = rich();
    const before = JSON.stringify(input);
    b.sanitizeTargetingForSpecialAdCategory(input, 'HOUSING');
    assert.equal(JSON.stringify(input), before);
  });

  test('sanitising is idempotent', () => {
    for (const c of b.VALID_SPECIAL_AD_CATEGORIES) {
      const once = b.sanitizeTargetingForSpecialAdCategory(rich(), c);
      assert.deepEqual(b.sanitizeTargetingForSpecialAdCategory(once, c), once, c);
    }
  });
});
