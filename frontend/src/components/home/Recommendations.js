import Link from 'next/link';
import { useGetCmoPlanQuery } from '../../store/api/cmoApi';
import { useGetContentDnaQuery } from '../../store/api/contentDnaApi';
import { recommendations } from '../../utils/home';
import Section from './Section';

// What the AI would tell you to do: the AI CMO's plan and what Content DNA found works. The CMO page stays the place for the full plan.
export default function Recommendations({ organizationId }) {
  const skip = { skip: !organizationId };
  const plan = useGetCmoPlanQuery(organizationId, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const items = recommendations(plan.currentData?.plan, dna.currentData);
  const state = { isLoading: plan.isLoading && dna.isLoading, isError: plan.isError && dna.isError, refetch: () => { plan.refetch(); dna.refetch(); } };
  return (
    <Section id="recommendations" title="AI recommendations" link={{ href: '/cmo', label: 'Full plan' }} state={state} lines={4}
      empty={items.length === 0 ? 'No recommendations yet. They appear as your accounts connect and your posts and campaigns gather results.' : null}>
      {plan.currentData?.plan?.briefing && <p className="mb-3 text-sm text-gray-600">{plan.currentData.plan.briefing}</p>}
      <ul className="divide-y divide-gray-100">
        {items.map((r) => (
          <li key={r.key} className="py-3 first:pt-0">
            <p className="text-sm font-medium text-ink-900">{r.title}</p>
            {r.why && <p className="mt-0.5 text-sm text-gray-500">{r.why}</p>}
            {r.action && <Link href={r.action.href} className="mt-1 inline-block text-xs font-medium text-primary-600 hover:underline">{r.action.label} →</Link>}
          </li>
        ))}
      </ul>
    </Section>
  );
}
