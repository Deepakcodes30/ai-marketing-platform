import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const a = await import('../src/utils/analytics.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const legacy = await import('../src/constants/legacyRoutes.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const dash = {
  revenue: { value: 30000, source: 'Meta + Google' }, spend: { value: 12500, source: 'Meta + Google' }, roas: { value: 2.4 }, cac: { value: null, note: 'Customers are not tracked' }, leads: { value: 7 },
  conversionRate: { value: 3.25 }, organicGrowth: { value: 140, source: 'Instagram' }, health: { activeAnomalyCount: 2, pendingOptimizationCount: 1 },
};

describe('metrics', () => {
  test('the overview shows four numbers, formatted; unknown ones stay unknown', () => {
    const t = a.overviewTiles(dash); assert.deepEqual(t.map((x) => [x.key, x.value]), [['revenue', '30,000'], ['spend', '12,500'], ['roas', '2.40x'], ['leads', '7']]);
    assert.deepEqual(a.overviewTiles(null).map((x) => x.value), [null, null, null, null]); assert.deepEqual(a.overviewTiles({ roas: { value: null }, spend: { value: '' } }).map((x) => x.value), [null, null, null, null]);
  });
  test('zero is a real number, not "not yet"', () => { assert.equal(a.overviewTiles({ leads: { value: 0 } })[3].value, '0'); assert.equal(a.hasAnyNumber(a.overviewTiles({ leads: { value: 0 } })), true); assert.equal(a.hasAnyNumber(a.overviewTiles({})), false); });
  test('the ads tab has six, with notes carried through', () => {
    const t = a.adsTiles(dash); assert.deepEqual(t.map((x) => x.key), ['spend', 'revenue', 'roas', 'cac', 'leads', 'conversionRate']); assert.equal(t[3].value, null); assert.equal(t[3].note, 'Customers are not tracked'); assert.equal(t[5].value, '3.25%');
  });
  test('attention lists only what is non-zero, with where to go', () => {
    assert.deepEqual(a.attentionLinks(dash).map((x) => [x.key, x.href]), [['anomalies', '/ads/insights'], ['optimization', '/ads/campaigns?view=optimization']]);
    assert.match(a.attentionLinks(dash)[0].label, /^2 unusual changes in your ads$/); assert.match(a.attentionLinks(dash)[1].label, /^1 suggested change is waiting/);
    assert.deepEqual(a.attentionLinks({ health: { activeAnomalyCount: 0, pendingOptimizationCount: 0 } }), []); assert.deepEqual(a.attentionLinks(null), []);
  });
});

describe('content', () => {
  const posts = [{ id: 1, caption: 'Alpha post. More.', platform: 'instagram', publishedAt: '2026-09-01', rateLabel: 'Engagement rate', engagementRate: 0.042, saves: 9, verdict: 'BETTER' }, { id: 2, caption: '', platform: 'facebook', engagementRate: 0.1 }, { id: 3, caption: 'No rate', engagementRate: null }];
  test('best posts by engagement rate, rates shown as percentages, posts without a rate left out', () => {
    const s = a.contentSummary({ headline: 'H', loop: { statement: 'S', finalPosts: 5, verdicts: { better: 3, similar: 1, worse: 1 } }, analysis: { postsCompared: 4 } }, posts);
    assert.deepEqual(s.top.map((p) => p.id), [2, 1]); assert.equal(s.top[0].text, '(no caption)'); assert.equal(s.top[1].rate, 'Engagement rate: 4.2%'); assert.equal(s.top[1].verdict, 'better'); assert.equal(s.measuredCount, 2);
    assert.deepEqual(s.verdicts, { better: 3, similar: 1, worse: 1, finalPosts: 5 }); assert.equal(s.headline, 'H'); assert.equal(s.postsCompared, 4);
  });
  test('nothing in, nothing out', () => { const s = a.contentSummary(null, null); assert.deepEqual(s.top, []); assert.equal(s.verdicts, null); assert.equal(s.headline, null); assert.equal(s.measuredCount, 0); });
});

describe('audience and reports', () => {
  test('personas, the winning audience and growth', () => {
    const s = a.audienceSummary({ personas: [{ id: 1, name: 'Busy parents', description: 'Short on time. Wants quick wins.' }, { id: 2 }], dna: [{ winningAudience: 'Parents 28-40' }], dashboard: dash });
    assert.equal(s.personaCount, 1); assert.deepEqual(s.personas[0], { id: 1, name: 'Busy parents', summary: 'Short on time.' }); assert.equal(s.winningAudience, 'Parents 28-40'); assert.equal(s.growth, '+140 followers in the last 30 days'); assert.equal(s.growthSource, 'Instagram');
  });
  test('missing data stays missing', () => { const s = a.audienceSummary({}); assert.deepEqual([s.personaCount, s.winningAudience, s.growth], [0, null, null]); assert.equal(a.audienceSummary({ dashboard: { organicGrowth: { value: -5 } } }).growth, '-5 followers in the last 30 days'); });
  test('reports: latest five weekly, latest three audits, one sentence each', () => {
    const weekly = Array.from({ length: 7 }, (_, i) => ({ id: i, periodStart: '2026-09-01', periodEnd: '2026-09-07', whatHappened: 'Reach grew. Then more.', whatToDoNext: 'Post more carousels!' }));
    const r = a.reportsSummary({ weekly, audits: [{ id: 1, createdAt: '2026-09-02', overallScore: 61 }, { id: 2, createdAt: '2026-08-02' }, {}, {}] });
    assert.equal(r.weekly.length, 5); assert.equal(r.weekly[0].happened, 'Reach grew.'); assert.equal(r.weekly[0].period, 'Sep 1, 2026 to Sep 7, 2026'); assert.equal(r.audits.length, 3); assert.equal(r.audits[0].score, 61); assert.equal(r.audits[1].score, null);
    assert.deepEqual(a.reportsSummary({}), { weekly: [], audits: [] });
  });
});

describe('navigation and the old pages', () => {
  const an = NAV_SECTIONS.find((s) => s.key === 'analytics');
  test('Analytics opens on Overview with Content, Ads, Audience, AI Insights and Reports', () => {
    assert.equal(an.href, '/analytics'); assert.deepEqual(an.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments']);
  });
  test('every old Analytics page is still reachable (under More, or redirected to Analytics → Reports)', () => {
    const to = { '/marketing-dashboard': '/analytics?view=metrics', '/health-score': '/analytics?view=health', '/learning': '/insights?view=learning', '/content-dna': '/insights?view=content-dna' };
    for (const [h, dest] of Object.entries(to)) { const r = legacy.LEGACY_ROUTES.find((x) => x.redirect && x.from === h); assert.ok(r && r.to === dest, h); assert.ok(an.items.some((i) => i.href === dest.split('?')[0] && !i.more), `${h} opens a tab`); assert.ok(!an.items.some((i) => i.href === h)); }
    assert.ok(!an.items.some((i) => i.more), 'nothing is left under More');
  });
  test('Home metric tiles open the matching Analytics tab', () => { const h = read('utils/home.js'); for (const p of ['/analytics/content', '/analytics/ads', '/analytics/audience']) assert.ok(h.includes(`href: '${p}'`), p); });
  test('the pages only read; no mutation is imported', () => { for (const f of ['overview', 'content', 'ads', 'audience', 'reports']) { const s = read(f === 'overview' ? 'pages/analytics/index.js' : `pages/analytics/${f}.js`); assert.ok(!/Mutation/.test(s), f); } assert.ok(!/Mutation/.test(read('components/analytics/AnalyticsPage.js'))); });
  test('they are guarded and the old pages do not know about the workspace', () => {
    assert.match(read('components/analytics/AnalyticsPage.js'), /useAuthGuard/); assert.match(read('components/analytics/AnalyticsPage.js'), /useWorkspaceGuard/);
    for (const f of ['pages/marketing-dashboard/index.js', 'pages/weekly-reports/index.js', 'pages/health-score/index.js', 'pages/experiments/index.js']) assert.ok(!/utils\/analytics/.test(read(f)), f);
  });
});
