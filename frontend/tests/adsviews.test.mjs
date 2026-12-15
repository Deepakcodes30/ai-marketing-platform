import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const v = await import('../src/utils/adsViews.js');
const { LEGACY_ROUTES } = await import('../src/constants/legacyRoutes.js');
const { redirectTarget } = await import('../src/utils/legacyRoutes.js');
const { NAV_SECTIONS, locate } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const hooksOf = (s) => [...new Set([...s.matchAll(/\buse[A-Z][A-Za-z]*(?:Query|Mutation)\b/g)].map((m) => m[0]))].sort();

// What each old Ads page used before it became a view: its data hooks (so every list, form, generator, approval and delete is still there) and where its address now leads.
const OLD = {
  '/meta-ads': { file: 'MetaAdsPanel', to: '/ads/campaigns?view=manage&platform=meta', hooks: ["useDetectAnomaliesMutation", "useDisconnectMetaAdAccountMutation", "useDismissAnomalyMutation", "useGenerateAnomalyRecommendationMutation", "useGenerateMissingRecommendationsMutation", "useGetAnomaliesQuery", "useGetCampaignMonitoringQuery", "useGetMetaAdAccountsQuery", "useGetMetaAdsConnectUrlMutation", "useGetMetaAdsDashboardQuery", "useGetMetaAdsSpendTrendQuery", "useGetMetaAudiencesQuery", "useGetMetaCampaignsQuery", "useGetMetaPixelsQuery", "useSetPrimaryMetaPixelMutation", "useSyncMetaAdsNowMutation"] },
  '/google-ads': { file: 'GoogleAdsPanel', to: '/ads/campaigns?view=manage&platform=google', hooks: ["useDisconnectGoogleAdAccountMutation", "useGetGoogleAdAccountsQuery", "useGetGoogleAdsConnectUrlMutation", "useGetGoogleAdsDashboardQuery", "useGetGoogleAdsSpendTrendQuery", "useGetGoogleCampaignsQuery", "useSyncGoogleAdsNowMutation"] },
  '/campaign-planner': { file: 'CampaignPlannerPanel', to: '/ads/campaigns?view=plans', hooks: ["useDeleteCampaignPlanMutation", "useDeleteGoogleCampaignPlanMutation", "useGenerateCampaignPlanMutation", "useGenerateGoogleCampaignPlanMutation", "useGetCampaignPlansQuery", "useGetCreativeDnaReportsQuery", "useGetGoogleAdAccountsQuery", "useGetGoogleCampaignPlansQuery", "useGetMetaAdAccountsQuery"] },
  '/campaign-builder': { file: 'CampaignBuilderPanel', to: '/ads/campaigns?view=drafts', hooks: ["useAddSelectedTestVariationsMutation", "useApproveCampaignDraftMutation", "useApproveGoogleCampaignDraftMutation", "useCheckGoogleYoutubeVideosMutation", "useCreateGoogleConversionActionMutation", "useGenerateCampaignDraftMutation", "useGenerateCreativeMutation", "useGenerateGoogleCampaignDraftMutation", "useGenerateTestMatrixMutation", "useGetAvailableCreativesQuery", "useGetBrandProfileQuery", "useGetCampaignDraftsQuery", "useGetCampaignPlansQuery", "useGetCarouselsQuery", "useGetCreativeDnaReportsQuery", "useGetCreativesQuery", "useGetEligibleGoogleCreativesQuery", "useGetEligiblePagesQuery", "useGetExistingPostsQuery", "useGetGoogleAdAccountsQuery", "useGetGoogleAdDnaReportsQuery", "useGetGoogleAudiencesQuery", "useGetGoogleCampaignDraftsQuery", "useGetGoogleCampaignPlansQuery", "useGetGoogleConversionSetupQuery", "useGetMetaAdAccountsQuery", "useGetOrganizationQuery", "useGetProductsQuery", "useGetVideosQuery", "useLazyGetGoogleConversionActionTagQuery", "useLazyGetGoogleLocationSearchQuery", "useRebuildRemovedGoogleCampaignPartsMutation", "useRegenerateCreativeMutation", "useRegenerateDraftAdCreativeMutation", "useRejectCampaignDraftMutation", "useRejectGoogleCampaignDraftMutation", "useRetryGoogleAiMaxMutation", "useRetryGoogleAssetAutomationMutation", "useRetryGoogleConversionGoalMutation", "useSetDraftAdExistingPostMutation", "useUpdateDraftAdCreativeMutation", "useUpdateDraftAdDestinationMutation", "useUpdateDraftAdSetMutation", "useUpdateDraftBudgetMutation", "useUpdateGoogleAdFinalUrlMutation", "useUpdateGoogleAssetGroupMutation", "useUpdateGoogleDraftKeywordsMutation", "useUpdateGoogleNegativeKeywordsMutation"] },
  '/optimization': { file: 'OptimizationPanel', to: '/ads/campaigns?view=optimization', hooks: ["useApproveOptimizationActionMutation", "useGetActionOutcomesQuery", "useGetOptimizationActionsQuery", "useGetOptimizationReviewsQuery", "useGetOptimizationSettingsQuery", "useGetOptimizationThresholdsQuery", "useMeasureActionOutcomesMutation", "useRejectOptimizationActionMutation", "useUpdateOptimizationSettingMutation"] },
  '/ad-copy': { file: 'AdCopyPanel', to: '/ads/creative?view=copy&platform=meta', hooks: ["useBulkCreateAdCopiesMutation", "useDeleteAdCopyMutation", "useGenerateAdCopyMutation", "useGenerateVariantSetMutation", "useGetAdCopiesQuery", "useGetHooksQuery", "useGetProductsQuery", "useUpdateAdCopyMutation"] },
  '/creative-intelligence': { file: 'CreativeIntelligencePanel', to: '/ads/creative?view=analysis&platform=meta', hooks: ["useAnalyzeAllCreativesMutation", "useGetCreativeIntelligenceReportQuery"] },
  '/creative-dna': { file: 'CreativeDnaPanel', to: '/ads/creative?view=dna&platform=meta', hooks: ["useGenerateCreativeDnaReportMutation", "useGetCreativeDnaReportsQuery"] },
  '/google-creative-intelligence': { file: 'GoogleCreativeIntelligencePanel', to: '/ads/creative?view=analysis&platform=google', hooks: ["useAnalyzeAllGoogleAdsMutation", "useGenerateGoogleAdDnaMutation", "useGetGoogleAdDnaReportsQuery", "useGetGoogleAdReportQuery"] },
  '/google-intelligence': { file: 'GoogleSearchIntelligencePanel', to: '/ads/insights?view=search&platform=google', hooks: ["useApplyGoogleProposalMutation", "useDismissGoogleProposalMutation", "useGenerateGoogleProposalsMutation", "useGetGoogleAdAccountsQuery", "useGetGoogleCreativeIntelligenceViewQuery", "useGetGoogleIntelligenceOverviewQuery", "useGetGoogleProposalsQuery", "useGetGoogleSearchTermsQuery", "useSyncGoogleIntelligenceMutation"] },
};

describe('which view opens', () => {
  test('Campaigns has five views, Creative four, Insights two; Running opens first', () => {
    assert.deepEqual(v.CAMPAIGN_VIEWS.map((x) => x.key), ['running', 'manage', 'plans', 'drafts', 'optimization']);
    assert.deepEqual(v.CREATIVE_VIEWS.map((x) => x.key), ['summary', 'copy', 'analysis', 'dna']);
    assert.deepEqual(v.INSIGHT_VIEWS.map((x) => x.key), ['summary', 'search']);
  });
  test('a view that exists for one platform only is hidden for the other', () => {
    assert.deepEqual(v.viewsFor(v.CREATIVE_VIEWS, 'meta').map((x) => x.key), ['summary', 'copy', 'analysis', 'dna']);
    assert.deepEqual(v.viewsFor(v.CREATIVE_VIEWS, 'google').map((x) => x.key), ['summary', 'analysis']);
    assert.deepEqual(v.viewsFor(v.INSIGHT_VIEWS, 'meta').map((x) => x.key), ['summary']); assert.deepEqual(v.viewsFor(v.INSIGHT_VIEWS, 'google').map((x) => x.key), ['summary', 'search']);
  });
  test('an unknown, missing or wrong-platform view opens the first one', () => {
    assert.equal(v.adsView(v.CAMPAIGN_VIEWS, 'plans', 'meta').key, 'plans'); assert.equal(v.adsView(v.CAMPAIGN_VIEWS, 'nope', 'meta').key, 'running'); assert.equal(v.adsView(v.CAMPAIGN_VIEWS, undefined, 'meta').key, 'running'); assert.equal(v.adsView(v.CAMPAIGN_VIEWS, ['drafts', 'x'], 'meta').key, 'drafts');
    assert.equal(v.adsView(v.CREATIVE_VIEWS, 'copy', 'google').key, 'summary'); assert.equal(v.adsView(v.CREATIVE_VIEWS, 'dna', 'google').key, 'summary'); assert.equal(v.adsView(v.INSIGHT_VIEWS, 'search', 'meta').key, 'summary');
  });
  test('Optimization is the one general view; every other Campaigns view belongs to the chosen platform', () => {
    assert.deepEqual(v.generalViews().map((x) => x.key), ['optimization']); assert.deepEqual(v.platformViews().map((x) => x.key), ['running', 'manage', 'plans', 'drafts']);
    assert.equal(v.adsView(v.CAMPAIGN_VIEWS, 'optimization', 'google').key, 'optimization'); assert.equal(v.adsView(v.CAMPAIGN_VIEWS, 'optimization', 'meta').general, true);
  });
  test('addresses carry the view and, only when it matters, the platform', () => {
    assert.equal(v.viewHref('campaigns', 'plans', null), '/ads/campaigns?view=plans'); assert.equal(v.viewHref('creative', 'dna', 'meta'), '/ads/creative?view=dna&platform=meta');
  });
});

describe('every old Ads address still works and leads to its view', () => {
  for (const [from, o] of Object.entries(OLD)) {
    test(`${from} -> ${o.to}`, () => {
      const r = LEGACY_ROUTES.find((x) => x.from === from); assert.ok(r && r.redirect, from); assert.equal(r.to, o.to);
      assert.ok(existsSync(join(SRC, 'pages', from.slice(1) + (from === '/google-intelligence' ? '.js' : '/index.js'))), `${from} still has its page`);
      assert.match(read('pages' + from + (from === '/google-intelligence' ? '.js' : '/index.js')), new RegExp(`<LegacyRedirect from="${from}"`));
      assert.equal(redirectTarget(from, {}, ''), o.to);
    });
  }
  test('saved links keep their extra parameters (a plan to build, a campaign to open)', () => {
    assert.equal(redirectTarget('/campaign-builder', { platform: 'google', plan: '9', account: '2' }, ''), '/ads/campaigns?view=drafts&platform=google&plan=9&account=2');
    assert.equal(redirectTarget('/meta-ads', { id: '5' }, '#c5'), '/ads/campaigns?view=manage&platform=meta&id=5#c5');
  });
  test('each destination is a page in Ads and a real view of it', () => {
    for (const o of Object.values(OLD)) {
      const [path, qs] = o.to.split('?'); const q = new URLSearchParams(qs); const area = path.split('/')[2];
      assert.equal(locate(path).item.href, path); assert.equal(NAV_SECTIONS.find((s) => s.items.some((i) => i.href === path)).key, 'ads');
      const views = { campaigns: v.CAMPAIGN_VIEWS, creative: v.CREATIVE_VIEWS, insights: v.INSIGHT_VIEWS }[area];
      assert.equal(v.adsView(views, q.get('view'), q.get('platform') || 'meta').key, q.get('view'), o.to);
    }
  });
});

describe('nothing was lost: each panel keeps every data hook the old page used', () => {
  for (const [from, o] of Object.entries(OLD)) {
    test(`${o.file} has the ${o.hooks.length} hooks of ${from}`, () => {
      const t = read(`components/ads/panels/${o.file}.js`); assert.deepEqual(hooksOf(t), o.hooks);
    });
  }
  test('panels carry only the body: no shell, no page header, no full-screen spinner, no guards of their own', () => {
    for (const o of Object.values(OLD)) { const t = read(`components/ads/panels/${o.file}.js`); assert.ok(!/AppLayout|<PageHeader|min-h-screen/.test(t), o.file); assert.ok(!/useAuthGuard\(|useWorkspaceGuard\(/.test(t), o.file); }
  });
});

describe('the host pages', () => {
  const hosts = { 'pages/ads/campaigns.js': ['Campaign views', 'CAMPAIGN_VIEWS', 'campaign-view'], 'pages/ads/creative.js': ['Creative views', 'CREATIVE_VIEWS', 'creative-view'], 'pages/ads/insights.js': ['Insight views', 'INSIGHT_VIEWS', 'insights-view'] };
  for (const [f, [label, list, id]] of Object.entries(hosts)) {
    test(`${f}: waits for the address, chooses the view from it, marks the open one`, () => {
      const t = read(f); assert.match(t, /router\.isReady/); assert.match(t, new RegExp(`label="${label}"`)); assert.match(t, new RegExp(list)); assert.match(t, new RegExp(`id="${id}" data-view=\\{view\\.key\\}`)); assert.match(t, /<AdsPage/);
    });
  }
  test('Campaigns is Meta | Google | Optimization; Creative and Insights keep their platform switch', () => {
    const c = read('pages/ads/campaigns.js'); assert.match(c, /<CampaignScopeTabs /); assert.ok(!/<PlatformSwitch/.test(c)); assert.match(c, /\{!general && <ViewChips /); assert.match(c, /<CampaignPlannerPanel platform=\{platform\} \/>/); assert.match(c, /<CampaignBuilderPanel platform=\{platform\} \/>/); assert.match(c, /optimization: <OptimizationPanel \/>/); assert.match(read('pages/ads/creative.js'), /switcher=\{<PlatformSwitch \/>\}/); assert.match(read('pages/ads/insights.js'), /switcher=\{<PlatformSwitch \/>\}/);
  });
  test('the view chips are links that keep the page where it is (no scroll jump) and mark the open view', () => { const t = read('components/common/ViewChips.js'); assert.match(t, /scroll=\{false\}/); assert.match(t, /aria-current/); });
});

describe('Ads navigation', () => {
  test('Overview, Campaigns, Creative, Insights are the tabs; there is no More dropdown (Create campaign is the page button)', () => {
    const ads = NAV_SECTIONS.find((s) => s.key === 'ads');
    assert.deepEqual(ads.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Campaigns', 'Creative', 'Insights']); assert.equal(ads.items.filter((i) => i.more).length, 0);
  });
  test('no screen links to an old Ads address any more', () => {
    for (const from of Object.keys(OLD)) for (const f of ['utils/ads.js', 'utils/home.js', 'utils/analytics.js', 'utils/settingsHub.js']) assert.ok(!new RegExp(`['"\\x60]${from}['"\\x60?]`).test(read(f)), `${f} still links to ${from}`);
  });
});

describe('Campaigns: platform first, Optimization beside the platforms', () => {
  const tabs = read('components/ads/CampaignScopeTabs.js');
  test('the top row lists Meta, Google, then the general views; each tab is a real address that marks the open one', () => {
    assert.match(tabs, /AD_PLATFORMS\.map/); assert.match(tabs, /\.\.\.general\.map/); assert.match(tabs, /aria-current=\{scope === t\.key/); assert.match(tabs, /<Link /);
  });
  test('moving between Meta and Google keeps the view; coming from Optimization lands on Running; Optimization carries no platform', () => {
    const c = read('pages/ads/campaigns.js');
    assert.match(c, /const platformView = general \? 'running' : view\.key/); assert.match(c, /hrefForPlatform=\{\(p\) => viewHref\('campaigns', platformView, p\)\}/); assert.match(c, /hrefForGeneral=\{\(g\) => viewHref\('campaigns', g\.key, null\)\}/);
    assert.equal(v.viewHref('campaigns', 'plans', 'google'), '/ads/campaigns?view=plans&platform=google'); assert.equal(v.viewHref('campaigns', 'optimization', null), '/ads/campaigns?view=optimization');
  });
  test('Plans and Drafts show the chosen platform only: they take it as a prop and then draw no Meta | Google tabs of their own', () => {
    for (const f of ['CampaignPlannerPanel', 'CampaignBuilderPanel']) {
      const t = read(`components/ads/panels/${f}.js`); assert.match(t, /platform: fixedPlatform/); assert.match(t, /const platform = fixedPlatform \|\| ownPlatform/); assert.match(t, /\{!fixedPlatform && <PlatformTabs /);
    }
  });
});
