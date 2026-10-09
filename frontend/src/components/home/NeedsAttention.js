import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import useNeedsAttention from '../../hooks/useNeedsAttention';
import Section from './Section';

// Everything waiting on the person, in one list, most urgent first - the old Dashboard's queue plus connections that stopped working.
export default function NeedsAttention({ organizationId }) {
  const { items, headline, state } = useNeedsAttention(organizationId);
  return (
    <Section id="needs-attention" title="Needs your attention" state={state} lines={3}>
      <p className="mb-2 text-sm text-gray-500">{headline}</p>
      {items.length > 0 && (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-amber-200 bg-amber-50/40">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.href} className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-amber-50">
                <span className="text-sm text-ink-900">{item.label}</span>
                {item.kind === 'count'
                  ? <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-white">{item.count}</span>
                  : <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary-600">{item.cta} <ArrowRight size={12} /></span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
