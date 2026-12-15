import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/creativeInsights.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const legacy = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const meta = {
  winningHook: 'pain', winningFormat: 'closeup', adsAnalyzedCount: 7, createdAt: '2026-10-01T10:00:00Z', narrative: 'Pain hooks lead.',
  supportingStats: {
    hook: { winner: 'pain', groups: [{ value: 'pain', count: 4, avgRoas: 3.2, avgCtr: 2 }, { value: 'story', count: 3, avgRoas: 1.4, avgCtr: 1 }, { value: 'desire', count: 1, avgRoas: 2.0 }] },
    format: { winner: 'closeup', groups: [{ value: 'closeup', count: 3, avgCtr: 2.4 }] },
    offer: { winner: 'none', groups: [{ value: 'none', count: 3, avgRoas: 2.5 }, { value: 'discount', count: 3, avgRoas: 1.5 }] },
    emotion: { winner: null, groups: [] },
  },
};

describe('what is working', () => {
  test('sentences name the real winner, in a fixed order, and skip attributes with no winner', () => {
    const f = c.findings('meta', meta);
    assert.deepEqual(f.map((x) => x.key), ['hook', 'format', 'offer']);
    assert.equal(f[0].text, 'Pain hooks are outperforming your other hooks'); assert.equal(f[1].text, 'Closeup creative is performing best');
    assert.equal(f[2].text, 'Plain product ads are beating promotions');
  });
  test('evidence is the report\'s own number; a comparison is made only when there is a group to compare with', () => {
    const f = c.findings('meta', meta);
    assert.equal(f[0].evidence, 'Average ROAS 3.20x, against 1.55x for the rest');
    assert.equal(f[1].evidence, 'Average CTR 2.40% across 3 ads');
    assert.equal(f[2].evidence, 'Average ROAS 2.50x, against 1.50x for the rest');
    assert.equal(c.evidenceFor(null, 'x'), null); assert.equal(c.evidenceFor({ groups: [{ value: 'a', count: 2 }] }, 'a'), null); assert.equal(c.evidenceFor({ groups: [] }, 'a'), null);
  });
  test('an older report without stats still gives its winning columns, without evidence', () => {
    const f = c.findings('meta', { winningHook: 'curiosity', winningEmotion: 'trust' });
    assert.deepEqual(f.map((x) => [x.key, x.evidence]), [['hook', null], ['emotion', null]]);
  });
  test('Google reads its own attributes; winners there are objects and booleans read as words', () => {
    const f = c.findings('google', { winningHeadlineTheme: 'social_proof', supportingStats: { headlineTheme: { winner: { value: 'social_proof', count: 3, avgCtr: 5 }, groups: [{ value: 'social_proof', count: 3, avgCtr: 5 }, { value: 'direct_cta', count: 3, avgCtr: 2 }] }, hasNumbers: { winner: { value: 'true', count: 3 }, groups: [] }, hasPrice: { winner: { value: 'false' }, groups: [] } } });
    assert.deepEqual(f.map((x) => x.text), ['Social proof headlines perform best', 'Headlines with numbers perform best', 'Ads without a price perform best']);
    assert.equal(f[0].evidence, 'Average CTR 5.00%, against 2.00% for the rest');
  });
  test('no report, no findings; at most six', () => {
    assert.deepEqual(c.findings('meta', null), []);
    const many = { supportingStats: Object.fromEntries(['hook', 'format', 'angle', 'emotion', 'offer', 'placement', 'audience', 'ctaCategory'].map((k) => [k, { winner: 'x', groups: [] }])) };
    assert.equal(c.findings('meta', many).length, 6);
  });
  test('the report line', () => { assert.match(c.reportLine(meta), /^Based on 7 ads with real results\. Updated Oct 1, 2026\.$/); assert.equal(c.reportLine({ adsAnalyzedCount: 1 }), 'Based on 1 ad with real results.'); assert.equal(c.reportLine(null), null); });
});

describe('best ads', () => {
  const rows = [
    { adName: 'A', campaignName: 'C1', performance: { roas: 1.2, ctr: 1 }, attributes: { hook: 'pain', format: 'video' } },
    { adName: 'B', campaignName: 'C2', performance: { roas: 3.1, ctr: 2 }, attributes: { hook: 'story' } },
    { adName: 'C', performance: { roas: null, ctr: 4 }, attributes: {} },
    { adName: 'D', performance: null, attributes: {} },
    { adName: 'E', performance: { roas: 0.5, ctr: 0.2 }, attributes: {} },
  ];
  test('ranked by ROAS then CTR; ads without results are left out', () => {
    assert.deepEqual(c.topAds('meta', rows).map((a) => a.name), ['B', 'A', 'E']); assert.deepEqual(c.topAds('meta', rows, 1).map((a) => a.name), ['B']);
    assert.deepEqual(c.topAds('meta', null), []); assert.deepEqual(c.topAds('meta', rows)[1].tags, ['Pain', 'Video']);
    assert.equal(c.adMetrics(c.topAds('meta', rows)[0]), 'ROAS 3.10x · CTR 2.00%'); assert.equal(c.adMetrics({ roas: null, ctr: 4 }), 'CTR 4.00%');
  });
  test('Google tags come from copy attributes', () => { assert.deepEqual(c.topAds('google', [{ adName: 'G', performance: { ctr: 3 }, attributes: { headlineTheme: 'direct_cta', hasPrice: true } }])[0].tags, ['Direct call to action', 'Shows a price']); });
});

describe('create more like this', () => {
  test('the goal names only what the report found, and the link carries the platform', () => {
    const f = c.findings('meta', meta);
    assert.equal(c.createMoreGoal('meta', f), 'Make more ads like my best performers (hook: pain, format: closeup, offer: no specific offer)');
    const href = c.createMoreHref('meta', f); assert.match(href, /^\/ads\/campaigns\?view=drafts&platform=meta&goal=Make\+more\+ads/);
    assert.equal(c.createMoreHref('google', []), '/ads/campaigns?view=drafts&platform=google'); assert.equal(c.createMoreGoal('meta', []), null);
    assert.ok(c.createMoreGoal('meta', [{ key: 'hook', label: 'hook', value: 'x'.repeat(2000) }]).length <= 1000);
  });
});

describe('the action layer and empty states', () => {
  test('only proposed actions for the chosen platform', () => {
    const a = [{ id: 1, status: 'proposed', platform: 'meta' }, { id: 2, status: 'proposed', platform: 'google' }, { id: 3, status: 'executed', platform: 'meta' }, { id: 4, status: 'proposed' }];
    assert.deepEqual(c.proposedActions('meta', a).map((x) => x.id), [1, 4]); assert.deepEqual(c.proposedActions('google', a).map((x) => x.id), [2]); assert.deepEqual(c.proposedActions('meta', null), []);
  });
  test('empty states are honest', () => {
    assert.equal(c.emptyState({ report: meta, rows: [] }), null); assert.match(c.emptyState({ report: null, rows: [] }), /Nothing learned yet/); assert.match(c.emptyState({ report: null, rows: [{}, {}] }), /2 ads are analyzed, but there is not enough real performance data/);
  });
});

describe('the page and the systems underneath', () => {
  const page = read('pages/ads/creative.js');
  test('it reads the existing reports and uses the existing refresh endpoints; no new API client', () => {
    for (const h of ['useGetCreativeDnaReportsQuery', 'useGetCreativeIntelligenceReportQuery', 'useGetGoogleAdDnaReportsQuery', 'useGetGoogleAdReportQuery', 'useGetOptimizationActionsQuery', 'useAnalyzeAllCreativesMutation', 'useGenerateCreativeDnaReportMutation', 'useAnalyzeAllGoogleAdsMutation', 'useGenerateGoogleAdDnaMutation']) assert.ok(page.includes(h), h);
  });
  test('it only reads optimization: nothing is approved or rejected from here', () => { assert.ok(!/useApproveOptimization|useRejectOptimization/.test(page)); });
  test('only the chosen platforms reports are requested', () => { assert.match(page, /skip: !organizationId \|\| google/); assert.match(page, /skip: !organizationId \|\| !google/); });
  test('the existing pages still open (inside Creative and Campaigns) and their panels know nothing of the hub', () => {
    const { LEGACY_ROUTES } = legacy;
    for (const h of ['/creative-dna', '/creative-intelligence', '/google-creative-intelligence', '/optimization']) assert.ok(LEGACY_ROUTES.some((r) => r.redirect && r.from === h), h);
    for (const f of ['CreativeDnaPanel', 'CreativeIntelligencePanel', 'GoogleCreativeIntelligencePanel', 'OptimizationPanel']) assert.ok(!/creativeInsights/.test(read(`components/ads/panels/${f}.js`)), f);
  });
  test('the Drafts form accepts a suggested goal once', () => { const s = read('components/ads/panels/CampaignBuilderPanel.js'); assert.match(s, /prefillFromQuery\(router\.query\)/); assert.match(s, /setPrefilled\(true\)/); });
});
