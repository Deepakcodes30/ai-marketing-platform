import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useGetHomeSummaryQuery, useGetSetupChecklistQuery } from '../../store/api/homeDashboardApi';
import { useGetCmoPlanQuery } from '../../store/api/cmoApi';
import { nextActions } from '../../utils/home';
import Section from './Section';

// Buttons, not advice: what is waiting on you, the next setup step, and always a way to start this week's content.
export default function NextActions({ organizationId }) {
  const skip = { skip: !organizationId };
  const summary = useGetHomeSummaryQuery(organizationId, skip);
  const checklist = useGetSetupChecklistQuery(organizationId, skip);
  const plan = useGetCmoPlanQuery(organizationId, skip);
  const items = nextActions({ attn: summary.data?.summary?.needsAttention, checklist: checklist.data?.checklist, plan: plan.data?.plan });
  return (
    <Section id="next-actions" title="Next best actions" state={{ isLoading: summary.isLoading && checklist.isLoading }} lines={3}>
      <ul className="flex flex-col gap-1.5">
        {items.map((a, i) => (
          <li key={a.key}>
            <Link href={a.href} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm transition ${i === 0 ? 'bg-primary-500 font-medium text-white hover:bg-primary-600' : 'border border-gray-100 bg-white text-ink-900 hover:border-primary-200'}`}>
              {a.label}<ArrowRight size={14} className="shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
