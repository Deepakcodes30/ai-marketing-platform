import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import { useGetUsageSummaryQuery } from '../../store/api/usageApi';
import { pageUsage, workflowUsage, failingActions } from '../../utils/usage';

const WINDOWS = [7, 30, 90];

// Which pages are still used, and whether the new workflows get finished. Evidence for a later decision: nothing is hidden, redirected or removed from here.
export default function PageUsagePage() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [days, setDays] = useState(30);
  const q = useGetUsageSummaryQuery({ organizationId, days }, { skip: !organizationId });
  const forbidden = q.isError && q.error && q.error.status === 403;
  const state = forbidden ? { isLoading: false, isError: false } : q;
  const pages = pageUsage(q.data); const flows = workflowUsage(q.data); const failing = failingActions(q.data);
  return (
    <SettingsPage title="Page usage" intro="Which pages people still open and which workflows they finish, before anything old is retired. Nothing is removed automatically.">
      <div className="flex flex-col gap-8">
        {forbidden ? <p id="usage-forbidden" className="text-sm text-gray-500">Only owners and admins can see how the workspace is used.</p> : (
          <>
            <div className="flex items-center gap-2 text-sm" role="group" aria-label="Time window">
              {WINDOWS.map((d) => <button key={d} type="button" data-window={d} aria-pressed={days === d} onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-xs font-medium ${days === d ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>Last {d} days</button>)}
            </div>
            <Section id="usage-workflows" title="Workflows" state={state} lines={2} empty={flows && flows.every((f) => f.started === 0 && f.finished === 0) ? `No one has started a workflow in the last ${days} days.` : undefined}>
              {flows && (
                <ul className="divide-y divide-gray-100">
                  {flows.map((f) => (
                    <li key={f.key} data-workflow={f.key} className="py-3 text-sm">
                      <p className="font-medium text-ink-900">{f.label}</p>
                      <p className="mt-0.5 text-gray-500">{f.started} {f.started === 1 ? 'visit' : 'visits'} to the start page{f.steps.map((s) => ` · ${s.done} ${s.label.toLowerCase()}${s.errors ? ` (${s.errors} failed)` : ''}`).join('')}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section id="usage-pages" title="Older pages" state={state} lines={3}>
              {pages && (
                <>
                  <p id="usage-pages-summary" className="mb-2 text-sm text-gray-500">{pages.visited} of {pages.rows.length} watched pages were opened in the last {pages.days} days.</p>
                  <ul className="divide-y divide-gray-100">
                    {pages.rows.map((r) => (
                      <li key={r.route} data-page={r.route} data-visits={r.visits} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm">
                        <span className="min-w-0"><Link href={r.route} className="font-medium text-ink-900 hover:text-primary-700">{r.label}</Link><span className="ml-2 text-xs text-gray-400">now: {r.now}</span></span>
                        <span className={`text-xs ${r.visits ? 'text-gray-600' : 'text-gray-400'}`}>{r.note}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-gray-400">A quiet page is not proof that it is not needed: some people use a page only now and then. Check this and the replacement workflow before removing anything.</p>
                </>
              )}
            </Section>
            {failing && failing.length > 0 && (
              <Section id="usage-errors" title="Actions that failed" state={{ isLoading: false, isError: false }}>
                <ul className="divide-y divide-gray-100">{failing.map((a) => <li key={a.name} data-failing={a.name} className="flex justify-between py-2 text-sm"><span className="text-ink-900">{a.name}</span><span className="text-xs text-danger-600">{a.errors} of {a.total} failed</span></li>)}</ul>
              </Section>
            )}
          </>
        )}
      </div>
    </SettingsPage>
  );
}
