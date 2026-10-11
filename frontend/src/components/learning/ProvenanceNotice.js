import { useGetLearningApplicationsQuery, useRetryLearningProvenanceMutation } from '../../store/api/learningApi';

// "Which learnings was this campaign given?" has three answers a person must be able to tell apart: it was given some (nothing to say here), it was
// given none because the ledger could not be read (a temporary fault), or the record of what it was given could not be saved (so we do not know).
// The last one is retryable. Reads the record itself, so it is right whenever a draft is opened, not only right after it was built.
// targetType: 'meta_campaign_draft' | 'google_campaign_draft'.
export default function ProvenanceNotice({ organizationId, targetType, targetId }) {
  const { currentData, isError } = useGetLearningApplicationsQuery({ organizationId, targetType, targetId }, { skip: !organizationId || !targetId });
  const [retry, { isLoading, error }] = useRetryLearningProvenanceMutation();
  if (isError) return null; // the Learning Loop page reports a read failure; this notice only adds information
  const p = currentData && currentData.provenance;
  if (!p || p.status === 'recorded' || p.status === 'legacy') return null;
  if (p.status === 'unavailable') {
    return <p data-provenance="unavailable" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">What your earlier campaigns taught us could not be read when this draft was built, so it was built without it. That was a temporary fault - nothing else is affected.</p>;
  }
  return (
    <div data-provenance="failed" role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
      <p>Your draft is saved. We could not record which learnings it was given, so the Learning Loop will not count this campaign until that is saved. It does <b>not</b> mean it was built without learnings.</p>
      {error && <p className="mt-1 text-danger-600">{error.data?.message || 'Still could not save it.'}</p>}
      <button type="button" onClick={() => retry({ organizationId, targetType, targetId })} disabled={isLoading} className="mt-1 font-medium underline">{isLoading ? 'Saving…' : 'Try saving again'}</button>
    </div>
  );
}
