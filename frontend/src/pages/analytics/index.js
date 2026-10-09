import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage, { Tiles } from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import HealthBlock from '../../components/analytics/HealthBlock';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { useGetLearningLedgerQuery } from '../../store/api/learningApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { overviewTiles, hasAnyNumber, attentionLinks, aiFound, SECTION_LINKS } from '../../utils/analytics';

// The high-level picture only: four numbers, anything that needs a person, and what the AI found. Everything deeper is one click away, on its own tab.
export default function AnalyticsOverviewPage() {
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
    <AnalyticsPage title="Analytics" intro="How your marketing is doing, and what the AI has learned." secondary={[{ label: 'All metrics (Marketing Dashboard)', href: '/marketing-dashboard' }]}>
      <div className="flex flex-col gap-8">
        <Section id="performance" title="Last 30 days" state={dash} lines={3} empty={d && !hasAnyNumber(tiles) ? 'No results yet. Numbers appear once your accounts are connected and your campaigns or posts have run.' : undefined} emptyAction={{ label: 'Connect your accounts', href: '/social-accounts' }}>
          <Tiles tiles={tiles} id="overview-tiles" />
          {attention.length > 0 && (
            <ul id="attention" className="mt-4 divide-y divide-amber-100 overflow-hidden rounded-xl border border-amber-200 bg-amber-50/40">
              {attention.map((a) => <li key={a.key}><Link href={a.href} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-900 hover:bg-amber-50"><span>{a.label}</span><span className="text-xs font-medium text-primary-600">Open →</span></Link></li>)}
            </ul>
          )}
        </Section>

        <HealthBlock organizationId={organizationId} />

        <Section id="ai-found" title="What the AI found" link={{ href: '/insights', label: 'All insights' }} state={foundState} lines={3} empty={found.length === 0 && !foundState.isLoading ? 'Nothing learned yet. Insights appear once your posts and campaigns have enough real results behind them.' : undefined}>
          <ul className="flex flex-col gap-2">
            {found.map((i) => (
              <li key={i.id} data-found={i.id} className="rounded-xl border border-gray-100 bg-white px-4 py-3">
                <p className="text-sm text-ink-900">{i.learned}</p><p className="mt-0.5 text-xs text-gray-500">{i.action}</p>
              </li>
            ))}
          </ul>
        </Section>

        <section id="go-deeper" aria-label="Go deeper">
          <h2 className="mb-3 font-display text-base font-semibold text-ink-900">Go deeper</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SECTION_LINKS.map((s) => (
              <li key={s.key}><Link href={s.href} data-deeper={s.key} className="block rounded-2xl bg-white p-4 shadow-sm transition hover:shadow"><p className="text-sm font-semibold text-ink-900">{s.label}</p><p className="mt-1 text-xs text-gray-500">{s.body}</p></Link></li>
            ))}
          </ul>
        </section>
      </div>
    </AnalyticsPage>
  );
}
