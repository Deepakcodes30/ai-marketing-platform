import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import AnalyticsPage, { Tiles } from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import HealthBlock from '../../components/analytics/HealthBlock';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import MarketingDashboardPanel from '../../components/analytics/panels/MarketingDashboardPanel';
import HealthScorePanel from '../../components/analytics/panels/HealthScorePanel';
import { OVERVIEW_VIEWS, OVERVIEW_BASE, analyticsView, viewHref } from '../../utils/analyticsViews';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { useGetLearningLedgerQuery } from '../../store/api/learningApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { overviewTiles, hasAnyNumber, attentionLinks, aiFound, SECTION_LINKS } from '../../utils/analytics';

// The high-level picture only: four numbers, anything that needs a person, and what the AI found. Everything deeper is one click away, on its own tab.
function OverviewSummary() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const dash = useGetMarketingDashboardQuery({ organizationId, days: 30 }, skip);
  const ledger = useGetLearningLedgerQuery(organizationId, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const d = dash.data && dash.data.dashboard;
  const tiles = overviewTiles(d);
  const attention = attentionLinks(d);
  const found = aiFound({ ledger: ledger.data, dna: dna.data }, 3);
  const foundState = { isLoading: ledger.isLoading && dna.isLoading, isError: ledger.isError && dna.isError, refetch: () => { ledger.refetch(); dna.refetch(); } };

  return (
    <>
      <div className="flex flex-col gap-8">
        <Section id="performance" title="Last 30 days" state={dash} lines={3} empty={d && !hasAnyNumber(tiles) ? 'No results yet. Numbers appear once your accounts are connected and your campaigns or posts have run.' : undefined} emptyAction={{ label: 'Connect your accounts', href: '/settings/accounts?view=social' }}>
          <Tiles tiles={tiles} id="overview-tiles" />
          {attention.length > 0 && (
            <ul id="attention" className="mt-4 divide-y divide-amber-100 overflow-hidden rounded-xl border border-amber-200 bg-amber-50/40">
              {attention.map((a) => <li key={a.key}><Link href={a.href} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-900 hover:bg-amber-50"><span>{a.label}</span><span className="text-xs font-medium text-primary-600">Open →</span></Link></li>)}
            </ul>
          )}
        </Section>

        <HealthBlock organizationId={organizationId} />

        <Section id="ai-found" title="What the AI found" link={{ href: '/insights', label: 'All insights' }} state={foundState} lines={3} empty={found.length === 0 && !foundState.isLoading ? 'Nothing learned yet. Insights appear once your posts and campaigns have enough real results behind them.' : undefined}>
          <ul className="divide-y divide-gray-100">
            {found.map((i) => (
              <li key={i.id} data-found={i.id} className="py-3 first:pt-0">
                <p className="text-sm font-medium text-ink-900">{i.learned}</p><p className="mt-1 text-sm text-gray-500">{i.action}</p>
              </li>
            ))}
          </ul>
        </Section>

        <section id="go-deeper" aria-label="Go deeper">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Go deeper</h2>
          <ul className="flex flex-wrap gap-2">
            {SECTION_LINKS.map((s) => (
              <li key={s.key}><Link href={s.href} data-deeper={s.key} title={s.body} className="inline-flex rounded-lg bg-primary-50 px-3 py-1.5 text-sm font-medium text-primary-700 transition hover:bg-primary-100">{s.label} →</Link></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

// Analytics opens on the summary; the full metrics and the health history are two more views of the same place, picked with ?view=.
export default function AnalyticsOverviewPage() {
  const router = useRouter();
  const view = analyticsView(OVERVIEW_VIEWS, router.query.view);
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : { summary: <OverviewSummary />, metrics: <MarketingDashboardPanel />, health: <HealthScorePanel /> }[view.key];
  return (
    <AnalyticsPage title="Analytics" intro="How your marketing is doing, and what the AI has learned.">
      <ViewChips label="Overview views" items={OVERVIEW_VIEWS} current={view.key} hrefFor={(v) => viewHref(OVERVIEW_BASE, v.key)} />
      <div id="overview-view" data-view={view.key}>{body}</div>
    </AnalyticsPage>
  );
}
