import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const v = await import('../src/utils/analyticsViews.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const { redirectTarget } = await import('../src/utils/legacyRoutes.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const hooksOf = (s) => [...new Set([...s.matchAll(/\buse[A-Z][A-Za-z]*(?:Query|Mutation)\b/g)].map((m) => m[0]))].sort();

// What each old Analytics page used before it became a view: its data hooks (so every number, refresh, import and recalculation is still there) and where its address now leads.
const OLD = {
  '/marketing-dashboard': { file: 'MarketingDashboardPanel', page: 'marketing-dashboard/index.js', to: '/analytics?view=metrics', hooks: ["useGetMarketingDashboardQuery"] },
  '/health-score': { file: 'HealthScorePanel', page: 'health-score/index.js', to: '/analytics?view=health', hooks: ["useCalculateHealthScoreMutation", "useGetHealthScoresQuery"] },
  '/learning': { file: 'LearningPanel', page: 'learning.js', to: '/insights?view=learning', hooks: ["useAssessCampaignsMutation", "useGetLearningApplicationsQuery", "useGetLearningLedgerQuery", "useGetLearningScorecardQuery", "useRefreshLearningLedgerMutation", "useRetryLearningProvenanceMutation"] },
  '/content-dna': { file: 'ContentDnaPanel', page: 'content-dna/index.js', to: '/insights?view=content-dna', hooks: ["useGetContentDnaPostsQuery", "useGetContentDnaQuery", "useImportContentDnaMutation", "useRefreshContentDnaMutation"] },
};

describe('which view opens', () => {
  test('Overview has Summary, All metrics and Health history; AI Insights has Insights, Learning loop and Content DNA', () => {
    assert.deepEqual(v.OVERVIEW_VIEWS.map((x) => x.key), ['summary', 'metrics', 'health']); assert.deepEqual(v.INSIGHT_VIEWS.map((x) => x.key), ['insights', 'learning', 'content-dna']);
  });
  test('an unknown or missing view opens the first one; a list value uses its first entry', () => {
    assert.equal(v.analyticsView(v.OVERVIEW_VIEWS, 'health').key, 'health'); assert.equal(v.analyticsView(v.OVERVIEW_VIEWS, 'nope').key, 'summary'); assert.equal(v.analyticsView(v.OVERVIEW_VIEWS, undefined).key, 'summary'); assert.equal(v.analyticsView(v.INSIGHT_VIEWS, ['content-dna', 'x']).key, 'content-dna');
    assert.equal(v.analyticsView(v.INSIGHT_VIEWS, 'health').key, 'insights');
  });
  test('addresses carry the view', () => { assert.equal(v.viewHref(v.OVERVIEW_BASE, 'metrics'), '/analytics?view=metrics'); assert.equal(v.viewHref(v.INSIGHTS_BASE, 'learning'), '/insights?view=learning'); });
});

describe('every old Analytics address still works and leads to its view', () => {
  for (const [from, o] of Object.entries(OLD)) {
    test(`${from} -> ${o.to}`, () => {
      const r = LEGACY_ROUTES.find((x) => x.from === from); assert.ok(r && r.redirect, from); assert.equal(r.to, o.to);
      assert.ok(existsSync(join(SRC, 'pages', o.page)), `${from} still has its page`); assert.match(read('pages/' + o.page), new RegExp(`<LegacyRedirect from="${from}"`));
      assert.equal(redirectTarget(from, {}, ''), o.to);
      const [path, qs] = o.to.split('?'); assert.equal(locate(path).item.href, path); assert.equal(NAV_SECTIONS.find((s) => s.items.some((i) => i.href === path)).key, 'analytics');
      const views = path === '/analytics' ? v.OVERVIEW_VIEWS : v.INSIGHT_VIEWS; assert.equal(v.analyticsView(views, new URLSearchParams(qs).get('view')).key, new URLSearchParams(qs).get('view'));
    });
  }
  test('saved links keep their extra parameters and hash', () => { assert.equal(redirectTarget('/marketing-dashboard', { days: '90' }, '#roas'), '/analytics?view=metrics&days=90#roas'); });
});

describe('nothing was lost: each panel keeps every data hook the old page used', () => {
  for (const [from, o] of Object.entries(OLD)) {
    test(`${o.file} has the ${o.hooks.length} hooks of ${from}`, () => { assert.deepEqual(hooksOf(read(`components/analytics/panels/${o.file}.js`)), o.hooks); });
  }
  test('panels carry only the body: no shell, no page header, no full-screen spinner, no guards of their own', () => {
    for (const o of Object.values(OLD)) { const t = read(`components/analytics/panels/${o.file}.js`); assert.ok(!/AppLayout|<PageHeader|min-h-screen/.test(t), o.file); assert.ok(!/useAuthGuard\(|useWorkspaceGuard\(/.test(t), o.file); }
  });
});

describe('the host pages and navigation', () => {
  test('Overview: waits for the address, one set of chips, marks the open view; the summary keeps its blocks', () => {
    const t = read('pages/analytics/index.js'); assert.match(t, /router\.isReady/); assert.match(t, /label="Overview views"/); assert.match(t, /id="overview-view" data-view=\{view\.key\}/);
    for (const id of ['performance', 'ai-found', 'go-deeper']) assert.match(t, new RegExp(`id="${id}"`)); assert.match(t, /<HealthBlock/);
  });
  test('AI Insights: waits for the address, one set of chips, keeps its three summary blocks and the Update insights action', () => {
    const t = read('pages/insights.js'); assert.match(t, /router\.isReady/); assert.match(t, /label="Insight views"/); assert.match(t, /id="insights-view" data-view=\{view\.key\}/);
    for (const id of ['working', 'learned']) assert.match(t, new RegExp(`id="${id}"`)); assert.match(t, /Update insights/);
  });
  test('seven tabs, nothing under More, and none of the four old addresses is a place of its own', () => {
    const an = NAV_SECTIONS.find((s) => s.key === 'analytics'); assert.deepEqual(an.items.map((i) => i.label), ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments']); assert.ok(!an.items.some((i) => i.more));
  });
  test('no screen links to an old Analytics address any more', () => {
    for (const from of Object.keys(OLD)) for (const f of ['utils/analytics.js', 'utils/home.js', 'utils/insights.js', 'components/home/Learned.js', 'components/analytics/HealthBlock.js', 'pages/analytics/content.js', 'constants/advancedTools.js']) assert.ok(!new RegExp(`['"\\x60]${from}['"\\x60?]`).test(read(f)), `${f} still links to ${from}`);
  });
});
