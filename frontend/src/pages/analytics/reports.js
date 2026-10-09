import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import WeeklyReportsBlock, { GenerateReport } from '../../components/analytics/WeeklyReportsBlock';
import { useGetMarketingAuditsQuery } from '../../store/api/marketingAuditApi';
import { reportsSummary } from '../../utils/analytics';

// Weekly reports are read and generated here, with the latest one open. Audits stay on their own page, linked from the block.
export default function AnalyticsReportsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const audits = useGetMarketingAuditsQuery(organizationId, skip);
  const r = reportsSummary({ audits: audits.data && audits.data.audits });
  return (
    <AnalyticsPage title="Reports" intro="Your weekly AI reports and marketing audits.">
      <div className="flex flex-col gap-8">
        <GenerateReport organizationId={organizationId} />
        <WeeklyReportsBlock organizationId={organizationId} />
        <Section id="audits" title="Marketing audits" link={{ href: '/marketing-audit', label: 'Open audits' }} state={audits} lines={2} empty={r.audits.length === 0 && !audits.isLoading ? 'No audit yet.' : undefined}>
          <ul className="flex flex-col gap-2">
            {r.audits.map((a) => <li key={a.id} data-audit className="flex items-center justify-between rounded-xl border border-gray-100 bg-white px-4 py-3 text-sm text-ink-900"><span>{a.date}</span><span className="font-medium">{a.score === null ? 'Not scored' : `${a.score}/100`}</span></li>)}
          </ul>
        </Section>
      </div>
    </AnalyticsPage>
  );
}
