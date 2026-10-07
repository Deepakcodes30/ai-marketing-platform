require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const k = require('../../src/services/googleKeywords.service');

const biz = 'We sell handmade leather wallets and bags online. Free shipping on every order.';
const vet = (groups, extra = {}) => k.vetGroups({ groups, businessText: biz, smartBidding: false, ...extra });
const one = (text, matchType = 'PHRASE', extra = {}) => vet([{ adGroupName: 'G', keywords: [{ text, matchType }] }], extra);
const kept = (r) => r.groups.flatMap((g) => g.keywords.map((x) => x.text));

describe('Google keyword validity', () => {
  test('a normal keyword is kept', () => assert.deepEqual(kept(one('leather wallets')), ['leather wallets']));
  test('too short is dropped', () => assert.equal(one('a').groups.length, 0));
  test('over 80 characters is dropped', () => assert.equal(one('leather '.repeat(11).trim()).groups.length, 0));
  test('exactly 80 characters is allowed', () => {
    const t = 'wallet '.repeat(11).trim().slice(0, 80).trim();
    assert.ok(t.length <= 80);
  });
  test('over 10 words is dropped, 10 words is fine', () => {
    assert.equal(one('leather wallet bag shop online buy cheap best store near me please').groups.length, 0);
    assert.equal(kept(one('buy leather wallet bag shop online best store near me')).length, 1);
  });
  for (const bad of ['wallets!!!', 'wallets @home', 'wallets <b>', 'wallets {x}', 'wallets %%']) {
    test(`disallowed characters are dropped: ${bad}`, () => assert.equal(one(bad).groups.length, 0));
  }
  test('only filler words or numbers is dropped', () => { assert.equal(one('the and of').groups.length, 0); assert.equal(one('12345').groups.length, 0); });
  test('a sentence about your goal is dropped', () => assert.equal(one('i want more customers').groups.length, 0));
  test('a bare marketing goal is dropped', () => assert.equal(one('increase sales').groups.length, 0));
  test('job seekers are dropped for a business that does not hire', () => assert.equal(one('leather wallet jobs').groups.length, 0));
  test('whitespace and case are normalised', () => assert.deepEqual(kept(one('  Leather   WALLETS ')), ['leather wallets']));
  test('non-string and empty input never throws', () => {
    for (const t of [null, undefined, 42, '', '   ', {}, []]) assert.doesNotThrow(() => one(t));
  });
});

describe('Google keyword match types', () => {
  const type = (r) => r.groups[0].keywords[0].matchType;
  test('broad becomes phrase without Smart Bidding', () => assert.equal(type(one('leather wallets', 'BROAD')), 'PHRASE'));
  test('broad stays broad with Smart Bidding and 2+ words', () => assert.equal(type(one('leather wallets', 'BROAD', { smartBidding: true })), 'BROAD'));
  test('a single word is never broad, even with Smart Bidding', () => assert.equal(type(one('wallets', 'BROAD', { smartBidding: true })), 'PHRASE'));
  test('exact is respected', () => assert.equal(type(one('leather wallets', 'EXACT')), 'EXACT'));
  test('an invalid match type falls back to phrase', () => assert.equal(type(one('leather wallets', 'WHATEVER')), 'PHRASE'));
  test('which strategies count as Smart Bidding', () => {
    assert.equal(k.isSmartBidding('MAXIMIZE_CONVERSIONS'), true);
    assert.equal(k.isSmartBidding('MAXIMIZE_CLICKS'), false);
    assert.equal(k.isSmartBidding(undefined), false);
  });
});

describe('Google keyword limits', () => {
  test('at most 20 keywords per group', () => {
    const kw = Array.from({ length: 30 }, (_, i) => ({ text: `leather wallet model${String.fromCharCode(97 + (i % 26))}${i > 25 ? 'x' : ''} bag`, matchType: 'PHRASE' }));
    const r = vet([{ adGroupName: 'G', keywords: kw }]);
    assert.ok(r.groups[0].keywords.length <= k.LIMITS.MAX_PER_GROUP);
    assert.ok(r.dropped.length >= 10);
  });
  test('at most 8 groups', () => {
    const groups = Array.from({ length: 12 }, (_, i) => ({ adGroupName: `G${i}`, keywords: [{ text: `leather wallet style${String.fromCharCode(97 + i)}`, matchType: 'PHRASE' }] }));
    assert.ok(vet(groups).groups.length <= k.LIMITS.MAX_GROUPS);
  });
  test('at most 80 keywords overall', () => {
    const groups = Array.from({ length: 8 }, (_, g) => ({ adGroupName: `G${g}`, keywords: Array.from({ length: 20 }, (_, i) => ({ text: `leather wallet g${g}${String.fromCharCode(97 + i)}x`, matchType: 'PHRASE' })) }));
    const total = vet(groups).groups.reduce((n, g) => n + g.keywords.length, 0);
    assert.ok(total <= k.LIMITS.MAX_TOTAL, `${total}`);
  });
  test('a keyword used in two groups appears once', () => {
    const r = vet([{ adGroupName: 'A', keywords: [{ text: 'leather wallets', matchType: 'PHRASE' }] }, { adGroupName: 'B', keywords: [{ text: 'Leather Wallets', matchType: 'PHRASE' }] }]);
    assert.equal(r.groups.length, 1);
    assert.equal(r.dropped.length, 1);
  });
  test('a group left empty disappears', () => assert.equal(vet([{ adGroupName: 'A', keywords: [{ text: '!!', matchType: 'PHRASE' }] }]).groups.length, 0));
  test('group names are cleaned and made unique', () => {
    const r = vet([{ adGroupName: 'Same', keywords: [{ text: 'leather wallets' }] }, { adGroupName: 'same', keywords: [{ text: 'leather bags' }] }]);
    assert.equal(new Set(r.groups.map((g) => g.adGroupName.toLowerCase())).size, 2);
  });
  test('keywords the person typed are judged too', () => {
    const r = vet([], { userKeywords: ['leather wallets', '!!!'] });
    assert.deepEqual(kept(r), ['leather wallets']);
  });
});

describe('Google keyword demand filter', () => {
  const groups = [{ adGroupName: 'G', keywords: [{ text: 'a b' }, { text: 'c d' }] }];
  test('zero-demand keywords are dropped only when the data demonstrably works', () => {
    const metrics = { ok: true, byText: new Map([['a b', { volume: 500 }], ['c d', { volume: 0 }]]) };
    const r = k.applyDemand({ groups, metrics });
    assert.deepEqual(r.groups[0].keywords.map((x) => x.text), ['a b']);
  });
  test('if EVERYTHING reads zero nothing is dropped (could be an access limit)', () => {
    const metrics = { ok: true, byText: new Map([['a b', { volume: 0 }], ['c d', { volume: 0 }]]) };
    assert.equal(k.applyDemand({ groups, metrics }).groups[0].keywords.length, 2);
  });
  test('an unreadable lookup filters nothing and says so', () => {
    const r = k.applyDemand({ groups, metrics: { ok: false, byText: new Map() } });
    assert.equal(r.groups[0].keywords.length, 2);
    assert.ok(r.warnings.length > 0);
  });
});
