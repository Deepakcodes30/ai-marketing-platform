import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import Section from '../components/home/Section';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';
import { useGetLearningLedgerQuery, useGetLearningScorecardQuery, useRefreshLearningLedgerMutation, useAssessCampaignsMutation } from '../store/api/learningApi';
import { useGetContentDnaQuery, useRefreshContentDnaMutation } from '../store/api/contentDnaApi';
import { overview, emptyText } from '../utils/insights';

const msg = (r) => (r && r.error && ((r.error.data && r.error.data.message) || 'Something went wrong. Please try again.')) || null;
const AREA = { Content: 'bg-primary-50 text-primary-700', 'Meta ads': 'bg-blue-50 text-blue-700', 'Google ads': 'bg-emerald-50 text-emerald-700' };

function InsightCard({ i }) {
  return (
    <li data-insight={i.id} className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${AREA[i.area] || 'bg-gray-100 text-gray-600'}`}>{i.area}</span>{i.source && <span className="text-xs text-gray-400">{i.source}</span>}</div>
      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-400">AI learned</p>
      <p className="mt-0.5 text-sm text-ink-900">{i.learned}</p>
      {i.evidence && <p className="mt-1 text-xs text-gray-500">{i.evidence}</p>}
      <p className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-400">Recommended action</p>
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-ink-900">{i.action}</p>
        {i.href && <Link href={i.href} className="rounded-lg bg-primary-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-primary-600">{i.ctaLabel}</Link>}
      </div>
      {i.note && <p className="mt-2 text-xs text-gray-400">{i.note}</p>}
    </li>
  );
}

// The Learning Loop and Content DNA, as conclusions: what the AI learned and what to do about it. The systems keep running underneath; their own pages hold the full evidence.
export default function AiInsightsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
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

  const data = overview({ ledger: ledger.data, dna: dna.data, score: score.data });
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="font-display text-2xl font-bold text-ink-900">AI Insights</h1><p className="mt-1 text-gray-500">What the AI has learned from your real posts and campaigns, and what to do next.</p></div>
        <button type="button" onClick={update} disabled={updating || !organizationId} className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">{updating ? 'Updating…' : 'Update insights'}</button>
      </div>
      {problem && <p id="update-problem" role="alert" className="mt-3 text-sm text-danger-600">{problem}</p>}

      <div className="mt-6 flex max-w-4xl flex-col gap-8">
        <Section id="working" title="Is it working?" state={loop} lines={2} empty={data.statements.length === 0 && !loop.isLoading ? 'Nothing to judge yet.' : undefined}>
          <div className="rounded-xl bg-gray-50 p-4">{data.statements.map((s) => <p key={s} className="mb-1 text-sm text-ink-900 last:mb-0">{s}</p>)}</div>
        </Section>

        <Section id="learned" title="What the AI learned" state={both} lines={4} empty={data.items.length === 0 && !both.isLoading ? emptyText : undefined}>
          {data.headline && <p className="mb-3 text-sm text-ink-900">{data.headline}</p>}
          <ul className="flex flex-col gap-3">{data.items.map((i) => <InsightCard key={i.id} i={i} />)}</ul>
          {data.hidden > 0 && <p className="mt-2 text-xs text-gray-400">{data.hidden} more in the full evidence below.</p>}
        </Section>

        {data.ideas.length > 0 && (
          <Section id="ideas" title="Worth testing" state={{ isLoading: ledger.isLoading, isError: false }} lines={2}>
            <p className="mb-2 text-sm text-gray-500">Seen only once, so these are not guiding anything yet.</p>
            <ul className="flex flex-col gap-2">{data.ideas.map((i) => (
              <li key={i.id} data-idea={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white px-4 py-3">
                <p className="text-sm text-ink-900">{i.learned}</p><Link href={i.href} className="text-xs font-medium text-primary-600 hover:underline">{i.ctaLabel}</Link>
              </li>))}</ul>
          </Section>
        )}

        <p className="text-sm text-gray-500">Want the full evidence? <Link href="/learning" className="font-medium text-primary-600 hover:underline">Learning Loop</Link> · <Link href="/content-dna" className="font-medium text-primary-600 hover:underline">Content DNA</Link></p>
      </div>
    </AppLayout>
  );
}
