import { useState } from 'react';
import Link from 'next/link';
import { Lightbulb, Sparkles } from 'lucide-react';
import { useGetContentOpportunitiesQuery, useGenerateContentOpportunitiesMutation, useUpdateContentOpportunityStatusMutation, useDeleteContentOpportunityMutation } from '../../../store/api/contentOpportunityApi';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import { offerable, dismissedIdeas, EMOTION_LABEL, FORMAT_LABEL, DISMISS_NOTE, DELETE_NOTE } from '../../../utils/ideas';
import { isInsufficientCredits } from '../../../utils/credits';
import CreditCost from '../../common/CreditCost';

const errText = (e) => (e && e.status === 403 ? (e.data?.message || 'Content ideas are not part of your plan.') : isInsufficientCredits(e) ? (e.data?.message || 'You are out of credits for this.') : e?.data?.message || 'Could not find ideas right now. Try again in a moment.');

// "Not sure what to make?" An optional first step: ideas that rest on the business's own facts. Picking one fills in the form and travels with the request.
export default function IdeasPanel({ organizationId, onUse }) {
  const [open, setOpen] = useState(false);
  const list = useGetContentOpportunitiesQuery({ organizationId }, { skip: !organizationId || !open });
  const [find, { isLoading: finding, error: findError }] = useGenerateContentOpportunitiesMutation();
  const ideas = offerable(list.data?.opportunities);
  const dismissed = dismissedIdeas(list.data?.opportunities);
  const org = useGetOrganizationQuery(organizationId, { skip: !organizationId }).data?.organization;
  const canEdit = !org || String(org.role).toLowerCase() !== 'viewer'; // a viewer can read ideas but not change them
  const [setStatus] = useUpdateContentOpportunityStatusMutation();
  const [remove] = useDeleteContentOpportunityMutation();
  const [showDismissed, setShowDismissed] = useState(false);
  const [confirming, setConfirming] = useState(null); // the idea waiting for "delete for good?"
  const [manageError, setManageError] = useState('');
  const [note, setNote] = useState('');
  const change = async (idea, status, message) => {
    setManageError(''); setNote('');
    const res = await setStatus({ organizationId, opportunityId: idea.id, status });
    if (res.error) setManageError(res.error.data?.message || 'Could not change that idea. Please try again.'); else setNote(message);
  };
  const erase = async (idea) => {
    setManageError(''); setNote('');
    const res = await remove({ organizationId, opportunityId: idea.id });
    setConfirming(null);
    if (res.error) setManageError(res.error.data?.message || 'Could not delete that idea. Please try again.'); else setNote('Idea deleted.');
  };
  const loadError = list.error && list.error.status !== 404 ? list.error : null;

  return (
    <section aria-label="Start from an idea" className="mt-8 rounded-2xl border border-dashed border-gray-300 bg-white p-5" id="ideas">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><h2 className="flex items-center gap-2 font-display text-base font-semibold text-ink-900"><Lightbulb size={16} className="text-amber-500" aria-hidden="true" />Not sure what to make?</h2>
          <p className="mt-0.5 text-sm text-gray-500">Start from an idea that rests on your own products, audience and goals.</p></div>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-primary-600 hover:border-primary-300">{open ? 'Hide ideas' : 'Show ideas'}</button>
      </div>
      {open && (
        <div className="mt-4">
          {list.isLoading ? <p className="text-sm text-gray-500">Loading your ideas…</p> : loadError ? <p className="text-sm text-gray-500" role="alert">{errText(loadError)}</p> : ideas.length === 0 ? <p className="text-sm text-gray-500" id="no-ideas">No ideas yet. Find some below; each one names the facts it rests on.</p> : (
            <ul className="flex flex-col gap-3" id="idea-list">
              {ideas.map((i) => (
                <li key={i.id} data-idea={i.id} className="rounded-xl border border-gray-100 p-4">
                  <p className="text-sm font-medium text-ink-900">{i.angle}</p>
                  <p className="mt-1 text-xs text-gray-500">{FORMAT_LABEL[i.format] || i.format} · for {i.audience} · feeling: {EMOTION_LABEL[i.desiredEmotion] || i.desiredEmotion}</p>
                  <p className="mt-1.5 text-sm text-gray-600"><span className="font-medium text-gray-700">The insight:</span> {i.insight}</p>
                  {Array.isArray(i.evidence) && i.evidence.length > 0 && <p className="mt-1 text-xs text-gray-500"><span className="font-medium">Rests on:</span> {i.evidence.join(' · ')}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => onUse(i)} className="rounded-lg bg-primary-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-600">Use this idea</button>
                    {canEdit && <button type="button" onClick={() => change(i, 'dismissed', 'Idea hidden. ' + DISMISS_NOTE)} aria-label={`Not for me: ${i.angle}`} className="text-sm font-medium text-gray-500 hover:text-gray-700 hover:underline">Not for me</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {manageError && <p role="alert" id="idea-manage-error" className="mt-3 text-sm text-danger-500">{manageError}</p>}
          {note && <p role="status" id="idea-note" className="mt-3 text-sm text-gray-600">{note}</p>}
          {dismissed.length > 0 && (
            <div className="mt-4" id="dismissed-ideas">
              <button type="button" onClick={() => setShowDismissed(!showDismissed)} aria-expanded={showDismissed} className="text-sm font-medium text-gray-500 hover:text-gray-700 hover:underline">{showDismissed ? 'Hide' : 'Show'} dismissed ideas ({dismissed.length})</button>
              {showDismissed && (
                <ul className="mt-2 flex flex-col gap-2">
                  {dismissed.map((i) => (
                    <li key={i.id} data-dismissed={i.id} className="rounded-xl bg-gray-50 p-3">
                      <p className="text-sm text-gray-600">{i.angle}</p>
                      {canEdit && (confirming === i.id ? (
                        <p className="mt-2 text-sm text-gray-600">{DELETE_NOTE}{' '}
                          <button type="button" onClick={() => erase(i)} className="font-medium text-danger-500 hover:underline">Delete for good</button>{' '}
                          <button type="button" onClick={() => setConfirming(null)} className="font-medium text-gray-500 hover:underline">Keep it</button></p>
                      ) : (
                        <div className="mt-2 flex gap-3 text-sm font-medium">
                          <button type="button" onClick={() => change(i, 'suggested', 'Idea brought back.')} aria-label={`Bring back: ${i.angle}`} className="text-primary-600 hover:underline">Bring back</button>
                          <button type="button" onClick={() => setConfirming(i.id)} aria-label={`Delete: ${i.angle}`} className="text-gray-500 hover:text-danger-500 hover:underline">Delete</button>
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {findError && <p role="alert" className="mt-3 text-sm text-danger-500">{errText(findError)}{findError.status === 403 && <>{' '}<Link href="/settings/billing" className="font-medium underline">See plans</Link></>}</p>}
          <button type="button" disabled={finding} onClick={() => find({ organizationId, count: 5 })} className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-primary-200 px-3.5 py-2 text-sm font-medium text-primary-600 hover:bg-primary-50 disabled:opacity-50"><Sparkles size={14} />{finding ? 'Finding ideas…' : 'Find new ideas'}</button>
          <p className="mt-1.5"><CreditCost action="opportunity_generate" /></p>
        </div>
      )}
    </section>
  );
}
