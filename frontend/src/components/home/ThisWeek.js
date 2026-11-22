import Link from 'next/link';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import Section from './Section';

const METRIC_LABELS = { revenue: 'Revenue', customers: 'Customers', leads: 'Leads', roas: 'ROAS', cac: 'CAC', website_traffic: 'Website traffic', social_growth: 'Social growth', engagement: 'Engagement' };

// What the old Dashboard already showed that is still worth a place: goals with their progress, and the next scheduled posts.
export default function ThisWeek({ organizationId }) {
  const state = useGetHomeSummaryQuery(organizationId, { skip: !organizationId });
  const goals = (state.currentData?.summary?.goals || []).slice(0, 3);
  const posts = (state.currentData?.summary?.upcomingPosts || []).slice(0, 3);
  if (!state.isLoading && !state.isError && goals.length === 0 && posts.length === 0) return null;
  return (
    <div className="grid gap-8 md:grid-cols-2">
      {(state.isLoading || goals.length > 0) && (
        <Section id="goals" title="Goal progress" link={{ href: '/marketing-goals', label: 'All goals' }} state={state} lines={3}>
          <ul className="space-y-3">
            {goals.map((g) => {
              const pct = g.latestValue != null && g.targetValue > 0 ? Math.min((g.latestValue / g.targetValue) * 100, 100) : null;
              return (
                <li key={g.id}>
                  <Link href={`/marketing-goals/${g.id}`} className="block">
                    <div className="flex items-baseline justify-between text-sm"><span className="text-ink-900">{METRIC_LABELS[g.metric] || g.metric}</span><span className="text-gray-500">{g.latestValue != null ? g.latestValue : '—'} / {g.targetValue}</span></div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-primary-500" style={{ width: `${pct ?? 0}%` }} /></div>
                    {pct === null && <p className="mt-1 text-xs text-gray-400">No check-in yet</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {(state.isLoading || posts.length > 0) && (
        <Section id="coming-up" title="Coming up" link={{ href: '/content/library?type=posts', label: 'Library' }} state={state} lines={3}>
          <ul className="divide-y divide-gray-100">
            {posts.map((p) => (
              <li key={p.id} className="py-2.5 first:pt-0 text-sm">
                <span className="font-medium text-ink-900">{p.accountName || p.platform}</span>{' '}
                <span className="text-gray-400">· {new Date(p.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <p className="mt-0.5 text-gray-500">{p.caption}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
