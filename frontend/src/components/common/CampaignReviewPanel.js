import { useGetCampaignReviewQuery, useRunCampaignAiReviewMutation } from '../../store/api/campaignBuilderApi';
import { useGetGoogleCampaignReviewQuery, useRunGoogleCampaignAiReviewMutation } from '../../store/api/googleCampaignBuilderApi';
import { isInsufficientCredits } from '../../utils/credits';
import {
  verdictInfo, levelInfo, byArea, countsLine, canApprove as scorecardAllowsApproval, blockers as blockersOf,
  aiReviewStale, aiReviewSummary, concerns, planUseNote, changeLine,
} from '../../utils/campaignReview';
import Spinner from './Spinner';
import CreditCost from './CreditCost';

const TONE = {
  ready: 'bg-emerald-50 text-emerald-700',
  warn: 'bg-amber-50 text-amber-800',
  blocked: 'bg-danger-50 text-danger-700',
  off: 'bg-gray-100 text-gray-500',
};

// One hook for both platforms: the scorecard for a draft that is still waiting for approval. Only a draft is scored (an approved or rejected one has nothing left to decide).
export function useCampaignReview(platform, organizationId, draft) {
  const skip = !organizationId || !draft || draft.status !== 'draft';
  const args = { organizationId, draftId: draft?.id };
  const meta = useGetCampaignReviewQuery(args, { skip: skip || platform !== 'meta' });
  const google = useGetGoogleCampaignReviewQuery(args, { skip: skip || platform !== 'google' });
  const q = platform === 'google' ? google : meta;
  const scorecard = q.data?.scorecard || null;
  return { scorecard, aiReview: q.data?.aiReview || null, isLoading: q.isLoading, error: q.error, canApprove: scorecardAllowsApproval(scorecard), blockers: blockersOf(scorecard), refetch: q.refetch };
}

function Item({ item }) {
  const lv = levelInfo(item.level);
  return (
    <li className="flex gap-2 py-1.5">
      <span className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${TONE[lv.tone]}`}>{lv.label}</span>
      <div className="min-w-0 text-sm">
        <p className="text-ink-900">{item.title}</p>
        {item.detail && <p className="mt-0.5 text-xs text-gray-500">{item.detail}</p>}
        {item.fix && <p className="mt-0.5 text-xs text-gray-700"><span className="font-medium">What to do: </span>{item.fix}</p>}
      </div>
    </li>
  );
}

function AiReview({ review, draft, onRun, running, error }) {
  const stale = aiReviewStale(review, draft);
  const noCredits = isInsufficientCredits(error);
  return (
    <div className="mt-3 border-t border-gray-100 pt-3" data-testid="ai-review">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">AI review (optional)</p>
        <button type="button" onClick={onRun} disabled={running} className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">
          {running ? 'Reviewing…' : review ? 'Review again' : 'Ask the AI to review this'}
        </button>
        <CreditCost action="campaign_review" />
      </div>
      {!review && !error && <p className="mt-1 text-xs text-gray-500">A second opinion on fit with your business, audience logic, message and overall coherence. It never predicts results.</p>}
      {error && <p role="alert" className="mt-2 text-xs text-danger-600">{noCredits ? (error.data?.message || 'You are out of credits for this.') : (error.data?.message || 'Could not run the review right now. Try again in a moment.')}</p>}
      {review && (
        <div className="mt-2">
          {stale && <p className="mb-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">You changed this draft after this review ran, so it may no longer apply.</p>}
          <p className="text-xs text-gray-600">{aiReviewSummary(review)}</p>
          <ul className="mt-1 divide-y divide-gray-50">
            {review.areas.map((a) => (
              <li key={a.area} className="flex gap-2 py-1.5 text-sm">
                <span className={`mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${a.verdict === 'concern' ? TONE.warn : TONE.ready}`}>{a.verdict === 'concern' ? 'Concern' : 'Good'}</span>
                <div><p className="font-medium text-ink-900">{a.label}</p>{a.note && <p className="text-xs text-gray-600">{a.note}</p>}</div>
              </li>
            ))}
          </ul>
          {review.recommendations?.length > 0 && concerns(review).length >= 0 && (
            <div className="mt-1"><p className="text-xs font-medium text-gray-700">Suggested changes</p><ul className="list-disc pl-5 text-xs text-gray-600">{review.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
          )}
        </div>
      )}
    </div>
  );
}

// The review of a draft before approval: a verdict, what must be fixed, what to look at, and every check behind it. Shown only while the draft is waiting for a decision.
export default function CampaignReviewPanel({ platform, organizationId, draft }) {
  const { scorecard, aiReview, isLoading, error } = useCampaignReview(platform, organizationId, draft);
  const [runMeta, metaState] = useRunCampaignAiReviewMutation();
  const [runGoogle, googleState] = useRunGoogleCampaignAiReviewMutation();
  const [run, state] = platform === 'google' ? [runGoogle, googleState] : [runMeta, metaState];
  if (!draft || draft.status !== 'draft') return null;
  if (isLoading) return <div className="mt-3"><Spinner /></div>;
  if (error || !scorecard) return null; // the server checks again at approval, so a missing review never hides a problem
  const v = verdictInfo(scorecard);
  const groups = byArea(scorecard);
  const open = scorecard.verdict !== 'ready';
  return (
    <div className="mt-3 rounded-xl border border-gray-200 p-4" data-testid="campaign-review" data-verdict={scorecard.verdict}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Review before approving</p>
          <p className="mt-0.5 text-sm text-gray-600">{v.blurb}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${TONE[v.tone]}`}>{v.label}</span>
      </div>
      <p className="mt-1 text-xs text-gray-400">{countsLine(scorecard)}</p>

      <details className="mt-2" open={open}>
        <summary className="cursor-pointer text-xs font-medium text-primary-600">{open ? 'Hide checks' : 'Show all checks'}</summary>
        <div className="mt-2 flex flex-col gap-3">
          {groups.map((g) => (
            <div key={g.key}>
              <p className="text-xs font-semibold text-gray-700">{g.label}</p>
              <ul className="divide-y divide-gray-50">{g.items.map((i) => <Item key={i.id} item={i} />)}</ul>
            </div>
          ))}
        </div>
      </details>
      <p className="mt-2 text-[11px] text-gray-400">{scorecard.note}</p>
      <AiReview review={aiReview} draft={draft} running={state.isLoading} error={state.error} onRun={() => run({ organizationId, draftId: draft.id })} />
    </div>
  );
}

// Why approval is switched off, shown next to the disabled button.
export function BlockedNote({ blockers }) {
  if (!blockers?.length) return null;
  return (
    <p role="status" className="mt-2 text-xs text-danger-700" data-testid="approval-blocked">
      Approval is off until {blockers.length === 1 ? 'one thing is' : `${blockers.length} things are`} fixed: {blockers.map((b) => b.title.replace(/\.$/, '')).join('; ')}.
    </p>
  );
}

// How the saved plan was used for this draft.
export function PlanUse({ draft }) {
  const note = planUseNote(draft);
  if (!note) return null;
  return <p className={`mt-1 rounded px-2 py-1 text-[11px] ${TONE[note.tone]}`} data-testid="plan-use">{note.text}</p>;
}

// The stop when a saved plan no longer matches the campaign being built: what changed, and the two ways forward.
export function PlanOutOfDate({ details, onReuse, onNewPlan, busy }) {
  if (!details) return null;
  return (
    <div className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4" role="alert" data-testid="plan-out-of-date">
      <p className="text-sm font-semibold text-amber-900">This saved plan is out of date</p>
      <p className="mt-1 text-sm text-amber-800">It was written for a different situation than the campaign you are building now:</p>
      <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
        {details.changes.map((c, i) => <li key={i}>{c.label}{changeLine(c) && <span className="text-amber-700"> ({changeLine(c)})</span>}</li>)}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onNewPlan} disabled={busy} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50">Make a new plan</button>
        <button type="button" onClick={onReuse} disabled={busy} className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50">{busy ? 'Building…' : 'Use it as background anyway'}</button>
      </div>
      <p className="mt-2 text-xs text-amber-700">Used as background, the old plan is only history: the AI is told it is outdated and its objective is not enforced.</p>
    </div>
  );
}
