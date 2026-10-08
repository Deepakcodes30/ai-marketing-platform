import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery } from '../../store/api/googleAdsApi';
import { attentionItems, attentionHeadline } from '../../utils/home';
import Section from './Section';

// Everything waiting on the person, in one list, most urgent first - the old Dashboard's queue plus connections that stopped working.
export default function NeedsAttention({ organizationId }) {
  const skip = { skip: !organizationId };
  const summary = useGetHomeSummaryQuery(organizationId, skip);
  const social = useGetSocialAccountsQuery(organizationId, skip);
  const meta = useGetMetaAdAccountsQuery(organizationId, skip);
  const google = useGetGoogleAdAccountsQuery(organizationId, skip);
  // a connection list that failed to load must not hide the queue: it is simply left out
  const items = attentionItems(summary.data?.summary?.needsAttention, {
    social: social.data?.accounts || [], meta: meta.data?.adAccounts || [], google: google.data?.adAccounts || [],
  });
  return (
    <Section id="needs-attention" title="Needs your attention" state={summary} lines={3}>
      <p className="mb-2 text-sm text-gray-500">{attentionHeadline(items)}</p>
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
