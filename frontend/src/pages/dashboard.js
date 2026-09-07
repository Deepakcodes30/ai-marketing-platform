import { useSelector } from 'react-redux';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Check } from 'lucide-react';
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

// Attention items get a visibly different treatment from everything else
// on the page - a warm left accent and tinted background, not another
// identical white card - because they're the one thing here that's
// actually urgent, and should look like it.
function AttentionItem({ count, label, href }) {
  if (!count) return null;
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-lg border-l-[3px] border-amber-400 bg-amber-50/60 py-2.5 pl-3 pr-3 transition hover:bg-amber-50"
    >
      <span className="text-sm text-ink-900">{label}</span>
      <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-white">{count}</span>
    </Link>
  );
}

function AttentionFlag({ show, label, href, cta }) {
  if (!show) return null;
  return (
    <Link
      href={href}
      className="flex items-center justify-between rounded-lg border-l-[3px] border-amber-400 bg-amber-50/60 py-2.5 pl-3 pr-3 transition hover:bg-amber-50"
    >
      <span className="text-sm text-ink-900">{label}</span>
      <span className="flex items-center gap-1 text-xs font-medium text-primary-600">
        {cta} <ArrowRight size={12} />
      </span>
    </Link>
  );
}

function GoalCard({ goal }) {
  const progress = goal.latestValue != null && goal.targetValue > 0 ? Math.min((goal.latestValue / goal.targetValue) * 100, 100) : null;
  return (
    <Link href={`/marketing-goals/${goal.id}`} className="rounded-xl border border-gray-100 bg-white p-4 transition hover:border-primary-200">
      <p className="text-xs text-gray-400">{METRIC_LABELS[goal.metric] || goal.metric}</p>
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
    <div className="rounded-xl bg-primary-500 p-5 text-white">
      <p className="font-display text-lg font-semibold">Get set up</p>
      <p className="mt-1 text-sm text-primary-100">A few things worth doing before everything else works at its best.</p>
      <div className="mt-4 flex flex-col gap-1">
        {checklist.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={`flex items-center gap-3 rounded-lg p-2 text-sm transition ${
              item.complete ? 'text-primary-200 line-through' : 'text-white hover:bg-white/10'
            }`}
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                item.complete ? 'bg-white/20' : 'border border-white/40'
              }`}
            >
              {item.complete && <Check size={12} />}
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
    attn.pendingApprovalCount || attn.unreadInboxCount || attn.escalatedComplaintCount || attn.draftCampaignCount || attn.unanalyzedAdCount || attn.readyForDnaReport || attn.activeAnomalyCount || attn.pendingOptimizationCount || attn.unanalyzedGoogleAdCount || attn.readyForGoogleAdDnaReport || attn.contentItemsReadyCount || attn.googleDraftCampaignCount;

  return (
    <AppLayout user={user} workspaceName={organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">Welcome back, {user?.name?.split(' ')[0]}</h1>
      <p className="mt-1 text-gray-500">Here's what's happening across {organization?.name || 'your workspace'} right now.</p>

      {hasAnyAttention > 0 && (
        <div className="mt-6">
          <div className="mb-2 flex items-center gap-1.5">
            <AlertCircle size={15} className="text-amber-500" />
            <h2 className="text-sm font-medium text-ink-900">Needs your attention</h2>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <AttentionItem count={attn.escalatedComplaintCount} label="Escalated complaint(s)" href="/inbox" />
            <AttentionItem count={attn.unreadInboxCount} label="Unread inbox item(s)" href="/inbox" />
            <AttentionItem count={attn.pendingApprovalCount} label="Post(s) awaiting approval" href="/scheduler" />
            <AttentionItem count={attn.contentItemsReadyCount} label="Generated post(s) ready to review" href="/content-batches" />
            <AttentionItem count={attn.draftCampaignCount} label="Campaign draft(s) to review" href="/campaign-builder" />
            <AttentionItem count={attn.googleDraftCampaignCount} label="Google campaign draft(s) to review" href="/campaign-builder?platform=google" />
            <AttentionItem count={attn.unanalyzedAdCount} label="Ad(s) ready to analyze" href="/creative-intelligence" />
            <AttentionItem count={attn.unanalyzedGoogleAdCount} label="Google ad(s) ready to analyze" href="/google-creative-intelligence" />
            <AttentionItem count={attn.activeAnomalyCount} label="Campaign anomal(y/ies) detected" href="/meta-ads" />
            <AttentionItem count={attn.pendingOptimizationCount} label="Optimization action(s) awaiting review" href="/optimization" />
            <AttentionFlag
              show={attn.readyForDnaReport}
              label="Enough data for a Creative DNA report"
              href="/creative-dna"
              cta="Generate it"
            />
            <AttentionFlag
              show={attn.readyForGoogleAdDnaReport}
              label="Enough data for a Google Ad Copy DNA report"
              href="/google-creative-intelligence"
              cta="Generate it"
            />
          </div>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col gap-8">
          {summary?.goals?.length > 0 && (
            <div>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-semibold text-ink-900">Goal progress</h2>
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
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-semibold text-ink-900">Meta Ads</h2>
                <Link href="/meta-ads" className="text-xs font-medium text-primary-600 hover:underline">Full dashboard</Link>
              </div>
              <div className="grid grid-cols-3 gap-4 rounded-xl border border-gray-100 bg-white p-4 sm:grid-cols-5">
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
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-semibold text-ink-900">Coming up</h2>
                <Link href="/scheduler" className="text-xs font-medium text-primary-600 hover:underline">View scheduler</Link>
              </div>
              <div className="flex flex-col divide-y divide-gray-100 rounded-xl border border-gray-100 bg-white">
                {summary.upcomingPosts.map((p) => (
                  <div key={p.id} className="p-3 text-sm">
                    <span className="font-medium text-ink-900">{p.accountName || p.platform}</span>{' '}
                    <span className="text-gray-400">· {new Date(p.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <p className="mt-0.5 text-gray-500">{p.caption}</p>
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
