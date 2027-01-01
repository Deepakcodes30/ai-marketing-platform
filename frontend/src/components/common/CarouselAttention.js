import { useGetAssetReviewsQuery } from '../../store/api/assetReviewApi';
import { LOOK, reasonText } from './AssetReview';

// Which slides may not be published yet, in one place that cannot be missed. `index` 0 is the cover.
export const useSlideProblems = (organizationId, carousel) => {
  const { data: assets = [] } = useGetAssetReviewsQuery({ organizationId, sourceType: 'carousel', sourceId: carousel?.id }, { skip: !organizationId || !carousel?.id });
  return assets.filter((a) => !a.eligible).map((a) => ({
    ...a, index: a.slideKey === 'cover' ? 0 : Number(a.slideKey.slice(1)), // slide keys are s1, s2 …
  }));
};

export default function CarouselAttention({ problems, onSelect }) {
  if (!problems.length) return null;
  const failed = problems.filter((p) => p.state === 'failed').length;
  return (
    <div role="alert" className={`mt-2 rounded-lg border p-3 ${failed ? 'border-red-400 bg-red-50' : 'border-amber-400 bg-amber-50'}`}>
      <p className="text-sm font-semibold text-ink-900">
        Not ready to publish: {problems.length === 1 ? '1 slide needs' : `${problems.length} slides need`} attention{failed > 0 && `, ${failed} failed the quality check`}.
      </p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {problems.map((p) => (
          <li key={p.versionId}>
            <button type="button" disabled={!onSelect} onClick={() => onSelect && onSelect(p.index)} title={p.reasons.map(reasonText).join('. ')}
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${(LOOK[p.state] || LOOK.unjudged)[1]}`}>
              Slide {p.index + 1}: {(LOOK[p.state] || LOOK.unjudged)[0]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// laid over the picture itself, so a bad slide is not mistaken for an approved one
export function SlideFlag({ problems, index }) {
  const p = problems.find((x) => x.index === index);
  if (!p) return null;
  return (
    <p className={`absolute inset-x-0 top-0 rounded-t-lg px-3 py-2 text-xs font-semibold text-white ${p.state === 'failed' ? 'bg-red-700' : 'bg-amber-700'}`}>
      {p.state === 'failed' ? 'Do not publish: failed the quality check.' : 'Not approved for publishing.'} {p.reasons.map(reasonText).join('. ')}.
    </p>
  );
}
