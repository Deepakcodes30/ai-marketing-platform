// Moved here from its own page (/carousels): the carousels panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useGetCarouselsQuery, useDeleteCarouselMutation, useRegenerateSlideMutation } from '../../../store/api/carouselApi';
import Spinner from '../../common/Spinner';
import CreateFlow from '../create/CreateFlow';
import JumpToList from '../create/JumpToList';
import PublishCarousel from '../PublishCarousel';
import { hasPendingWithin, PENDING_POLL_MS } from '../../../utils/carouselPublish';
import AssetReview from '../../common/AssetReview';
import CarouselAttention, { SlideFlag, useSlideProblems } from '../../common/CarouselAttention';

// Remakes the picture of the slide on screen; the other slides are not touched.
function RegenerateSlide({ carousel, organizationId, index }) {
  const [instruction, setInstruction] = useState('');
  const [regenerate, { isLoading, error }] = useRegenerateSlideMutation();
  if (carousel.plan?.slideImagery !== 'per_slide' || !carousel.plan.storyboard?.[index]?.needsImage) return null;
  const slideKey = index === 0 ? 'cover' : carousel.slides[index - 1]?.id;
  const limit = carousel.slideRegenerationLimit;
  const left = Math.max(0, limit - (carousel.plan.regenerations?.[slideKey] || 0));
  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <input aria-label="What to change on this slide" className="min-w-0 flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs" placeholder="What to change (optional)" maxLength={300} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        <button type="button" disabled={isLoading || left <= 0} onClick={() => regenerate({ organizationId, carouselId: carousel.id, slideKey, instruction })} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium disabled:opacity-50">{isLoading ? 'Working…' : 'Regenerate slide'}</button>
      </div>
      <p className="mt-1 text-xs text-gray-400">{left} of {limit} left for this slide{left === 0 && '. If it is still not right, create the carousel again.'}</p>
      {error && <p className="text-xs text-danger-700">{error.data?.error?.message || 'That did not work.'}</p>}
    </div>
  );
}

function CarouselCard({ carousel, organizationId }) {
  const [slideIndex, setSlideIndex] = useState(0);
  const problems = useSlideProblems(organizationId, carousel.status === 'completed' ? carousel : null);
  const [deleteCarousel, { isLoading: deleting }] = useDeleteCarouselMutation();
  const [posting, setPosting] = useState(false);

  const allSlides = carousel.coverImageUrl
    ? [{ heading: carousel.coverHeadline, imageUrl: carousel.coverImageUrl, isCover: true, role: carousel.plan?.slides?.[0]?.role }, ...(carousel.slides || [])]
    : carousel.slides || [];
  const current = allSlides[slideIndex];

  return (
    <div id={`carousel-${carousel.id}`} data-carousel-card={carousel.id} className="scroll-mt-24 rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink-900">{carousel.topic}</p>
          {carousel.plan?.concept && <p className="truncate text-xs text-gray-400">{carousel.plan.concept}</p>}
          {carousel.plan?.quality && (
            <p className="truncate text-xs text-gray-400">
              {carousel.plan.quality.content && `Copy ${carousel.plan.quality.content.overall}/10 (${carousel.plan.quality.content.verdict})`}
              {carousel.plan.quality.content && carousel.plan.quality.visual ? ' · ' : ''}
              {carousel.plan.quality.visual && `Design ${carousel.plan.quality.visual.overall}/10 (${carousel.plan.quality.visual.verdict})`}
            </p>
          )}
          {carousel.plan?.quality?.content?.generic?.generic && (
            <p className="truncate text-xs text-amber-600" title={(carousel.plan.quality.content.generic.findings || []).map((f) => f.phrase).join(' | ')}>
              {carousel.plan.quality.content.generic.message}
            </p>
          )}
          {carousel.plan?.archetype && (
            <p className="truncate text-xs text-gray-400">
              {ARCHETYPE_LABELS[carousel.plan.archetype] || carousel.plan.archetype}
              {carousel.plan.continuity?.mode === 'master' ? ' · continuous background' : ''}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => deleteCarousel({ organizationId, carouselId: carousel.id })}
          disabled={deleting}
          className="shrink-0 text-xs text-gray-400 hover:text-danger-500"
        >
          Delete
        </button>
      </div>

      {carousel.status === 'pending' && (
        <div className="flex h-64 items-center justify-center rounded-lg bg-gray-50">
          <Spinner />
        </div>
      )}
      {carousel.status === 'failed' && (
        <div className="rounded-lg bg-danger-50 p-3">
          <p className="text-xs font-medium text-danger-600">Generation failed</p>
          <p className="mt-1 text-xs text-danger-500">{carousel.errorMessage}</p>
        </div>
      )}
      {carousel.status === 'completed' && <CarouselAttention problems={problems} onSelect={setSlideIndex} />}
      {carousel.status === 'completed' && <AssetReview organizationId={organizationId} sourceType="carousel" sourceId={carousel.id} />}
      {carousel.status === 'completed' && current && (
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="relative">
            <img src={current.imageUrl} alt={current.heading} className="w-full rounded-lg object-cover" />
            <SlideFlag problems={problems} index={slideIndex} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
              disabled={slideIndex === 0}
              className="rounded-full px-2 py-1 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-30"
            >
              ‹
            </button>
            <span className="text-xs text-gray-400">
              {slideIndex + 1} / {allSlides.length}
              {current.isCover && ' (cover)'}
              {current.isCta && ' (CTA)'}
              {current.role && ` · ${current.role}`}
            </span>
            <button
              type="button"
              onClick={() => setSlideIndex((i) => Math.min(allSlides.length - 1, i + 1))}
              disabled={slideIndex === allSlides.length - 1}
              className="rounded-full px-2 py-1 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-30"
            >
              ›
            </button>
          </div>
          {carousel.plan?.storyboard?.[slideIndex]?.sceneUrl && (
            <p className="mt-1 flex flex-wrap gap-3 text-xs" aria-label="Files behind this slide">
              {[['Original product', carousel.plan.productPhotoUrl], ['Generated background', carousel.plan.storyboard[slideIndex].sceneUrl], ['Final slide', slideIndex === 0 ? carousel.coverImageUrl : carousel.slides[slideIndex - 1]?.imageUrl]]
                .map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer" className="text-primary-600 underline">{name}</a>)}
            </p>
          )}
          <RegenerateSlide key={slideIndex} carousel={carousel} organizationId={organizationId} index={slideIndex} />
          {posting ? (
            <>
              <PublishCarousel carousel={carousel} organizationId={organizationId} idPrefix={`carousel-${carousel.id}`} />
              <button type="button" onClick={() => setPosting(false)} className="mt-2 text-xs text-gray-400 hover:text-gray-600">Close</button>
            </>
          ) : (
            <button type="button" data-post-carousel onClick={() => setPosting(true)} className="mt-3 w-full rounded-lg bg-primary-500 px-3 py-2 text-sm font-medium text-white hover:bg-primary-600">Post this carousel</button>
          )}
          {carousel.plan?.warnings?.length > 0 && (
            <p className="mt-2 text-xs text-gray-400">{carousel.plan.warnings[carousel.plan.warnings.length - 1]}</p>
          )}
        </div>
      )}
    </div>
  );
}

const ARCHETYPE_LABELS = {
  editorial: 'Editorial', educational: 'Educational', product_led: 'Product-led', comparison: 'Comparison', storytelling: 'Storytelling',
  data: 'Data', contrarian: 'Contrarian', before_after: 'Before / After', list: 'List', founder_pov: 'Founder POV',
};

export default function CarouselsPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  // a carousel still being made is asked about again every few seconds, so it appears when it is done without reloading the page
  const [pollMs, setPollMs] = useState(0);
  const { data, isLoading: carouselsLoading } = useGetCarouselsQuery(activeOrganizationId, { skip: !activeOrganizationId, pollingInterval: pollMs });
  const carousels = data?.carousels || [];
  useEffect(() => { setPollMs(hasPendingWithin(data?.carousels) ? PENDING_POLL_MS : 0); }, [data]);

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">One story told across several frames: a planned hook-to-call-to-action arc, one shared design system in your brand colors, and your product photo carried through the slides.</p>
      <JumpToList href="#your-carousels" label="Your carousels" count={carousels.length} />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <CreateFlow type="carousel" />
      </div>

      <div className="mt-8">
        <h2 id="your-carousels" className="mb-3 scroll-mt-20 font-display text-lg font-semibold text-ink-900">Your carousels</h2>
        {carouselsLoading ? <div className="flex justify-center py-8"><Spinner /></div> : carousels.length === 0 ? (
          <p className="text-sm text-gray-400">No carousels generated yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {carousels.map((carousel) => (
              <CarouselCard key={carousel.id} carousel={carousel} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
