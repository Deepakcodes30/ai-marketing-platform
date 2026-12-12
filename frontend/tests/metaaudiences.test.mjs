import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const t = await import('../src/utils/metaAudiences.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('saying an audience in words', () => {
  test('kinds', () => {
    assert.equal(t.kindLabel('WEBSITE'), 'Website visitors'); assert.equal(t.kindLabel('lookalike'), 'Lookalike'); assert.equal(t.kindLabel('CUSTOM'), 'Customer list');
    assert.equal(t.kindLabel('SOMETHING_NEW'), 'Something new'); assert.equal(t.kindLabel(null), 'Audience'); assert.equal(t.kindLabel(''), 'Audience');
  });
  test('sizes - only a real count is shown as one', () => {
    assert.equal(t.sizeLabel(12400), 'about 12,400 people');
    for (const v of [null, undefined, 0, -1, '', 'x']) assert.equal(t.sizeLabel(v), 'Size not reported');
  });
  test('count', () => { assert.equal(t.countLabel(1), '1 audience'); assert.equal(t.countLabel(0), '0 audiences'); assert.equal(t.countLabel(3), '3 audiences'); });
  test('the ones the campaign builder made', () => { assert.ok(t.isAutoManaged({ name: 'Website visitors (last 180 days) - auto-managed' })); assert.ok(!t.isAutoManaged({ name: 'My list' })); assert.ok(!t.isAutoManaged(null)); });
});

describe('one account\'s audiences', () => {
  const all = [{ id: 1, adAccountId: 1, name: 'b' }, { id: 2, adAccountId: 2, name: 'x' }, { id: 3, adAccount: { id: 1 }, name: 'a' }, { id: 4, adAccountId: 1, name: null }];
  test('only the account\'s own, by name, whichever way the account is given', () => assert.deepEqual(t.forAccount(all, 1).map((a) => a.id), [4, 3, 1]));
  test('nothing, or not a list, gives an empty list', () => { assert.deepEqual(t.forAccount(undefined, 1), []); assert.deepEqual(t.forAccount([], 1), []); assert.deepEqual(t.forAccount(null, 1), []); });
  test('does not change the list it was given', () => { const copy = JSON.stringify(all); t.forAccount(all, 1); assert.equal(JSON.stringify(all), copy); });
});

describe('the screen', () => {
  const src = read('../src/components/ads/panels/MetaAdsPanel.js');
  test('shown only for a connected account, read-only, from the existing endpoint', () => {
    assert.match(src, /account\.status === 'connected' && <AudiencesList/); assert.match(src, /useGetMetaAudiencesQuery/);
    assert.ok(!/Mutation\(\)[^;]*[Aa]udience/.test(src));
  });
  test('a sync refreshes the list', () => assert.match(read('../src/store/api/metaAdsApi.js'), /getMetaAudiences: builder\.query\(\{[\s\S]*?providesTags: \['MetaCampaign'\]/));
});
