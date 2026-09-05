import { useSelector } from 'react-redux';
import Link from 'next/link';
import { useGetMeQuery } from '../store/api/userApi';
import { useGetOrganizationQuery } from '../store/api/organizationApi';
import { useGetHomeSummaryQuery, useGetSetupChecklistQuery } from '../store/api/homeDashboardApi';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import Notice from '../components/common/Notice';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

const METRIC_LABELS = {
  revenue: 'Revenue', customers: 'Customers', leads: 'Leads', roas: 'ROAS', cac: 'CAC',
  website_traffic: 'Website traffic', social_growth: 'Social growth', engagement: 'Engagement',
};

function AttentionItem({ count, label, href }) {
  if (!count) return null;
  return (
    <Link href={href} className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm hover:shadow-md">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <span className="rounded-full bg-danger-500 px-2.5 py-0.5 text-xs font-semibold text-white">{count}</span>
    </Link>
  );
}

function AttentionFlag({ show, label, href, cta }) {
  if (!show) return null;
  return (
    <Link href={href} className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm hover:shadow-md">
      <span className="text-sm font-medium text-ink-900">{label}</span>
      <span className="text-xs font-medium text-primary-600">{cta} →</span>
    </Link>
  );
}

function GoalCard({ goal }) {
  const progress = goal.latestValue != null && goal.targetValue > 0 ? Math.min((goal.latestValue / goal.targetValue) * 100, 100) : null;
  return (
    <Link href={`/marketing-goals/${goal.id}`} className="rounded-xl bg-white p-4 shadow-sm hover:shadow-md">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{METRIC_LABELS[goal.metric] || goal.metric}</p>
      <p className="mt-1 text-lg font-semibold text-ink-900">
        {goal.latestValue != null ? goal.latestValue : '—'} <span className="text-sm font-normal text-gray-400">/ {goal.targetValue}</span>
      </p>
      {progress != null && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-gray-100">
          <div className="h-1.5 rounded-full bg-primary-500" style={{ width: `${progress}%` }} />
        </div>
      )}
      {goal.latestValue == null && <p className="mt-2 text-xs text-gray-400">No check-in yet</p>}
    </Link>
  );
}

function SetupChecklist({ checklist }) {
  const incomplete = checklist.filter((c) => !c.complete);
  if (incomplete.length === 0) return null;
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="font-display text-lg font-semibold text-ink-900">Get set up</p>
      <p className="mt-1 text-sm text-gray-500">A few things worth doing before everything else works at its best.</p>
      <div className="mt-4 flex flex-col gap-2">
        {checklist.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={`flex items-center gap-3 rounded-lg p-2.5 text-sm ${item.complete ? 'text-gray-400 line-through' : 'text-ink-900 hover:bg-gray-50'}`}
          >
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${item.complete ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-100 text-gray-400'}`}>
              {item.complete ? '✓' : ''}
            </span>
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { isLoading: authLoading, status } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data: userData } = useGetMeQuery(undefined, { skip: status !== 'authenticated' });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: summaryData, isLoading: summaryLoading } = useGetHomeSummaryQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: checklistData } = useGetSetupChecklistQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (authLoading || workspaceLoading || summaryLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const user = userData?.user;
  const organization = orgData?.organization;
  const summary = summaryData?.summary;
  const checklist = checklistData?.checklist || [];
  const attn = summary?.needsAttention || {};
  const hasAnyAttention =
    attn.pendingApprovalCount || attn.unreadInboxCount || attn.escalatedComplaintCount || attn.draftCampaignCount || attn.unanalyzedAdCount || attn.readyForDnaReport || attn.activeAnomalyCount || attn.pendingOptimizationCount;

  return (
    <AppLayout user={user} workspaceName={organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">Welcome back, {user?.name?.split(' ')[0]}</h1>
      <p className="mt-1 text-gray-500">Here's what's happening across {organization?.name || 'your workspace'} right now.</p>

      {hasAnyAttention > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-gray-400">Needs your attention</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AttentionItem count={attn.escalatedComplaintCount} label="Escalated complaint(s)" href="/inbox" />
            <AttentionItem count={attn.unreadInboxCount} label="Unread inbox item(s)" href="/inbox" />
            <AttentionItem count={attn.pendingApprovalCount} label="Post(s) awaiting approval" href="/scheduler" />
            <AttentionItem count={attn.draftCampaignCount} label="Campaign draft(s) to review" href="/campaign-builder" />
            <AttentionItem count={attn.unanalyzedAdCount} label="Ad(s) ready to analyze" href="/creative-intelligence" />
            <AttentionItem count={attn.activeAnomalyCount} label="Campaign anomal(y/ies) detected" href="/meta-ads" />
            <AttentionItem count={attn.pendingOptimizationCount} label="Optimization action(s) awaiting review" href="/optimization" />
            <AttentionFlag
              show={attn.readyForDnaReport}
              label="Enough data for a Creative DNA report"
              href="/creative-dna"
              cta="Generate it"
            />
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col gap-6">
          {summary?.goals?.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium uppercase tracking-wide text-gray-400">Goal progress</h2>
                <Link href="/marketing-goals" className="text-xs font-medium text-primary-600 hover:underline">View all</Link>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {summary.goals.slice(0, 6).map((g) => (
                  <GoalCard key={g.id} goal={g} />
                ))}
              </div>
            </div>
          )}

          {summary?.ads && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium uppercase tracking-wide text-gray-400">Meta Ads</h2>
                <Link href="/meta-ads" className="text-xs font-medium text-primary-600 hover:underline">Full dashboard</Link>
              </div>
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-5">
                <div><p className="text-xs text-gray-400">Spend</p><p className="text-sm font-semibold text-ink-900">{summary.ads.spend?.toLocaleString()}</p></div>
                <div><p className="text-xs text-gray-400">Revenue</p><p className="text-sm font-semibold text-ink-900">{summary.ads.revenue?.toLocaleString()}</p></div>
                <div><p className="text-xs text-gray-400">ROAS</p><p className="text-sm font-semibold text-ink-900">{summary.ads.roas != null ? `${summary.ads.roas.toFixed(2)}x` : '—'}</p></div>
                <div><p className="text-xs text-gray-400">CTR</p><p className="text-sm font-semibold text-ink-900">{summary.ads.ctr != null ? `${summary.ads.ctr.toFixed(2)}%` : '—'}</p></div>
                <div><p className="text-xs text-gray-400">Conversions</p><p className="text-sm font-semibold text-ink-900">{summary.ads.conversions?.toLocaleString()}</p></div>
              </div>
            </div>
          )}

          {summary?.upcomingPosts?.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-medium uppercase tracking-wide text-gray-400">Coming up</h2>
                <Link href="/scheduler" className="text-xs font-medium text-primary-600 hover:underline">View scheduler</Link>
              </div>
              <div className="flex flex-col gap-2">
                {summary.upcomingPosts.map((p) => (
                  <div key={p.id} className="rounded-xl bg-white p-3 text-sm shadow-sm">
                    <span className="font-medium text-ink-900">{p.accountName || p.platform}</span>{' '}
                    <span className="text-gray-400">· {new Date(p.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <p className="text-gray-500">{p.caption}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!summary?.goals?.length && !summary?.ads && !summary?.upcomingPosts?.length && (
            <Notice message="Nothing to show yet — set a marketing goal, schedule a post, or connect a Meta ad account to see real activity here." />
          )}
        </div>

        <div className="flex flex-col gap-6">
          <SetupChecklist checklist={checklist} />
        </div>
      </div>
    </AppLayout>
  );
}
