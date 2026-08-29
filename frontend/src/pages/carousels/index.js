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
    ? [{ heading: carousel.coverHeadline, imageUrl: carousel.coverImageUrl, isCover: true }, ...(carousel.slides || [])]
    : carousel.slides || [];
  const current = allSlides[slideIndex];

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="truncate text-sm font-medium text-ink-900">{carousel.topic}</p>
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
        </div>
      )}
    </div>
  );
}

export default function CarouselsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [topic, setTopic] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [productName, setProductName] = useState('');
  const [useProductPhotoForCover, setUseProductPhotoForCover] = useState(false);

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
      useProductPhotoForCover,
    });
    setTopic('');
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Carousel generator</h1>
      <p className="mt-1 text-base text-gray-500">
        Bold typography on brand-colored slides — real Instagram carousel design, not an AI photo guess.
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
                  label="Feature a product's photo on the cover (optional)"
                  options={['None', ...products.map((p) => p.name)]}
                  value={productName || 'None'}
                  onChange={(e) => {
                    setProductName(e.target.value === 'None' ? '' : e.target.value);
                    setUseProductPhotoForCover(e.target.value !== 'None');
                  }}
                />
                {productName && !selectedProduct?.images?.length && (
                  <p className="mt-1 text-xs text-gray-400">
                    No photos on this product yet — the cover will use a plain brand-colored background instead.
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
