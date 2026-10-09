import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetLearningScorecardQuery,
  useGetLearningLedgerQuery,
  useGetLearningApplicationsQuery,
  useRefreshLearningLedgerMutation,
  useAssessCampaignsMutation,
  useRetryLearningProvenanceMutation,
} from '../store/api/learningApi';
import AppLayout from '../components/layout/AppLayout';
import PageHeader from '../components/common/PageHeader';
import Notice from '../components/common/Notice';
import FormError from '../components/common/FormError';
import Spinner from '../components/common/Spinner';
import { refreshOutcomes, unavailableSources } from '../utils/learning';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

const VERDICT = {
  BETTER: ['Better than before', 'bg-emerald-50 text-emerald-700'],
  SIMILAR: ['Similar to before', 'bg-gray-100 text-gray-600'],
  WORSE: ['Worse than before', 'bg-danger-50 text-danger-600'],
  INCONCLUSIVE: ['Inconclusive', 'bg-amber-50 text-amber-700'],
  PENDING: ['Too early', 'bg-primary-50 text-primary-700'],
};
const STATUS = {
  confirmed: ['Confirmed', 'bg-emerald-50 text-emerald-700', 'Seen again in later, independent periods'],
  supported: ['Supported', 'bg-primary-50 text-primary-700', 'Strong evidence, or seen again once'],
  hypothesis: ['Seen once', 'bg-amber-50 text-amber-700', 'Only offered as something worth testing'],
  contradicted: ['Contradicted', 'bg-danger-50 text-danger-600', 'Later evidence reversed it - no longer used'],
  retired: ['Retired', 'bg-gray-100 text-gray-500', 'Not seen for 120 days - no longer used'],
};
const MODE = { steer: 'lean toward', avoid: 'avoid', experiment: 'worth testing' };

function Badge({ cls, children, title }) {
  return <span title={title} className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

// What a campaign was actually given when it was built.
function Provenance({ organizationId, targetType, targetId }) {
  const { currentData: data, isFetching, isError } = useGetLearningApplicationsQuery({ organizationId, targetType, targetId });
  const [retry, { isLoading: retrying, error: retryError }] = useRetryLearningProvenanceMutation();
  if (isFetching) return <p className="text-xs text-gray-500">Loading…</p>;
  if (isError || !data) return <p className="text-xs text-red-600">We could not load what this campaign was given. Close and open it again to retry.</p>;
  const apps = data.applications || [];
  const prov = data.provenance || {};
  if (prov.status === 'failed') {
    return (
      <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">
        <p><b>We could not save which learnings this campaign was given</b> ({prov.error || 'unknown error'}). That does not mean it got none - the record is just missing, and this campaign is left out of the scorecard until it is saved.</p>
        {retryError && <p className="mt-1 text-red-700">{retryError.data?.message || 'Still could not save it.'}</p>}
        <button type="button" disabled={retrying} onClick={() => retry({ organizationId, targetType, targetId })} className="mt-1 rounded bg-amber-600 px-2 py-1 text-white disabled:opacity-60">{retrying ? 'Saving…' : 'Try saving again'}</button>
      </div>
    );
  }
  if (prov.status === 'unavailable') return <p className="text-xs text-amber-800">The learning ledger could not be read when this campaign was built, so it was built without learnings - that is a temporary fault, not a judgement that nothing was known.</p>;
  if (!apps.length) return <p className="text-xs text-gray-500">This campaign was built without any learnings (the ledger had nothing it could stand behind yet).</p>;
  return (
    <ul className="list-disc pl-5 text-xs text-ink-900">
      {apps.map((a, i) => <li key={i}><b>{MODE[a.mode]}</b> - {a.learning.source === 'experiment' && <span className="mr-1 rounded bg-indigo-50 px-1.5 text-[11px] text-indigo-700">controlled test</span>}{a.learning.claim} <span className="text-gray-400">({STATUS[a.statusAtTime]?.[0] || a.statusAtTime} at the time)</span></li>)}
    </ul>
  );
}

function CampaignRow({ a, organizationId }) {
  const [open, setOpen] = useState(false);
  const [label, cls] = VERDICT[a.verdict] || [a.verdict, 'bg-gray-100 text-gray-600'];
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium text-ink-900">{a.name}</p>
        <Badge cls={cls}>{label}</Badge>
        <span className="text-xs text-gray-500">{a.provenanceUnresolved ? 'record of what it was given not saved yet' : a.learningsApplied > 0 ? `built with ${a.learningsApplied} learning${a.learningsApplied === 1 ? '' : 's'}` : 'built without learnings'}</span>
      </div>
      {a.reasons.map((r) => <p key={r} className="mt-1 text-xs text-gray-600">{r}</p>)}
      {a.campaignWindow?.start && <p className="text-xs text-gray-400">First 14 serving days: {a.campaignWindow.start} to {a.campaignWindow.end} - compared with {a.baselineCampaigns.length} earlier campaign{a.baselineCampaigns.length === 1 ? '' : 's'}.</p>}
      <button type="button" className="mt-1 text-xs font-medium text-primary-600" onClick={() => setOpen(!open)}>{open ? 'Hide details' : 'What it was given, and the caveats'}</button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <Provenance organizationId={organizationId} targetType={a.targetType} targetId={a.targetId} />
          <ul className="list-disc pl-5 text-xs text-gray-500">{a.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function LearningCard({ l }) {
  const [label, cls, hint] = STATUS[l.status] || [l.status, 'bg-gray-100 text-gray-600', ''];
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge cls={cls} title={hint}>{label}</Badge>
        <span className="text-xs text-gray-500">{l.platform === 'google' ? 'Google' : 'Meta'}</span>
        {l.source === 'experiment' && <Badge cls="bg-indigo-50 text-indigo-700" title="Measured in a controlled A/B test: same audience, same budget, one change">Controlled test</Badge>}
      </div>
      <p className="mt-1 text-sm text-ink-900">{l.claim}</p>
      <p className="mt-1 text-xs text-gray-500">
        Seen in {l.observations} independent 30-day period{l.observations === 1 ? '' : 's'}
        {l.contradictions > 0 ? `, reversed ${l.contradictions} time${l.contradictions === 1 ? '' : 's'}` : ''}
        {l.appliedCount > 0 ? `. Followed in ${l.appliedCount} assessed campaign${l.appliedCount === 1 ? '' : 's'}: ${l.betterCount} better, ${l.worseCount} worse` : ''}.
      </p>
    </div>
  );
}

export default function LearningPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [tab, setTab] = useState('loop');
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const [assessment, setAssessment] = useState(null);
  const { data: score, isLoading } = useGetLearningScorecardQuery(organizationId, { skip: !organizationId });
  const { data: ledger } = useGetLearningLedgerQuery(organizationId, { skip: !organizationId });
  const [refresh, { isLoading: refreshing }] = useRefreshLearningLedgerMutation();
  const [assess, { isLoading: assessing }] = useAssessCampaignsMutation();

  if (authLoading || workspaceLoading) return <AppLayout><Spinner /></AppLayout>;
  const learnings = ledger?.learnings || [];
  const run = async (fn, set) => { setError(null); const r = await fn(organizationId); if (r.error) setError(r.error.data?.message || 'That did not work.'); else set?.(r.data); return r; };
  const runAssess = async () => { setError(null); setAssessment(null); const r = await assess(organizationId); setAssessment(r.error ? { ...(r.error.data || {}), state: 'failed', message: r.error.data?.message || 'The assessment did not work.' } : r.data); };
  const groups = [
    ['Worked', (l) => l.kind === 'WORKED' && ['confirmed', 'supported'].includes(l.status), 'Used to steer new campaigns'],
    ['Failed', (l) => l.kind === 'FAILED' && ['confirmed', 'supported'].includes(l.status), 'New campaigns are told to avoid or downplay these'],
    ['Seen once - worth testing', (l) => l.status === 'hypothesis', 'Not guidance yet: a success may be offered as one variation to test; a failure is not acted on'],
    ['No longer trusted', (l) => ['contradicted', 'retired'].includes(l.status), 'Reversed by later evidence, or gone stale - never used'],
  ];

  return (
    <AppLayout>
      <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4">
        <PageHeader title="Learning Loop" description="What your real campaigns showed worked and failed - given to the next campaign - and whether that campaign did better than the ones before it. Everything here is an association measured in your own data, not a proven cause." primary={{ label: 'Update learnings from my data', onClick: () => run(refresh, setReport), loading: refreshing }} secondary={[{ label: 'Assess my launched campaigns', onClick: runAssess, disabled: assessing }]} />
        <FormError message={error} />
        {report && (
          <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
            <p>{report.created} new, {report.replicated} seen again, {report.contradicted} reversed, {report.retired} retired. Counted once per independent 30-day period - updating twice in a month does not add evidence.</p>
            <ul className="mt-1 list-disc pl-5">{refreshOutcomes(report).map((o) => <li key={o.key} className={o.status === 'unavailable' ? 'text-amber-800' : ''}>{o.label}: {o.status === 'success' ? 'updated' : o.status === 'insufficient_data' ? `not enough data yet${o.note ? ` (${o.note})` : ''}` : `could not be reached${o.note ? ` (${o.note})` : ''}`}</li>)}</ul>
            {unavailableSources(report).length > 0 && <p className="mt-1 text-amber-800">{unavailableSources(report).length === 1 ? 'One source was' : `${unavailableSources(report).length} sources were`} unavailable, so what we already learned from {unavailableSources(report).length === 1 ? 'it' : 'them'} was left as it was - it has not been treated as wrong. Update again later.</p>}
          </div>
        )}
        {assessment && (
          <div className={`rounded-lg p-3 text-xs ${assessment.state === 'failed' ? 'bg-red-50 text-red-800' : assessment.state === 'partial' ? 'bg-amber-50 text-amber-900' : 'bg-gray-50 text-gray-600'}`} role="status" data-testid="assessment-result">
            <p className="font-medium">{{ failed: 'The assessment did not work', partial: 'Partly assessed - some of it did not work', succeeded: 'Assessment finished', none: 'Nothing to assess yet' }[assessment.state] || 'Assessment'}</p>
            <ul className="mt-1 list-disc pl-5">
              {Object.values(assessment.outcomes || {}).map((o) => (
                <li key={o.platform} data-testid={`assessment-${o.platform}`}>{o.message}{o.errors?.length > 1 && <ul className="list-[circle] pl-4">{o.errors.map((e) => <li key={e.draftId}>Campaign {e.draftId}: {e.message}</li>)}</ul>}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex gap-2 border-b border-gray-200">
          {[['loop', 'Is it working?'], ['learned', `What we've learned (${learnings.length})`]].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-primary-600 font-medium text-primary-700' : 'text-gray-500'}`}>{label}</button>
          ))}
        </div>
        {isLoading && <Spinner />}

        {tab === 'loop' && score && (
          <div className="flex flex-col gap-3">
            <div className="rounded-lg bg-gray-50 p-3 text-sm text-ink-900">{score.statements.map((s) => <p key={s} className="mb-1 last:mb-0">{s}</p>)}</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {[['Assessed', score.campaigns.assessed], ['Better', score.campaigns.better], ['Similar', score.campaigns.similar], ['Worse', score.campaigns.worse], ['Not decided yet', score.campaigns.pending + score.campaigns.inconclusive]].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">{k}</p><p className="text-2xl font-semibold text-ink-900">{v}</p></div>
              ))}
            </div>
            {score.assessments.length === 0 && <Notice message="No campaign has been assessed yet. A campaign is judged on its first 14 days of serving, against your earlier campaigns - use Assess once a launched campaign has run that long." />}
            {score.assessments.map((a) => <CampaignRow key={a.id} a={a} organizationId={organizationId} />)}
          </div>
        )}

        {tab === 'learned' && (
          <div className="flex flex-col gap-4">
            {learnings.length === 0 && <Notice message="Nothing learned yet. Learnings appear once your campaigns have enough real data - use Update learnings after a Google or Meta campaign has been running a few weeks." />}
            {groups.map(([title, test, note]) => {
              const list = learnings.filter(test);
              if (!list.length) return null;
              return (
                <div key={title} className="flex flex-col gap-2">
                  <div><p className="text-sm font-medium text-ink-900">{title} ({list.length})</p><p className="text-xs text-gray-500">{note}</p></div>
                  {list.map((l) => <LearningCard key={l.id} l={l} />)}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
