import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useGetCarouselsQuery, useGenerateCarouselMutation, useDeleteCarouselMutation } from '../../store/api/carouselApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import TextField from '../../components/common/TextField';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function CarouselCard({ carousel, organizationId }) {
  const [slideIndex, setSlideIndex] = useState(0);
  const [deleteCarousel, { isLoading: deleting }] = useDeleteCarouselMutation();

  const allSlides = carousel.coverImageUrl
    ? [{ heading: carousel.coverHeadline, imageUrl: carousel.coverImageUrl, isCover: true, role: carousel.plan?.slides?.[0]?.role }, ...(carousel.slides || [])]
    : carousel.slides || [];
  const current = allSlides[slideIndex];

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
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
      {carousel.status === 'completed' && current && (
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current.imageUrl} alt={current.heading} className="w-full rounded-lg object-cover" />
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
const AUTO = 'Auto (best fit)';
const BACKDROP_OPTIONS = ['Auto', 'Always', 'Never'];

export default function CarouselsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [topic, setTopic] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [productName, setProductName] = useState('');
  const [useProductPhoto, setUseProductPhoto] = useState(true);
  const [archetype, setArchetype] = useState('');
  const [backdrop, setBackdrop] = useState('Auto');

  const { data, isLoading: carouselsLoading } = useGetCarouselsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: productsData } = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: pillarsData } = useGetContentPillarsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCarouselMutation();

  if (authLoading || workspaceLoading || carouselsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const carousels = data?.carousels || [];
  const products = productsData?.products || [];
  const pillars = pillarsData?.pillars || [];
  const selectedProduct = products.find((p) => p.name === productName);

  const handleGenerate = async (e) => {
    e.preventDefault();
    await generate({
      organizationId: activeOrganizationId,
      topic,
      pillarName: pillarName || undefined,
      productName: productName || undefined,
      useProductPhoto,
      archetype: archetype || undefined,
      useGeneratedBackdrop: backdrop === 'Auto' ? undefined : backdrop === 'Always',
    });
    setTopic('');
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Carousel generator</h1>
      <p className="mt-1 text-base text-gray-500">
        One story told across several frames: a planned hook-to-call-to-action arc, one shared design system in your brand colors, and your product photo carried through the slides.
      </p>

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <TextField
            id="topic"
            label="What's the carousel about?"
            placeholder="e.g. Why premium backpacks are worth the money"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            required
          />

          <div className="flex flex-wrap gap-4">
            <div className="w-56">
              <SelectField
                id="archetype"
                label="Style of carousel"
                options={[AUTO, ...Object.values(ARCHETYPE_LABELS)]}
                value={archetype ? ARCHETYPE_LABELS[archetype] : AUTO}
                onChange={(e) => setArchetype(Object.keys(ARCHETYPE_LABELS).find((k) => ARCHETYPE_LABELS[k] === e.target.value) || '')}
              />
            </div>
            <div className="w-56">
              <SelectField
                id="backdrop"
                label="Continuous AI background"
                options={BACKDROP_OPTIONS}
                value={backdrop}
                onChange={(e) => setBackdrop(e.target.value)}
              />
            </div>
            {pillars.length > 0 && (
              <div className="w-56">
                <SelectField
                  id="pillarName"
                  label="Pillar (optional)"
                  options={['None', ...pillars.map((p) => p.name)]}
                  value={pillarName || 'None'}
                  onChange={(e) => setPillarName(e.target.value === 'None' ? '' : e.target.value)}
                />
              </div>
            )}
            {products.length > 0 && (
              <div className="w-56">
                <SelectField
                  id="productName"
                  label="Use a product's photo through the carousel (optional)"
                  options={['None', ...products.map((p) => p.name)]}
                  value={productName || 'None'}
                  onChange={(e) => {
                    setProductName(e.target.value === 'None' ? '' : e.target.value);
                    setUseProductPhoto(e.target.value !== 'None');
                  }}
                />
                {productName && !selectedProduct?.images?.length && (
                  <p className="mt-1 text-xs text-gray-400">
                    No photos on this product yet — the carousel will use text layouts on your brand colors instead.
                  </p>
                )}
              </div>
            )}
          </div>

          <FormError message={generateError?.data?.message} />
          <Button type="submit" isLoading={generating} disabled={topic.trim().length < 5} className="w-fit">
            Generate carousel
          </Button>
        </form>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your carousels</h2>
        {carousels.length === 0 ? (
          <p className="text-sm text-gray-400">No carousels generated yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {carousels.map((carousel) => (
              <CarouselCard key={carousel.id} carousel={carousel} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
