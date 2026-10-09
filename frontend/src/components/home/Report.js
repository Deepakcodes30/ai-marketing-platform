import Link from 'next/link';
import { useGetWeeklyReportsQuery } from '../../store/api/weeklyReportApi';
import { reportSummary } from '../../utils/home';
import Section from './Section';

const day = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

// The latest weekly report in three sentences. The full report (and the older ones) lives in Analytics → Reports.
export default function Report({ organizationId }) {
  const state = useGetWeeklyReportsQuery(organizationId, { skip: !organizationId });
  const r = reportSummary(state.currentData?.reports);
  return (
    <Section id="report" title="This week's AI report" link={r ? { href: '/analytics/reports', label: 'Full report' } : null} state={state} lines={3}
      empty={!r ? 'No report yet. One is written automatically each week.' : null}>
      {r && (
        <>
          <p className="text-xs text-gray-400">{day(r.periodStart)} – {day(r.periodEnd)}</p>
          {r.happened && <p className="mt-1.5 text-sm text-ink-900">{r.happened}</p>}
          {r.learned && <p className="mt-1.5 text-sm text-gray-600"><span className="font-medium text-ink-900">Learned: </span>{r.learned}</p>}
          {r.next && <p className="mt-1.5 text-sm text-gray-600"><span className="font-medium text-ink-900">Next: </span>{r.next}</p>}
        </>
      )}
    </Section>
  );
}
