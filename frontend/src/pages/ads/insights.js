import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import AdsPage from '../../components/ads/AdsPage';
import PlatformSwitch, { usePlatform } from '../../components/ads/PlatformSwitch';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import GoogleSearchIntelligencePanel from '../../components/ads/panels/GoogleSearchIntelligencePanel';
import { INSIGHT_VIEWS, viewsFor, adsView, viewHref } from '../../utils/adsViews';
import Section from '../../components/home/Section';
import { useGetAnomaliesQuery } from '../../store/api/anomalyDetectionApi';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { anomaliesFor, topAnomalies, platformLabel, MANAGE_HREF } from '../../utils/ads';

const SEVERITY = { high: 'bg-danger-50 text-danger-600', medium: 'bg-amber-50 text-amber-700', low: 'bg-gray-100 text-gray-500' };
const LABELS = { cpa_spike: 'CPA spike', ctr_drop: 'CTR drop', creative_fatigue: 'Creative fatigue', budget_underspend: 'Budget underspend', budget_capped: 'Budget capped' };

// What the AI noticed about this platform's ads, and what it suggests. Acting on it (dismiss, approve, change) stays on the platform and Optimization pages.
function InsightsSummary({ platform }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const anomalies = useGetAnomaliesQuery(organizationId, skip);
  const home = useGetHomeSummaryQuery(organizationId, skip);
  const label = platformLabel(platform);
  const list = anomaliesFor(platform, anomalies.data?.anomalies);
  const top = topAnomalies(list);
  const pending = home.data?.summary?.needsAttention?.pendingOptimizationCount || 0;

  return (
    <>
      <div className="grid max-w-5xl gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section id="anomalies" title={`Unusual changes in ${label}`} link={{ href: '/ads/campaigns?view=manage&platform=meta', label: 'See all' }} state={anomalies} lines={3} empty={list.length === 0 ? `Nothing unusual in your ${label} ads right now.` : undefined}>
            <ul className="flex flex-col gap-2">
              {top.map((a) => (
                <li key={a.id} className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY[a.severity] || SEVERITY.low}`}>{a.severity}</span><span className="text-sm font-medium text-ink-900">{LABELS[a.type] || a.type}</span><span className="text-xs text-gray-400">· {a.campaign?.name || a.googleCampaign?.name}</span></div>
                  {a.explanation && <p className="mt-1.5 text-sm text-gray-600">{a.explanation}</p>}
                </li>
              ))}
            </ul>
            {list.length > top.length && <p className="mt-2 text-xs text-gray-400">{list.length - top.length} more.</p>}
          </Section>
        </div>
        <div className="flex flex-col gap-6">
          <section id="optimization" aria-label="Optimization" className="border-t border-gray-200 pt-4">
            <h2 className="font-display text-base font-semibold text-ink-900">Optimization</h2>
            <p className="mt-1 text-sm text-gray-500">Changes the AI suggests to budgets and bids. Nothing is applied without your approval.</p>
            <p className="mt-3 text-sm text-ink-900">{home.isLoading ? 'Loading…' : pending > 0 ? `${pending} ${pending === 1 ? 'suggestion is' : 'suggestions are'} waiting for your review.` : 'Nothing is waiting for review.'}</p>
            <Link href="/ads/campaigns?view=optimization" className="mt-3 inline-block text-sm font-medium text-primary-600 hover:underline">Open Optimization</Link>
          </section>
          {platform === 'google' && (
            <section id="search-intelligence" aria-label="Search intelligence" className="border-t border-gray-200 pt-4">
              <h2 className="font-display text-base font-semibold text-ink-900">Search intelligence</h2>
              <p className="mt-1 text-sm text-gray-500">What people search for before they find you, and where your spend goes.</p>
              <Link href="/ads/insights?view=search&platform=google" className="mt-3 inline-block text-sm font-medium text-primary-600 hover:underline">Open Search intelligence</Link>
            </section>
          )}
          <p className="text-xs text-gray-400">Campaign controls for {label} are on <Link href={MANAGE_HREF[platform]} className="font-medium text-primary-600 hover:underline">its campaigns page</Link>.</p>
        </div>
      </div>
    </>
  );
}

// What the AI noticed about your ads, and (for Google) what people searched and what it cost. One view at a time (?view=).
export default function AdsInsightsPage() {
  const router = useRouter();
  const platform = usePlatform();
  const view = adsView(INSIGHT_VIEWS, router.query.view, platform);
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : view.key === 'search' ? <GoogleSearchIntelligencePanel /> : <InsightsSummary platform={platform} />;
  return (
    <AdsPage title="Insights" intro="What the AI has noticed in your ads, and what it suggests." platform={platform} switcher={<PlatformSwitch />}>
      <ViewChips label="Insight views" items={viewsFor(INSIGHT_VIEWS, platform)} current={view.key} hrefFor={(v) => viewHref('insights', v.key, platform)} />
      <div id="insights-view" data-view={view.key}>{body}</div>
    </AdsPage>
  );
}
