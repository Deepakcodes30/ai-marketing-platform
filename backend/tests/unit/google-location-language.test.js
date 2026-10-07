require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const loc = require('../../src/services/googleLocation.service');

// A fake of Google's geoTargetConstants:suggest, keyed by resource name.
const PLACES = {
  2356: { id: 2356, name: 'India', canonicalName: 'India', targetType: 'Country', countryCode: 'IN', status: 'ENABLED' },
  9040185: { id: 9040185, name: 'Maharashtra', canonicalName: 'Maharashtra,India', targetType: 'State', countryCode: 'IN', status: 'ENABLED' },
  1007788: { id: 1007788, name: 'Mumbai', canonicalName: 'Mumbai,Maharashtra,India', targetType: 'City', countryCode: 'IN', status: 'ENABLED' },
  1007774: { id: 1007774, name: 'Pune', canonicalName: 'Pune,Maharashtra,India', targetType: 'City', countryCode: 'IN', status: 'ENABLED' },
  2840: { id: 2840, name: 'United States', canonicalName: 'United States', targetType: 'Country', countryCode: 'US', status: 'ENABLED' },
  777: { id: 777, name: 'Gone', canonicalName: 'Gone', targetType: 'City', countryCode: 'IN', status: 'REMOVAL_PLANNED' },
  888: { id: 888, name: 'Some DMA', canonicalName: 'Some DMA,US', targetType: 'DMA Region', countryCode: 'US', status: 'ENABLED' },
};
const post = async (body) => {
  const names = body.geoTargets?.geoTargetConstants || [];
  return { geoTargetConstantSuggestions: names.map((rn) => PLACES[rn.split('/').pop()]).filter(Boolean).map((g) => ({ geoTargetConstant: { ...g, resourceName: `geoTargetConstants/${g.id}` } })) };
};
const base = { presence: 'PRESENCE_OR_INTEREST' };
const validate = (input) => loc.validateLocationTargeting({ input: { ...base, ...input }, post });
const rejects = (input, re) => assert.rejects(() => validate(input), (e) => { assert.equal(e.statusCode ?? e.status, 400); if (re) assert.match(e.message, re); return true; });
const radius = (o = {}) => ({ address: { cityName: 'Mumbai', countryCode: 'IN' }, radius: 10, radiusUnits: 'KILOMETERS', ...o });

describe('Google geo targeting: modes', () => {
  test('an unknown mode is refused', () => rejects({ mode: 'GALAXY' }));
  test('a missing presence setting is refused', () => assert.rejects(() => loc.validateLocationTargeting({ input: { mode: 'COUNTRIES', targets: [{ id: 2356 }] }, post })));
  test('countries mode accepts a country', async () => assert.equal((await validate({ mode: 'COUNTRIES', targets: [{ id: 2356 }] })).targets[0].name, 'India'));
  test('countries mode refuses a city (it would quietly target the wrong thing)', () => rejects({ mode: 'COUNTRIES', targets: [{ id: 1007788 }] }));
  test('cities mode refuses a whole country', () => rejects({ mode: 'CITIES', targets: [{ id: 2356 }] }));
  test('states mode refuses a city', () => rejects({ mode: 'STATES', targets: [{ id: 1007788 }] }));
  test('cities mode accepts cities, and unknown Google types are not silently dropped', async () => {
    assert.equal((await validate({ mode: 'CITIES', targets: [{ id: 1007788 }, { id: 1007774 }] })).targets.length, 2);
    assert.equal((await validate({ mode: 'CITIES', targets: [{ id: 888 }] })).targets.length, 1);
  });
  test('no targets in a place mode is refused', () => rejects({ mode: 'CITIES', targets: [] }));
  test('the same place targeted and excluded is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 1007788 }], exclusions: [{ id: 1007788 }] }, /not both/));
  test('a removed place is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 777 }] }));
  test('a place Google does not know is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 123456789 }] }));
  test('a malformed place id is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 'abc' }] }));
  test('the client cannot choose the name or type: Google\'s are used', async () => {
    const r = await validate({ mode: 'CITIES', targets: [{ id: 1007788, name: 'Fake', targetType: 'City', canonicalName: 'Fake' }] });
    assert.equal(r.targets[0].name, 'Mumbai');
  });
  test('more than 50 targets is refused', () => rejects({ mode: 'CITIES', targets: Array.from({ length: 51 }, (_, i) => ({ id: 1000 + i })) }));
  test('more than 50 exclusions is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 1007788 }], exclusions: Array.from({ length: 51 }, (_, i) => ({ id: 2000 + i })) }));
  test('an exclusion of a valid place is carried through', async () => assert.equal((await validate({ mode: 'COUNTRIES', targets: [{ id: 2840 }], exclusions: [{ id: 888 }] })).exclusions.length, 1));
});

describe('Google geo targeting: worldwide', () => {
  test('needs an explicit acknowledgement', () => rejects({ mode: 'WORLDWIDE' }, /Confirm/));
  test('is fine once acknowledged, with a warning', async () => assert.ok((await validate({ mode: 'WORLDWIDE', acknowledgeWorldwide: true })).warnings.length > 0));
  test('cannot be mixed with specific places', () => rejects({ mode: 'WORLDWIDE', acknowledgeWorldwide: true, targets: [{ id: 2356 }] }));
  test('"true" as a string is not an acknowledgement', () => rejects({ mode: 'WORLDWIDE', acknowledgeWorldwide: 'true' }));
});

describe('Google geo targeting: radius', () => {
  test('a valid radius is accepted', async () => assert.equal((await validate({ mode: 'RADIUS', proximities: [radius()] })).proximities.length, 1));
  test('needs at least one area', () => rejects({ mode: 'RADIUS', proximities: [] }));
  test('under 1 km is refused', () => rejects({ mode: 'RADIUS', proximities: [radius({ radius: 0.5 })] }));
  test('0.5 miles is under 1 km, 0.7 miles is not', async () => {
    await rejects({ mode: 'RADIUS', proximities: [radius({ radius: 0.5, radiusUnits: 'MILES' })] });
    await validate({ mode: 'RADIUS', proximities: [radius({ radius: 0.7, radiusUnits: 'MILES' })] });
  });
  test('over 500 km / 300 miles is refused', async () => {
    await rejects({ mode: 'RADIUS', proximities: [radius({ radius: 501 })] });
    await rejects({ mode: 'RADIUS', proximities: [radius({ radius: 301, radiusUnits: 'MILES' })] });
  });
  test('the limits themselves are allowed', async () => {
    await validate({ mode: 'RADIUS', proximities: [radius({ radius: 500 })] });
    await validate({ mode: 'RADIUS', proximities: [radius({ radius: 300, radiusUnits: 'MILES' })] });
  });
  for (const bad of [NaN, 'abc', null, undefined, Infinity]) test(`a non-numeric radius (${bad}) is refused`, () => rejects({ mode: 'RADIUS', proximities: [radius({ radius: bad })] }));
  test('units are required', () => rejects({ mode: 'RADIUS', proximities: [radius({ radiusUnits: undefined })] }));
  test('a two-letter country is required', () => rejects({ mode: 'RADIUS', proximities: [radius({ address: { cityName: 'Mumbai', countryCode: 'India' } })] }));
  test('an address with no city, postcode or street is refused', () => rejects({ mode: 'RADIUS', proximities: [radius({ address: { countryCode: 'IN' } })] }));
  test('radius cannot be mixed with chosen places', () => rejects({ mode: 'RADIUS', targets: [{ id: 1007788 }], proximities: [radius()] }));
  test('a radius in a place mode is refused', () => rejects({ mode: 'CITIES', targets: [{ id: 1007788 }], proximities: [radius()] }));
  test('more than 20 radius areas is refused', () => rejects({ mode: 'RADIUS', proximities: Array.from({ length: 21 }, () => radius()) }));
});

describe('Google geo targeting: what is sent to Google', () => {
  test('targets, radius and exclusions become criteria; exclusions are negative', async () => {
    const lt = await validate({ mode: 'COUNTRIES', targets: [{ id: 2840 }], exclusions: [{ id: 888 }] });
    const c = loc.buildLocationCriteria({ campaignResourceName: 'customers/1/campaigns/-2', locationTargeting: lt });
    assert.equal(c.length, 2);
    assert.equal(c.filter((x) => x.negative).length, 1);
    assert.equal(c[0].location.geoTargetConstant, 'geoTargetConstants/2840');
  });
  test('the presence setting is always stated explicitly', async () => {
    const lt = await validate({ mode: 'COUNTRIES', targets: [{ id: 2356 }], presence: 'PRESENCE' });
    assert.deepEqual(loc.geoTargetTypeSetting(lt), { positiveGeoTargetType: 'PRESENCE' });
  });
  test('search results only include enabled places of the kind asked for', async () => {
    const out = await loc.searchLocations({ post: async () => ({ geoTargetConstantSuggestions: Object.values(PLACES).map((g) => ({ geoTargetConstant: { ...g, resourceName: `geoTargetConstants/${g.id}` } })) }), query: 'in', kind: 'COUNTRY' });
    assert.ok(out.length > 0 && out.every((p) => p.targetType === 'Country' && p.status === 'ENABLED'));
  });
  test('a one-character search and a bad country code are refused', async () => {
    await assert.rejects(() => loc.searchLocations({ post, query: 'a' }));
    await assert.rejects(() => loc.searchLocations({ post, query: 'ab', countryCode: 'India' }));
  });
});

describe('Google language targeting', () => {
  const builder = require('../../src/services/googleCampaignBuilder.service');
  const realPost = axios.post;
  const stub = (answers) => { const sent = []; axios.post = async (url, body) => { sent.push(body.query); return { data: { results: answers(body.query) } }; }; return sent; };
  test('looks the language up from Google by code (never a hardcoded id)', async () => {
    const sent = stub(() => [{ languageConstant: { resourceName: 'languageConstants/1019' } }]);
    try { assert.equal(await builder.resolveLanguageConstant({}, '123', 'fr'), 'languageConstants/1019'); } finally { axios.post = realPost; }
    assert.match(sent[0], /code = 'fr'/);
    assert.match(sent[0], /targetable = true/);
  });
  test('an unknown language falls back to English', async () => {
    stub((q) => (q.includes("'xx'") ? [] : [{ languageConstant: { resourceName: 'languageConstants/1000' } }]));
    try { assert.equal(await builder.resolveLanguageConstant({}, '123', 'xx'), 'languageConstants/1000'); } finally { axios.post = realPost; }
  });
  test('nothing found at all gives null, not a made-up id', async () => {
    stub(() => []);
    try { assert.equal(await builder.resolveLanguageConstant({}, '123', 'xx'), null); } finally { axios.post = realPost; }
  });
  test('a quote in the language code cannot break out of the query', async () => {
    const sent = stub(() => []);
    try { await builder.resolveLanguageConstant({}, '123', "en' OR '1'='1"); } finally { axios.post = realPost; }
    assert.ok(!/code = 'en' OR '1'='1'/.test(sent[0]), sent[0]);
  });
});
