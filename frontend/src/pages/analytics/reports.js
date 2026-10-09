import Link from 'next/link';
import { useSelector } from 'react-redux';
import AnalyticsPage from '../../components/analytics/AnalyticsPage';
import Section from '../../components/home/Section';
import { useGetWeeklyReportsQuery } from '../../store/api/weeklyReportApi';
import { useGetMarketingAuditsQuery } from '../../store/api/marketingAuditApi';
import { reportsSummary } from '../../utils/analytics';

// Past reports in one list. Reading or generating one in full still happens on its own page, which each block links to.
export default function AnalyticsReportsPage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const weekly = useGetWeeklyReportsQuery(organizationId, skip);
  const audits = useGetMarketingAuditsQuery(organizationId, skip);
  const r = reportsSummary({ weekly: weekly.data && weekly.data.reports, audits: audits.data && audits.data.audits });
  return (
    <AnalyticsPage title="Reports" intro="Your weekly reports and marketing audits.">
      <div className="flex flex-col gap-8">
        <Section id="weekly" title="Weekly reports" link={{ href: '/weekly-reports', label: 'Open reports' }} state={weekly} lines={3} empty={r.weekly.length === 0 && !weekly.isLoading ? 'No weekly report yet. Open Weekly Reports to generate the first one.' : undefined}>
          <ul className="flex flex-col gap-2">
            {r.weekly.map((w) => (
              <li key={w.id} data-weekly className="rounded-xl border border-gray-100 bg-white px-4 py-3">
                <p className="text-xs font-medium text-gray-400">{w.period}</p>
                {w.happened && <p className="mt-1 text-sm text-ink-900">{w.happened}</p>}
                {w.next && <p className="mt-1 text-xs text-gray-500">Next: {w.next}</p>}
              </li>
            ))}
          </ul>
        </Section>
        <Section id="audits" title="Marketing audits" link={{ href: '/marketing-audit', label: 'Open audits' }} state={audits} lines={2} empty={r.audits.length === 0 && !audits.isLoading ? 'No audit yet.' : undefined}>
          <ul className="flex flex-col gap-2">
            {r.audits.map((a) => <li key={a.id} data-audit className="flex items-center justify-between rounded-xl border border-gray-100 bg-white px-4 py-3 text-sm text-ink-900"><span>{a.date}</span><span className="font-medium">{a.score === null ? 'Not scored' : `${a.score}/100`}</span></li>)}
          </ul>
        </Section>
      </div>
    </AnalyticsPage>
  );
}
