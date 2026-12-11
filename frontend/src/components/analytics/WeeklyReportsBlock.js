import { useState } from 'react';
import { useGetWeeklyReportsQuery, useGenerateWeeklyReportMutation } from '../../store/api/weeklyReportApi';
import Section from '../home/Section';
import { weeklyReports } from '../../utils/analytics';
import CreditCost from '../common/CreditCost';

const Parts = ({ parts }) => (
  <div className="mt-3 flex flex-col gap-3">
    {parts.map((p) => <div key={p.key}><p className="text-xs font-semibold uppercase tracking-wide text-primary-600">{p.label}</p><p className="mt-1 text-sm text-ink-900">{p.text}</p></div>)}
  </div>
);

// Weekly reports inside Analytics → Reports. Reads and generates through the same endpoints the AI Weekly Report page uses; nothing is built here.
export default function WeeklyReportsBlock({ organizationId }) {
  const state = useGetWeeklyReportsQuery(organizationId, { skip: !organizationId });
  const [openId, setOpenId] = useState(null);
  const r = weeklyReports(state.data && state.data.reports);
  return (
    <Section id="weekly" title="Weekly reports" state={state} lines={4} empty={!r.latest && !state.isLoading ? 'No weekly report yet. One is written automatically each week, or generate one now.' : undefined}>
      {r.latest && (
        <div id="weekly-latest">
          <p className="text-xs font-medium text-gray-400">Latest · {r.latest.period}</p>
          <Parts parts={r.latest.parts} />
        </div>
      )}
      {r.earlier.length > 0 && (
        <ul id="weekly-earlier" className="mt-5 divide-y divide-gray-100 border-t border-gray-100">
          {r.earlier.map((e) => (
            <li key={e.id} data-weekly className="py-3">
              <button type="button" aria-expanded={openId === e.id} onClick={() => setOpenId(openId === e.id ? null : e.id)} className="flex w-full items-baseline justify-between gap-3 text-left">
                <span><span className="block text-xs font-medium text-gray-400">{e.period}</span>{e.headline && <span className="mt-0.5 block text-sm text-ink-900">{e.headline}</span>}</span>
                <span className="shrink-0 text-xs font-medium text-primary-600">{openId === e.id ? 'Hide' : 'Read'}</span>
              </button>
              {openId === e.id && <Parts parts={e.parts} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// Kept separate so the button shows even when there is no report yet or the list failed to load.
export function GenerateReport({ organizationId }) {
  const [generate, { isLoading, isError }] = useGenerateWeeklyReportMutation();
  return (
    <div className="flex items-center gap-3">
      <button type="button" id="weekly-generate" disabled={isLoading || !organizationId} onClick={() => generate(organizationId)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-ink-900 hover:bg-gray-50 disabled:opacity-50">{isLoading ? 'Generating…' : 'Generate report now'}</button>
      <CreditCost action="weekly_report" />
      {isError && <span className="text-xs text-danger-500">Could not generate a report. Try again.</span>}
    </div>
  );
}
