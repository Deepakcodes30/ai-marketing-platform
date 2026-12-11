import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import PageHeader from '../components/common/PageHeader';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import Section from '../components/home/Section';
import ViewChips from '../components/common/ViewChips';
import LearningPanel from '../components/analytics/panels/LearningPanel';
import ContentDnaPanel from '../components/analytics/panels/ContentDnaPanel';
import { INSIGHT_VIEWS, INSIGHTS_BASE, analyticsView, viewHref } from '../utils/analyticsViews';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';
import { useGetLearningLedgerQuery, useGetLearningScorecardQuery, useRefreshLearningLedgerMutation, useAssessCampaignsMutation } from '../store/api/learningApi';
import { useGetContentDnaQuery, useRefreshContentDnaMutation } from '../store/api/contentDnaApi';
import { overview, emptyText } from '../utils/insights';
import { unavailableSources } from '../utils/learning';

const msg = (r) => (r && r.error && ((r.error.data && r.error.data.message) || 'Something went wrong. Please try again.'))
  // a request that "worked" but only partly: say so rather than showing nothing
  || (r && r.data && r.data.state === 'partial' && r.data.message)
  || (r && r.data && r.data.sources && unavailableSources(r.data).length > 0 && `Some sources could not be reached (${unavailableSources(r.data).map((o) => o.label).join(', ')}); what was learned from them before is unchanged. Try again later.`)
  || null;

function InsightCard({ i }) {
  return (
    <li data-insight={i.id} className="py-5 first:pt-0">
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{i.area}</span>{i.source && <span className="text-xs text-gray-400">{i.source}</span>}</div>
      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-400">AI learned</p>
      <p className="mt-0.5 text-sm text-ink-900">{i.learned}</p>
      {i.evidence && <p className="mt-1 text-xs text-gray-500">{i.evidence}</p>}
      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-400">Recommended action</p>
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-ink-900">{i.action}</p>
        {i.href && <Link href={i.href} className="shrink-0 text-sm font-medium text-primary-600 hover:underline">{i.ctaLabel} →</Link>}
      </div>
      {i.note && <p className="mt-2 text-xs text-gray-400">{i.note}</p>}
    </li>
  );
}

// The Learning Loop and Content DNA, as conclusions: what the AI learned and what to do about it. The systems keep running underneath; their own pages hold the full evidence.
export default function AiInsightsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const router = useRouter();
  const view = analyticsView(INSIGHT_VIEWS, router.query.view);
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const ledger = useGetLearningLedgerQuery(organizationId, skip);
  const score = useGetLearningScorecardQuery(organizationId, skip);
  const dna = useGetContentDnaQuery(organizationId, skip);
  const [refreshLedger] = useRefreshLearningLedgerMutation();
  const [assess] = useAssessCampaignsMutation();
  const [refreshDna] = useRefreshContentDnaMutation();
  const [updating, setUpdating] = useState(false);
  const [problem, setProblem] = useState(null);

  if (authLoading || workspaceLoading) return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;

  const data = overview({ ledger: ledger.currentData, dna: dna.currentData, score: score.currentData });
  const both = { isLoading: ledger.isLoading && dna.isLoading, isError: ledger.isError && dna.isError, refetch: () => { ledger.refetch(); dna.refetch(); } };
  const loop = { isLoading: score.isLoading && dna.isLoading, isError: score.isError && dna.isError, refetch: () => { score.refetch(); dna.refetch(); } };

  // One button, three existing steps, all attempted; the first thing that went wrong is said.
  const update = async () => {
    setProblem(null); setUpdating(true);
    const results = [await refreshLedger(organizationId), await assess(organizationId), await refreshDna({ organizationId })];
    setProblem(results.map(msg).find(Boolean) || null); setUpdating(false);
  };

  return (
    <AppLayout>
      <PageHeader title="AI Insights" description="What the AI has learned from your real posts and campaigns, and what to do next." primary={{ label: 'Update insights', loadingLabel: 'Updating…', loading: updating || !organizationId, onClick: update, cost: { action: 'content_dna_refresh' } }} />
      {problem && <p id="update-problem" role="alert" className="mb-4 text-sm text-danger-600">{problem}</p>}

      <div className="mt-6 max-w-5xl">
        <ViewChips label="Insight views" items={INSIGHT_VIEWS} current={view.key} hrefFor={(v) => viewHref(INSIGHTS_BASE, v.key)} />
        <div id="insights-view" data-view={view.key}>
          {!router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : view.key === 'learning' ? <LearningPanel /> : view.key === 'content-dna' ? <ContentDnaPanel /> : (
      <div className="flex max-w-4xl flex-col gap-8">
        <Section id="working" title="Is it working?" state={loop} lines={2} empty={data.statements.length === 0 && !loop.isLoading ? 'Nothing to judge yet.' : undefined}>
          <div className="rounded-xl bg-gray-50 p-4">{data.statements.map((s) => <p key={s} className="mb-1 text-sm text-ink-900 last:mb-0">{s}</p>)}</div>
        </Section>

        <Section id="learned" title="What the AI learned" state={both} lines={4} empty={data.items.length === 0 && !both.isLoading ? emptyText : undefined}>
          {data.headline && <p className="mb-3 text-sm text-ink-900">{data.headline}</p>}
          <ul className="divide-y divide-gray-100">{data.items.map((i) => <InsightCard key={i.id} i={i} />)}</ul>
          {data.hidden > 0 && <p className="mt-2 text-xs text-gray-400">{data.hidden} more in the full evidence below.</p>}
        </Section>

        {data.ideas.length > 0 && (
          <Section id="ideas" title="Worth testing" state={{ isLoading: ledger.isLoading, isError: false }} lines={2}>
            <p className="mb-2 text-sm text-gray-500">Seen only once, so these are not guiding anything yet.</p>
            <ul className="divide-y divide-gray-100">{data.ideas.map((i) => (
              <li key={i.id} data-idea={i.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <p className="text-sm text-ink-900">{i.learned}</p><Link href={i.href} className="text-xs font-medium text-primary-600 hover:underline">{i.ctaLabel}</Link>
              </li>))}</ul>
          </Section>
        )}

        <p className="text-sm text-gray-500">Want the full evidence? <Link href="/insights?view=learning" className="font-medium text-primary-600 hover:underline">Learning Loop</Link> · <Link href="/insights?view=content-dna" className="font-medium text-primary-600 hover:underline">Content DNA</Link></p>
      </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
