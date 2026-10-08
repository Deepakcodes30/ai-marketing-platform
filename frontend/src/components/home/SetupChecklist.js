import Link from 'next/link';
import { Check } from 'lucide-react';
import { useGetSetupChecklistQuery } from '../../store/api/homeDashboardApi';

// The old Dashboard's "Get set up" list, unchanged in content. Shown only while something is incomplete.
export default function SetupChecklist({ organizationId }) {
  const { data } = useGetSetupChecklistQuery(organizationId, { skip: !organizationId });
  const checklist = data?.checklist || [];
  if (checklist.length === 0 || checklist.every((c) => c.complete)) return null;
  const done = checklist.filter((c) => c.complete).length;
  return (
    <section aria-label="Get set up" className="rounded-xl bg-primary-500 p-5 text-white">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-semibold">Get set up</p>
        <p className="text-xs text-primary-100">{done} of {checklist.length} done</p>
      </div>
      <p className="mt-1 text-sm text-primary-100">A few things worth doing before everything else works at its best.</p>
      <div className="mt-3 flex flex-col gap-0.5">
        {checklist.map((item) => (
          <Link key={item.key} href={item.href} className={`flex items-center gap-3 rounded-lg p-2 text-sm transition ${item.complete ? 'text-primary-200 line-through' : 'text-white hover:bg-white/10'}`}>
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${item.complete ? 'bg-white/20' : 'border border-white/40'}`}>{item.complete && <Check size={12} />}</span>
            {item.label}
          </Link>
        ))}
      </div>
    </section>
  );
}
