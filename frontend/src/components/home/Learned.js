import Link from 'next/link';
import { useGetLearningLedgerQuery } from '../../store/api/learningApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { learned } from '../../utils/home';
import Section from './Section';

const STATUS_TEXT = { confirmed: 'Seen again in a later period', supported: 'Steering new content and campaigns' };

// The AI's conclusions, not its machinery: only what earned trust is shown. The Learning Loop and Content DNA pages hold the full evidence.
export default function Learned({ organizationId }) {
  const skip = { skip: !organizationId };
  const ledger = useGetLearningLedgerQuery(organizationId, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const { headline, items } = learned(ledger.currentData, dna.currentData);
  const state = { isLoading: ledger.isLoading && dna.isLoading, isError: ledger.isError && dna.isError, error: ledger.error || dna.error, refetch: () => { ledger.refetch(); dna.refetch(); } };
  return (
    <Section id="learned" title="What the AI has learned" link={{ href: '/insights', label: 'See all insights' }} state={state} lines={3}
      empty={!headline && items.length === 0 ? 'Nothing learned yet. Learnings appear once your posts and campaigns have enough real results behind them.' : null}>
      {headline && <p className="mb-3 text-sm text-ink-900">{headline}</p>}
      <ul className="divide-y divide-gray-100">
        {items.map((l) => (
          <li key={l.id} className="py-2.5 first:pt-0">
            <p className="text-sm text-ink-900">{l.claim}</p>
            <p className="mt-0.5 text-xs text-gray-400">{STATUS_TEXT[l.status]}</p>
          </li>
        ))}
      </ul>
      {headline && <Link href="/insights?view=content-dna" className="mt-2 inline-block text-xs font-medium text-primary-600 hover:underline">Content details →</Link>}
    </Section>
  );
}
