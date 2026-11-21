import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const s = await import('../src/utils/strategyHub.js');
const nav = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

describe('strategySummary', () => {
  test('none -> empty (also for missing/odd data, and when only the marketing section exists)', () => {
    for (const bad of [undefined, null, [], 'x', {}, { current: null }, { current: {} }, { current: { marketing: { positioning: 'x' }, content: null }, versions: [] }]) assert.deepEqual(s.strategySummary(bad), { state: 'empty' });
  });
  test('the content section of the current version is the one in use, with its date and frequency', () => {
    const data = { current: { content: { frequency: ' 5 posts a week ' }, contentAt: '2026-09-15T00:00:00Z' }, versions: [{ content: {} }, { content: {} }, { marketing: {} }] };
    const r = s.strategySummary(data);
    assert.equal(r.state, 'set'); assert.equal(r.frequency, '5 posts a week'); assert.equal(r.count, 2); assert.match(r.updated, /Sep 1[45], 2026/);
  });
  test('a content section without a frequency or date still counts as set', () => { const r = s.strategySummary({ current: { content: {} } }); assert.equal(r.state, 'set'); assert.equal(r.frequency, null); assert.equal(r.count, 0); });
});

describe('pillarSummary', () => {
  test('none or nameless -> empty', () => { for (const bad of [undefined, [], [{ id: 1, name: '  ' }], [null]]) assert.equal(s.pillarSummary(bad).state, 'empty'); });
  test('count and up to six names, with the remainder counted', () => {
    const r = s.pillarSummary(Array.from({ length: 9 }, (_, i) => ({ id: i, name: `P${i}` })));
    assert.equal(r.count, 9); assert.equal(r.names.length, 6); assert.equal(r.more, 3); assert.equal(s.pillarSummary([{ id: 1, name: ' A ' }]).names[0], 'A');
  });
});

describe('voiceSummary', () => {
  test('null, empty or all-blank profile is "not set" - a saved but empty profile gives the AI nothing to follow', () => {
    for (const bad of [null, undefined, {}, { wordsToUse: [], emotionalTone: '  ', alwaysRules: [''] }]) assert.equal(s.voiceSummary(bad).state, 'empty');
  });
  test('any one real field makes it set; lists are trimmed to five; rules are counted', () => {
    assert.equal(s.voiceSummary({ emotionalTone: 'Warm' }).state, 'set');
    const r = s.voiceSummary({ wordsToUse: ['a', 'b', 'c', 'd', 'e', 'f'], wordsToAvoid: ['x'], alwaysRules: ['r1'], neverRules: ['r2', 'r3'], formattingRules: ['f1'], emotionalTone: 'Warm', sentenceStyle: 'Short' });
    assert.deepEqual([r.tone, r.style, r.wordsToUse.length, r.wordsToAvoid.length, r.rules], ['Warm', 'Short', 5, 1, 4]);
  });
});

describe('readiness', () => {
  const set = { state: 'set' }; const empty = { state: 'empty' };
  test('nothing is said until all three have loaded (no false "not set up")', () => { assert.equal(s.readiness({ strategy: set, pillars: null, voice: set }), null); assert.equal(s.readiness({}), null); });
  test('all set / some missing, naming the missing ones', () => {
    assert.match(s.readiness({ strategy: set, pillars: set, voice: set }), /All three are set/);
    const m = s.readiness({ strategy: empty, pillars: set, voice: empty }); assert.match(m, /Not set up yet: Strategy, Voice\./); assert.match(m, /still works/);
  });
});

describe('the three parts', () => {
  test('each points at the page that edits it (the strategy is the one Strategy page)', () => { assert.deepEqual(s.STRATEGY_PARTS.map((p) => [p.key, p.href]), [['strategy', '/strategy#content'], ['pillars', '/content-pillars'], ['voice', '/brand-voice']]); });
  test('every "used for" line says it is automatic', () => { for (const p of s.STRATEGY_PARTS) assert.match(p.usedFor, /automatically/); });
});

describe('navigation: they are behind Content, not primary', () => {
  const content = nav.NAV_SECTIONS.find((x) => x.key === 'content'); const settings = nav.NAV_SECTIONS.find((x) => x.key === 'settings');
  test('Strategy & voice and the three editors are under Content > More; none is a tab or a sidebar row', () => {
    for (const h of ['/content/strategy', '/content-pillars', '/brand-voice']) { const i = content.items.find((x) => x.href === h); assert.ok(i && i.more, h); }
    assert.ok(!content.items.some((x) => x.href === '/content-strategy'), 'the old Content Strategy page is now part of Strategy');
    assert.deepEqual(nav.PRIMARY_SECTION_KEYS, ['home', 'content', 'ads', 'inbox', 'analytics']);
  });
  test('they are no longer listed under Settings, and each page is in exactly one section', () => {
    for (const h of ['/strategy', '/content-pillars', '/brand-voice']) assert.ok(!settings.items.some((x) => x.href === h), h);
    const seen = new Set(); for (const sec of nav.NAV_SECTIONS) for (const i of sec.items) { assert.ok(!seen.has(i.href), i.href); seen.add(i.href); }
  });
  test('their pages highlight Content, including nested pillar pages', () => {
    for (const p of ['/content/strategy', '/content-pillars', '/content-pillars/new', '/content-pillars/[id]', '/brand-voice']) assert.equal(nav.sectionForPath(p).key, 'content', p);
    assert.equal(nav.subNavFor('/content-pillars/[id]').current.href, '/content-pillars');
  });
  test('Settings still has the rest', () => { for (const h of ['/brand', '/products', '/social-accounts', '/profile', '/business-brain', '/personas', '/competitors', '/customer-language', '/workspace']) assert.ok(settings.items.some((x) => x.href === h), h); });
});

describe('the page', () => {
  const page = read('pages/content/strategy.js');
  test('only reads: the three existing queries, scoped to the active organization, no mutations or data stores', () => {
    for (const q of ['useGetStrategyQuery', 'useGetContentPillarsQuery', 'useGetBrandVoiceQuery']) assert.match(page, new RegExp(q));
    assert.doesNotMatch(page, /Mutation|useState|localStorage/); assert.match(page, /skip: !organizationId/); assert.match(page, /useAuthGuard/); assert.match(page, /useWorkspaceGuard/);
  });
  test('each failing card is local and offers "Try again"', () => { assert.match(page, /state\.refetch\(\)/); assert.match(page, /<ErrorState onRetry/); });
  test('the old strategy pages redirect to Strategy, which can do everything they did; the other two editors are untouched', () => {
    for (const r of ['marketing-strategy', 'content-strategy']) assert.match(read(`pages/${r}/index.js`), new RegExp(`<LegacyRedirect from="/${r}" />`));
    assert.match(read('pages/strategy/index.js'), /useGenerateContentStrategyMutation/); assert.match(read('pages/strategy/index.js'), /useGenerateMarketingStrategyMutation/);
    assert.match(read('pages/brand-voice/index.js'), /useUpsertBrandVoiceMutation/); assert.ok(read('pages/content-pillars/index.js').length > 500);
  });
  test('Create links to the page', () => { assert.match(read('pages/content/create.js'), /href="\/content\/strategy"/); });
});
