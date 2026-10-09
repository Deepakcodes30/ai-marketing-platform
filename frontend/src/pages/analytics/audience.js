import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import { useGetPersonasQuery } from '../../store/api/personaApi';
import { useGetCreativeDnaReportsQuery } from '../../store/api/creativeDnaApi';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import { audienceSummary } from '../../utils/analytics';

// Who you are reaching and who responds: your personas, the audience your best Meta ads reached, and how many followers you gained.
export default function AnalyticsAudiencePage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const personas = useGetPersonasQuery(organizationId, skip);
  const dna = useGetCreativeDnaReportsQuery(organizationId, skip);
  const dash = useGetMarketingDashboardQuery({ organizationId, days: 30 }, skip);
  const s = audienceSummary({ personas: personas.data && personas.data.personas, dna: dna.data && dna.data.reports, dashboard: dash.data && dash.data.dashboard });
  return (
    <AnalyticsPage title="Audience" intro="Who you reach and how they respond." actions={<Link href="/personas" className="text-sm font-medium text-primary-600 hover:underline">Manage personas</Link>}>
      <div className="flex flex-col gap-8">
        <Section id="responding" title="Who responds best" state={dna} lines={2} empty={!s.winningAudience && !dna.isLoading ? 'Not enough ad results yet to say which audience responds best.' : undefined}>
          <p id="winning-audience" className="rounded-xl border border-gray-100 bg-white px-4 py-3 text-sm text-ink-900">Your best-performing Meta ads reached: <span className="font-medium">{s.winningAudience}</span></p>
        </Section>
        <Section id="growth" title="Followers" state={dash} lines={2} empty={s.growth === null && !dash.isLoading ? 'Follower growth appears once a social account is connected.' : undefined}>
          <p id="growth-line" className="rounded-xl border border-gray-100 bg-white px-4 py-3 text-sm text-ink-900">{s.growth}</p>
          {s.growthSource && <p className="mt-1 text-xs text-gray-400">{s.growthSource}</p>}
        </Section>
        <Section id="personas" title="Your audiences" link={{ href: '/personas', label: 'Manage' }} state={personas} lines={3} empty={s.personaCount === 0 && !personas.isLoading ? 'No audience personas yet. Add one so the AI knows who you are talking to.' : undefined}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {s.personas.map((p) => <li key={p.id} data-persona={p.id}><Link href={`/personas/${p.id}`} className="block h-full rounded-2xl bg-white p-4 shadow-sm hover:shadow"><p className="text-sm font-semibold text-ink-900">{p.name}</p>{p.summary && <p className="mt-1 text-xs text-gray-500">{p.summary}</p>}</Link></li>)}
          </ul>
        </Section>
      </div>
    </AnalyticsPage>
  );
}
