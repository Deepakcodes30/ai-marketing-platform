import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useGetCreativesQuery, useGenerateCreativeMutation, useDeleteCreativeMutation } from '../../store/api/creativeApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const CREATIVE_TYPES = [
  { value: 'image', label: 'Image' },
  { value: 'product_creative', label: 'Product creative' },
  { value: 'social_post', label: 'Social post' },
  { value: 'carousel', label: 'Carousel cover' },
  { value: 'ad_creative', label: 'Ad creative' },
  { value: 'thumbnail', label: 'Thumbnail' },
  { value: 'banner', label: 'Banner' },
];
const TYPE_LABELS = Object.fromEntries(CREATIVE_TYPES.map((t) => [t.value, t.label]));
const ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];

function CreativeCard({ creative, organizationId }) {
  const [deleteCreative, { isLoading: deleting }] = useDeleteCreativeMutation();

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
          {TYPE_LABELS[creative.creativeType]}
        </span>
        <button
          type="button"
          onClick={() => deleteCreative({ organizationId, creativeId: creative.id })}
          disabled={deleting}
          className="text-xs text-gray-400 hover:text-danger-500"
        >
          Delete
        </button>
      </div>

      {creative.status === 'completed' && creative.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={creative.imageUrl} alt={creative.prompt} className="w-full rounded-lg object-cover" />
      )}
      {creative.status === 'pending' && (
        <div className="flex h-40 items-center justify-center rounded-lg bg-gray-50">
          <Spinner />
        </div>
      )}
      {creative.status === 'failed' && (
        <div className="rounded-lg bg-danger-50 p-3">
          <p className="text-xs font-medium text-danger-600">Generation failed</p>
          <p className="mt-1 text-xs text-danger-500">{creative.errorMessage}</p>
        </div>
      )}

      <p className="mt-2 text-xs text-gray-400">{creative.prompt}</p>
      {creative.referenceImageUrls?.length > 0 && (
        <div className="mt-2 flex gap-1.5">
          {creative.referenceImageUrls.map((url, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={url} alt="Reference used" className="h-10 w-10 rounded object-cover ring-1 ring-gray-200" />
          ))}
        </div>
      )}
    </div>
  );
}

export default function CreativesPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [creativeType, setCreativeType] = useState('image');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('');
  const [productName, setProductName] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [includeLogo, setIncludeLogo] = useState(true);
  const [uploadedFiles, setUploadedFiles] = useState([]);

  const { data, isLoading: creativesLoading } = useGetCreativesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: productsData } = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: pillarsData } = useGetContentPillarsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCreativeMutation();

  if (authLoading || workspaceLoading || creativesLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const creatives = data?.creatives || [];
  const products = productsData?.products || [];
  const pillars = pillarsData?.pillars || [];
  const selectedProduct = products.find((p) => p.name === productName);

  // Generation requires a real reference image, from one of two sources -
  // selecting a product that already has photos, or uploading one directly.
  // Without either, the button stays disabled rather than letting a
  // request go out that the backend will just refuse anyway.
  const hasProductPhotos = selectedProduct?.images?.length > 0;
  const canGenerate = prompt.trim().length >= 5 && (hasProductPhotos || uploadedFiles.length > 0);

  const handleFileChange = (e) => {
    setUploadedFiles(Array.from(e.target.files || []).slice(0, 3));
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('creativeType', creativeType);
    formData.append('prompt', prompt);
    if (aspectRatio) formData.append('aspectRatio', aspectRatio);
    if (pillarName) formData.append('pillarName', pillarName);
    formData.append('includeLogo', String(includeLogo));

    // If files were uploaded ad-hoc, they take precedence (matching the
    // backend's own resolution order) - product photos are the fallback
    // reference source, not layered on top of an upload.
    if (uploadedFiles.length > 0) {
      uploadedFiles.forEach((file) => formData.append('referenceImages', file));
    } else if (productName) {
      formData.append('productName', productName);
    }

    await generate({ organizationId: activeOrganizationId, formData });
    setPrompt('');
    setUploadedFiles([]);
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Creative studio</h1>
      <p className="mt-1 text-base text-gray-500">
        Generates around a real photo of your actual product — never a blind guess at what it looks like.
      </p>
      <Notice message="This is a newly wired image generation provider. A failed generation shows the exact error below — that's what to share if something needs fixing on the account/billing side." />

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-4">
            <div className="w-56">
              <SelectField
                id="creativeType"
                label="Creative type"
                options={CREATIVE_TYPES.map((t) => t.label)}
                value={TYPE_LABELS[creativeType]}
                onChange={(e) => {
                  const match = CREATIVE_TYPES.find((t) => t.label === e.target.value);
                  setCreativeType(match?.value || 'image');
                }}
              />
            </div>
            <div className="w-40">
              <SelectField
                id="aspectRatio"
                label="Aspect ratio (default by type)"
                options={['Default', ...ASPECT_RATIOS]}
                value={aspectRatio || 'Default'}
                onChange={(e) => setAspectRatio(e.target.value === 'Default' ? '' : e.target.value)}
              />
            </div>
          </div>

          <TextArea
            id="prompt"
            label="What should change around the product?"
            rows={2}
            placeholder="e.g. Place it on a mountain trail at sunrise"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            required
          />

          <div className="rounded-xl bg-gray-50 p-4">
            <p className="mb-2 text-sm font-medium text-ink-900">Reference photo — required</p>
            <p className="mb-3 text-xs text-gray-500">
              A real photo of the actual product, so the AI edits around it rather than inventing a
              generic one that isn&apos;t really yours.
            </p>

            {products.length > 0 && (
              <div className="mb-3 w-64">
                <SelectField
                  id="productName"
                  label="Use a product's existing photos"
                  options={['None', ...products.map((p) => p.name)]}
                  value={productName || 'None'}
                  onChange={(e) => {
                    setProductName(e.target.value === 'None' ? '' : e.target.value);
                    setUploadedFiles([]);
                  }}
                  disabled={uploadedFiles.length > 0}
                />
                {productName && !hasProductPhotos && (
                  <p className="mt-1 text-xs text-danger-500">
                    &quot;{productName}&quot; has no photos yet — add some on the Products page, or upload one below instead.
                  </p>
                )}
                {hasProductPhotos && (
                  <div className="mt-2 flex gap-1.5">
                    {selectedProduct.images.slice(0, 3).map((url, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i} src={url} alt="" className="h-12 w-12 rounded object-cover ring-1 ring-gray-200" />
                    ))}
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Or upload a reference photo directly (up to 3)
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleFileChange}
                disabled={!!productName}
                className="text-sm text-gray-500"
              />
              {uploadedFiles.length > 0 && (
                <p className="mt-1 text-xs text-gray-500">{uploadedFiles.length} file(s) selected</p>
              )}
            </div>
          </div>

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
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm text-gray-600">
              <input type="checkbox" checked={includeLogo} onChange={(e) => setIncludeLogo(e.target.checked)} />
              Include our logo
            </label>
          </div>

          <FormError message={generateError?.data?.message} />
          <Button type="submit" isLoading={generating} disabled={!canGenerate} className="w-fit">
            Generate creative
          </Button>
        </form>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your creatives</h2>
        {creatives.length === 0 ? (
          <p className="text-sm text-gray-400">No creatives generated yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {creatives.map((creative) => (
              <CreativeCard key={creative.id} creative={creative} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
