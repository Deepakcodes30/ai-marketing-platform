import { useGetAssetReviewsQuery, useAssetReviewActionMutation } from '../../store/api/assetReviewApi';

// The quality state of a generated picture (or of each carousel slide), why, and what a person can do about it.
const REASONS = {
  never_reviewed: 'It was never checked automatically', review_unavailable: 'The automated check was unavailable', review_off: 'Automated checking is switched off',
  product_not_visible: 'The product is not clearly visible', product_differs: 'The product looks different from your photo', text_in_image: 'Unwanted text in the picture',
  distorted: 'Distorted shapes or anatomy', low_quality: 'Low image quality', scene_mismatch: 'The scene does not match the brief', zone_not_clear: 'The text area is busy',
  text_unreadable: 'Text is hard to read', low_score: 'Scored too low', middling_score: 'Only an average score', judge_rejected: 'Rejected by the quality judge',
  judge_weak: 'The quality judge had doubts', carousel_design_weak: 'The carousel as a whole scored poorly on design', picture_missing: 'Its picture could not be generated', busy_text_zone: 'The text area is busy', no_product_reference: 'No product photo to compare with',
};
const LOOK = {
  passed: ['Passed automated check', 'bg-green-100 text-green-800'], needs_review: ['Needs review', 'bg-amber-100 text-amber-800'],
  unjudged: ['Not checked', 'bg-gray-200 text-gray-700'], failed: ['Failed check', 'bg-red-100 text-red-800'],
};
const BUTTON = 'rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-ink-900 hover:bg-gray-100 disabled:opacity-50';
const reasonText = (r) => REASONS[r] || r.replace(/^(review|judge)_/, '').replace(/_/g, ' ');

export { LOOK, reasonText };

export default function AssetReview({ organizationId, sourceType, sourceId }) {
  const skip = !organizationId || !sourceId || !['creative', 'carousel'].includes(sourceType);
  const { data: assets = [], isError } = useGetAssetReviewsQuery({ organizationId, sourceType, sourceId }, { skip });
  const [act, { isLoading, error }] = useAssetReviewActionMutation();
  if (skip) return null;
  if (isError) return <p className="mt-2 text-xs text-gray-500">The quality status could not be loaded.</p>;

  const run = (versionId, action) => act({ organizationId, versionId, action });
  return (
    <ul className="mt-2 space-y-2" aria-label="Image quality status">
      {assets.map((a, i) => {
        const [label, color] = LOOK[a.state] || LOOK.unjudged;
        return (
          <li key={a.versionId} className="text-xs text-gray-600">
            {assets.length > 1 && <span className="mr-1 font-medium">{a.slideKey === 'cover' ? 'Cover' : `Slide ${i + 1}`}</span>}
            <span className={`inline-block rounded-full px-2 py-0.5 font-medium ${color}`}>{label}</span>
            {a.approval && <span className="ml-1">Approved by {a.approval.userName || 'a team member'}</span>}
            {a.state !== 'passed' && a.reasons.length > 0 && <span className="mt-0.5 block">{a.reasons.map(reasonText).join('. ')}.</span>}
            {a.state === 'failed' && <span className="block text-red-700">It cannot be published. Regenerate or correct it.</span>}
            <span className="mt-1 flex flex-wrap gap-1">
              {['needs_review', 'unjudged'].includes(a.state) && !a.approval && <button type="button" className={BUTTON} disabled={isLoading} onClick={() => run(a.versionId, 'approve')}>Approve for publishing</button>}
              {a.approval && <button type="button" className={BUTTON} disabled={isLoading} onClick={() => run(a.versionId, 'withdraw')}>Withdraw approval</button>}
              {a.state === 'unjudged' && <button type="button" className={BUTTON} disabled={isLoading} onClick={() => run(a.versionId, 'retry')}>Retry automated check</button>}
            </span>
          </li>
        );
      })}
      {error && <li className="text-xs text-red-700">{error.data?.error?.message || 'That did not work. Please try again.'}</li>}
    </ul>
  );
}
