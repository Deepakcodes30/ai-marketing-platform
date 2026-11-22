import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ArrowRight } from 'lucide-react';
import { useGetBrandSetupStatusQuery } from '../../store/api/brandSetupApi';
import { setupView } from '../../utils/home';
import Section from './Section';

// The full setup list, on Home (it used to be the Brand Setup page): every step that grounds what the AI writes, with how far along you are. It opens on the next
// few steps still to do; "Show all" lists every step, and arriving at #setup shows them all.
export default function SetupList({ organizationId }) {
  const status = useGetBrandSetupStatusQuery(organizationId, { skip: !organizationId });
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { if (typeof window !== 'undefined' && window.location.hash === '#setup') setShowAll(true); }, []);
  const v = setupView(status.currentData?.items, { showAll });
  const action = v.total > 0 ? <p className="tabular shrink-0 text-sm text-gray-500" data-setup-count>{v.done} of {v.total} done</p> : null;
  return (
    <Section id="setup" title="Set up your business" action={action} state={status} lines={3}
      empty={status.currentData && v.total === 0 ? 'No setup steps to show yet.' : null}>
      <p className="mb-3 text-sm text-gray-500">The real context that grounds everything the AI generates across this platform. Set these up once — you won&apos;t need to revisit most of them often.</p>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v.percent}>
        <div className="h-full rounded-full bg-primary-500 transition-all" style={{ width: `${v.percent}%` }} />
      </div>
      {v.complete && !showAll && <p className="mb-2 text-sm text-gray-500">Everything is set up.</p>}
      <div className="flex flex-col">
        {v.visible.map((item) => (
          <Link key={item.key} href={item.href} data-setup-step={item.key} className={`flex items-center justify-between gap-3 border-t border-gray-100 px-1 py-2.5 transition hover:bg-gray-50 ${v.next && item.key === v.next.key ? 'bg-primary-50/50' : ''}`}>
            <div className="flex min-w-0 items-center gap-3">
              <span className={`flex w-6 shrink-0 items-center justify-center text-xs font-medium ${item.complete ? 'text-emerald-600' : 'text-gray-400'}`}>
                {item.complete ? <Check size={14} aria-label="Done" /> : item.number}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink-900">{item.label}{item.count != null && item.count > 0 && <span className="ml-1.5 text-xs text-gray-400">({item.count})</span>}</span>
                <span className="block text-xs text-gray-400">{item.description}</span>
              </span>
            </div>
            <ArrowRight size={16} className="shrink-0 text-gray-300" aria-hidden="true" />
          </Link>
        ))}
      </div>
      {(v.hidden > 0 || showAll) && v.total > 0 && (
        <button type="button" data-setup-toggle onClick={() => setShowAll((x) => !x)} className="mt-2 text-sm font-medium text-primary-600 hover:underline">
          {showAll ? 'Show fewer' : `Show all ${v.total} steps`}
        </button>
      )}
    </Section>
  );
}
