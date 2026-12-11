import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import AdsPage from '../../components/ads/AdsPage';
import PlatformSwitch, { usePlatform } from '../../components/ads/PlatformSwitch';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import AdCopyPanel from '../../components/ads/panels/AdCopyPanel';
import CreativeIntelligencePanel from '../../components/ads/panels/CreativeIntelligencePanel';
import CreativeDnaPanel from '../../components/ads/panels/CreativeDnaPanel';
import GoogleCreativeIntelligencePanel from '../../components/ads/panels/GoogleCreativeIntelligencePanel';
import { CREATIVE_VIEWS, viewsFor, adsView, viewHref } from '../../utils/adsViews';
import Section from '../../components/home/Section';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { useGetCreativeDnaReportsQuery, useGenerateCreativeDnaReportMutation } from '../../store/api/creativeDnaApi';
import { useGetCreativeIntelligenceReportQuery, useAnalyzeAllCreativesMutation } from '../../store/api/creativeIntelligenceApi';
import { useGetGoogleAdDnaReportsQuery, useGenerateGoogleAdDnaMutation, useGetGoogleAdReportQuery, useAnalyzeAllGoogleAdsMutation } from '../../store/api/googleCreativeIntelligenceApi';
import { useGetOptimizationActionsQuery } from '../../store/api/optimizationApi';
import { creativeCards, platformLabel } from '../../utils/ads';
import { findings, reportLine, topAds, adMetrics, createMoreHref, proposedActions, emptyState } from '../../utils/creativeInsights';
import CreditCost from '../../components/common/CreditCost';

const msg = (r) => (r && r.error && ((r.error.data && r.error.data.message) || 'Something went wrong. Please try again.')) || null;

// What the AI has learned about your ads' creative, as sentences: what is working, which ads lead, what to make next, what to approve. The Creative DNA,
// Creative Intelligence and Optimization systems keep running underneath; this page only shows their conclusions.
function CreativeSummary({ platform }) {
  const google = platform === 'google';
  const label = platformLabel(platform);
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const home = useGetHomeSummaryQuery(organizationId, skip);
  // Only the chosen platform's reports are requested.
  const metaDna = useGetCreativeDnaReportsQuery(organizationId, { skip: !organizationId || google });
  const metaAds = useGetCreativeIntelligenceReportQuery(organizationId, { skip: !organizationId || google });
  const googleDna = useGetGoogleAdDnaReportsQuery(organizationId, { skip: !organizationId || !google });
  const googleAds = useGetGoogleAdReportQuery(organizationId, { skip: !organizationId || !google });
  const actions = useGetOptimizationActionsQuery(organizationId, skip);
  const [analyzeMeta, { isLoading: analyzingMeta }] = useAnalyzeAllCreativesMutation();
  const [dnaMeta, { isLoading: dnaMetaLoading }] = useGenerateCreativeDnaReportMutation();
  const [analyzeGoogle, { isLoading: analyzingGoogle }] = useAnalyzeAllGoogleAdsMutation();
  const [dnaGoogle, { isLoading: dnaGoogleLoading }] = useGenerateGoogleAdDnaMutation();
  const [problem, setProblem] = useState(null);

  const dna = google ? googleDna : metaDna;
  const adsReport = google ? googleAds : metaAds;
  const report = dna.data && dna.data.reports ? dna.data.reports[0] : null;
  const rows = adsReport.data ? adsReport.data.rows || [] : [];
  const items = findings(platform, report);
  const best = topAds(platform, rows);
  const waiting = proposedActions(platform, actions.data && actions.data.actions);
  const refreshing = analyzingMeta || dnaMetaLoading || analyzingGoogle || dnaGoogleLoading;

  // One button, two existing steps: tag any new ads, then work out the pattern. If the second step says there is not enough data, that is shown as it is.
  const refresh = async () => {
    setProblem(null);
    const a = await (google ? analyzeGoogle(organizationId) : analyzeMeta(organizationId)); if (a.error) { setProblem(msg(a)); return; }
    const d = await (google ? dnaGoogle(organizationId) : dnaMeta(organizationId)); if (d.error) setProblem(msg(d));
  };
  const cards = creativeCards(platform, home.data?.summary?.needsAttention);

  return (
    <>
      <div className="max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="report-line" className="text-sm text-gray-500">{!dna.isLoading && reportLine(report)}</p>
          <button type="button" onClick={refresh} disabled={refreshing || !organizationId} className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">{refreshing ? 'Updating…' : 'Update what is working'}</button>
          <CreditCost steps={google ? [{ action: 'google_creative_analyze_all', label: 'Analyse ads' }, { action: 'google_ad_dna', label: 'Find the pattern' }] : [{ action: 'creative_analyze_all', label: 'Analyse ads' }, { action: 'creative_dna', label: 'Find the pattern' }]} showBreakdown />
        </div>
        {problem && <p id="refresh-problem" role="alert" className="mt-3 text-sm text-danger-600">{problem}</p>}

        <div className="mt-6">
          <Section id="working" title="What is working" state={dna} lines={4} empty={!report && !dna.isLoading ? emptyState({ report, rows }) : undefined}>
            {items.length === 0 ? <p className="text-sm text-gray-400">No clear pattern yet. The report found no value that beats the rest with enough ads behind it.</p> : (
              <ul className="flex flex-col gap-2">
                {items.map((f) => (
                  <li key={f.key} data-finding={f.key} className="rounded-xl border border-gray-200 bg-white px-4 py-3">
                    <p className="text-sm font-medium text-ink-900">{f.text}</p>
                    {f.evidence && <p className="mt-0.5 text-xs text-gray-500">{f.evidence}</p>}
                  </li>
                ))}
              </ul>
            )}
            {report && report.narrative && <p id="narrative" className="mt-4 rounded-xl bg-primary-50/50 p-4 text-sm text-ink-900">{report.narrative}</p>}
          </Section>
        </div>

        {items.length > 0 && (
          <div id="create-more" className="mt-6 border-t border-gray-200 pt-5">
            <h2 className="font-display text-base font-semibold text-ink-900">Create more like this</h2>
            <p className="mt-1 text-sm text-gray-500">Start a {label} campaign built on what already works for you.</p>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <Link href={createMoreHref(platform, items)} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600">Create more like this</Link>
              <Link href="/content/library?type=images" className="text-sm font-medium text-primary-600 hover:underline">Make new ad images in Creative Studio</Link>
            </div>
          </div>
        )}

        <div className="mt-8">
          <Section id="best-ads" title="Your best ads" state={adsReport} lines={3} empty={best.length === 0 && !adsReport.isLoading ? 'No ad has real results yet.' : undefined}>
            <ul className="flex flex-col gap-2">
              {best.map((a, i) => (
                <li key={i} data-best-ad className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3">
                  <div className="min-w-0"><p className="truncate text-sm font-medium text-ink-900">{a.name}</p><p className="text-xs text-gray-400">{[a.campaign, ...a.tags].filter(Boolean).join(' · ')}</p></div>
                  <p className="text-xs text-gray-500">{adMetrics(a)}</p>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="mt-8">
          <Section id="to-approve" title="Waiting for your approval" state={actions} lines={2} link={{ href: '/ads/campaigns?view=optimization', label: 'Review in Optimization' }} empty={waiting.length === 0 && !actions.isLoading ? 'No suggested changes are waiting.' : undefined}>
            <ul className="flex flex-col gap-2">
              {waiting.slice(0, 3).map((a) => <li key={a.id} data-action className="rounded-xl border border-amber-200 bg-amber-50/40 px-4 py-3 text-sm text-ink-900">{a.description}</li>)}
            </ul>
            {waiting.length > 3 && <p className="mt-2 text-xs text-gray-400">{waiting.length - 3} more.</p>}
          </Section>
        </div>

        <div className="mt-8">
          <Section id="creative-tools" title="More detail" state={{ isLoading: home.isLoading, isError: false }} lines={2}>
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {cards.map((c) => (
                <li key={c.key} data-card={c.key}>
                  <Link href={c.href} className="block border-t border-gray-100 py-3 hover:text-primary-700">
                    <p className="text-sm font-semibold text-ink-900">{c.title}</p><p className="mt-1 text-xs text-gray-500">{c.body}</p>
                    {c.note && <p className="mt-1 text-xs font-medium text-amber-700">{c.note}</p>}
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}

// Ad creative, in one place: what is working and what to make next, ad copy, every launched ad analysed against its real results, and Creative DNA. Meta and Google are two
// lenses on the same thing, so the platform is a choice here rather than a separate page; a view that exists for one platform only is not offered for the other.
export default function AdsCreativePage() {
  const router = useRouter();
  const platform = usePlatform();
  const view = adsView(CREATIVE_VIEWS, router.query.view, platform);
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : {
    summary: <CreativeSummary platform={platform} />,
    copy: <AdCopyPanel />,
    analysis: platform === 'google' ? <GoogleCreativeIntelligencePanel /> : <CreativeIntelligencePanel />,
    dna: <CreativeDnaPanel />,
  }[view.key];
  return (
    <AdsPage title="Creative" intro="What is working in your ads, and what to make next." platform={platform} switcher={<PlatformSwitch />}>
      <ViewChips label="Creative views" items={viewsFor(CREATIVE_VIEWS, platform)} current={view.key} hrefFor={(v) => viewHref('creative', v.key, platform)} />
      <div id="creative-view" data-view={view.key}>{body}</div>
    </AdsPage>
  );
}
