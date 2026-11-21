import Link from 'next/link';
import { Check, ArrowRight } from 'lucide-react';
import { useGetSetupChecklistQuery } from '../../store/api/homeDashboardApi';

// The old Dashboard's "Get set up" list, unchanged in content. Shown only while something is incomplete. A progress bar says how far along the person is, and the
// first step still to do is picked out, so the list answers "what do I do next" without being read top to bottom.
export default function SetupChecklist({ organizationId }) {
  const { data } = useGetSetupChecklistQuery(organizationId, { skip: !organizationId });
  const checklist = data?.checklist || [];
  if (checklist.length === 0 || checklist.every((c) => c.complete)) return null;
  const done = checklist.filter((c) => c.complete).length;
  const percent = Math.round((done / checklist.length) * 100);
  const nextKey = (checklist.find((c) => !c.complete) || {}).key;
  return (
    <section aria-label="Get set up" className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-semibold text-ink-900">Get set up</p>
        <p className="tabular text-sm text-gray-500">{done} of {checklist.length} done</p>
      </div>
      <p className="mt-1 text-sm text-gray-500">A few things worth doing before everything else works at its best.</p>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="h-full rounded-full bg-primary-500 transition-all" style={{ width: `${percent}%` }} />
      </div>
      <div className="mt-4 flex flex-col gap-1">
        {checklist.map((item) => {
          const next = item.key === nextKey;
          return (
            <Link
              key={item.key}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                item.complete ? 'text-gray-400 line-through' : next ? 'bg-primary-50 font-medium text-primary-700 hover:bg-primary-100' : 'text-ink-900 hover:bg-gray-50'
              }`}
            >
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${item.complete ? 'bg-primary-500 text-white' : next ? 'border-2 border-primary-500' : 'border border-gray-300'}`}>{item.complete && <Check size={12} strokeWidth={3} />}</span>
              <span className="flex-1">{item.label}</span>
              {next && <ArrowRight size={16} className="shrink-0" aria-hidden="true" />}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
