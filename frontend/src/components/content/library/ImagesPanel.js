// Moved here from its own page (/creatives): the images panel of Content > Library. The page body is unchanged apart from the page frame, so nothing it did is lost.
import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCreativesQuery,
  useGenerateCreativeMutation,
  useRegenerateCreativeMutation,
  useReviseCreativeMutation,
  useMarkCreativeReviewedMutation,
  useDeleteCreativeMutation,
} from '../../../store/api/creativeApi';
import { useGetProductsQuery } from '../../../store/api/productApi';
import { useGetContentPillarsQuery } from '../../../store/api/contentPillarApi';
import TextArea from '../../common/TextArea';
import SelectField from '../../common/SelectField';
import TextField from '../../common/TextField';
import Button from '../../common/Button';
import FormError from '../../common/FormError';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import CreditCost from '../../common/CreditCost';
import AssetReview from '../../common/AssetReview';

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
const PLACEMENT_LABELS = {
  auto: 'AI decides', hero: 'Hero product', natural_scene: 'Natural scene', human_interaction: 'Held or used by a person', close_up: 'Close-up', supporting: 'Supporting element', contextual: 'In the moment',
};
const ROLE_LABELS = { product_identity: 'Product photo', brand_style: 'Style reference', model_identity: 'Model (person)', scene: 'Scene', layout: 'Layout' };
const ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9'];
const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5050/api/v1';

// Downloads need the Authorization header, so a plain <a href> won't work -
// fetch as a blob and trigger the save via a temporary object URL instead.
async function downloadCreative(organizationId, creativeId, format, accessToken) {
  const response = await fetch(
    `${API_BASE}/organizations/${organizationId}/creatives/${creativeId}/download?format=${format}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) return;
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `creative-${creativeId}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// What was chosen, and any reference picture that was left out and why.
function ReferenceNotes({ manifest }) {
  if (!manifest) return null;
  const left = (manifest.lastRevision || manifest).references?.filter((r) => !r.included) || [];
  const chosen = manifest.placement?.chosen;
  return (
    <div className="mt-2 text-xs text-gray-500">
      {chosen && <p>Placement: {PLACEMENT_LABELS[chosen]}{manifest.placement.requested === 'auto' && ` (chosen for you: ${manifest.placement.reasons.join(', ')})`}</p>}
      {left.map((r) => <p key={r.referenceId} className="text-amber-700">{ROLE_LABELS[r.role]} not used. {r.excludedReason}</p>)}
    </div>
  );
}

function ReviewCard({ creative, organizationId }) {
  const [revising, setRevising] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [regenerate, { isLoading: regenerating }] = useRegenerateCreativeMutation();
  const [revise, { isLoading: revisingLoading, error: reviseError }] = useReviseCreativeMutation();
  const [markReviewed, { isLoading: keeping }] = useMarkCreativeReviewedMutation();
  const [deleteCreative, { isLoading: discarding }] = useDeleteCreativeMutation();

  const handleRevise = async (e) => {
    e.preventDefault();
    await revise({ organizationId, creativeId: creative.id, instruction });
    setInstruction('');
    setRevising(false);
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
          {TYPE_LABELS[creative.creativeType]}
        </span>
        {creative.revisionInstruction && (
          <span className="text-xs italic text-gray-400">revised</span>
        )}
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

      {creative.status === 'completed' && <AssetReview organizationId={organizationId} sourceType="creative" sourceId={creative.id} />}
      <ReferenceNotes manifest={creative.referenceManifest} />
      {creative.status === 'completed' && creative.quality?.judge && <QualityBadge judge={creative.quality.judge} />}
      {creative.status === 'completed' && creative.quality?.passed === false && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
          Quality check: {(creative.quality.issues || []).map((i) => i.replace(/^(review|judge)_/, '').replace(/_/g, ' ')).join(', ') || 'needs a look'}. You may want to regenerate this one.
        </p>
      )}


      <p className="mt-2 text-xs text-gray-400">{creative.prompt}</p>

      {revising ? (
        <form onSubmit={handleRevise} className="mt-3 flex flex-col gap-2">
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="e.g. Move the logo to the top-left corner"
            rows={2}
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <FormError message={reviseError?.data?.message} />
          <div className="flex gap-2">
            <Button type="submit" isLoading={revisingLoading} className="text-xs">
              Apply change
            </Button>
            <CreditCost action="creative_revise" />
            <button type="button" onClick={() => setRevising(false)} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            type="button"
            onClick={() => markReviewed({ organizationId, creativeId: creative.id })}
            isLoading={keeping}
            className="text-xs"
          >
            Keep
          </Button>
          <button
            type="button"
            onClick={() => deleteCreative({ organizationId, creativeId: creative.id })}
            disabled={discarding}
            className="rounded-lg border border-danger-500 px-4 py-2.5 text-xs font-medium text-danger-500 transition hover:bg-danger-50 disabled:opacity-50"
          >
            Discard
          </button>
          <Button
            type="button"
            onClick={() => regenerate({ organizationId, creativeId: creative.id })}
            isLoading={regenerating}
            className="bg-gray-500 text-xs hover:bg-gray-600"
          >
            Regenerate
          </Button>
          <CreditCost action="creative_regenerate" />
          <button
            type="button"
            onClick={() => setRevising(true)}
            className="rounded-lg bg-gray-100 px-4 py-2.5 text-xs font-medium text-gray-700 transition hover:bg-gray-200"
          >
            Revise with a prompt
          </button>
        </div>
      )}
    </div>
  );
}

function LibraryCard({ creative, organizationId, accessToken }) {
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
      {creative.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={creative.imageUrl} alt={creative.prompt} className="w-full rounded-lg object-cover" />
      )}
      <AssetReview organizationId={organizationId} sourceType="creative" sourceId={creative.id} />
      <ReferenceNotes manifest={creative.referenceManifest} />
      <p className="mt-2 text-xs text-gray-400">{creative.prompt}</p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={() => downloadCreative(organizationId, creative.id, 'png', accessToken)}
          className="text-xs font-medium text-primary-600 hover:underline"
        >
          Download PNG
        </button>
        <button
          type="button"
          onClick={() => downloadCreative(organizationId, creative.id, 'jpg', accessToken)}
          className="text-xs font-medium text-primary-600 hover:underline"
        >
          Download JPG
        </button>
      </div>
    </div>
  );
}

const VERDICT_STYLES = {
  strong: 'bg-green-50 text-green-700',
  acceptable: 'bg-blue-50 text-blue-700',
  improve: 'bg-amber-50 text-amber-700',
  reject: 'bg-red-50 text-red-700',
};

// Shows the Quality Judge's overall score and verdict, and the weakest metrics when it did not pass.
function QualityBadge({ judge }) {
  const weakest = (judge.weakest || []).slice(0, 2).map((k) => judge.metrics?.[k]).filter((m) => m && m.score < 8);
  return (
    <div className="mt-2">
      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${VERDICT_STYLES[judge.verdict] || 'bg-gray-100 text-gray-600'}`}>
        Quality {judge.overall}/10 · {judge.verdict}
        {judge.rounds > 0 ? ` · improved ${judge.rounds}×` : ''}
      </span>
      {!judge.passed && weakest.length > 0 && (
        <p className="mt-1 text-xs text-gray-500">Weakest: {weakest.map((m) => `${m.label} ${m.score}`).join(', ')}</p>
      )}
    </div>
  );
}

export default function ImagesPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const accessToken = useSelector((state) => state.auth.accessToken);

  const [creativeType, setCreativeType] = useState('image');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('');
  const [productName, setProductName] = useState('');
  const [pillarName, setPillarName] = useState('');
  const [includeLogo, setIncludeLogo] = useState(true);
  const [useBriefPipeline, setUseBriefPipeline] = useState(false);
  const [headline, setHeadline] = useState('');
  const [subline, setSubline] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [roles, setRoles] = useState([]);
  const [placement, setPlacement] = useState('auto');

  const { data, isLoading: creativesLoading } = useGetCreativesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: productsData } = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: pillarsData } = useGetContentPillarsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCreativeMutation();

  if (creativesLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const creatives = data?.creatives || [];
  const pendingReview = creatives.filter((c) => !c.reviewed);
  const library = creatives.filter((c) => c.reviewed);
  const products = productsData?.products || [];
  const pillars = pillarsData?.pillars || [];
  const selectedProduct = products.find((p) => p.name === productName);

  const hasProductPhotos = selectedProduct?.images?.length > 0;
  const canGenerate = prompt.trim().length >= 5 && (hasProductPhotos || uploadedFiles.some((_, i) => (roles[i] || 'product_identity') === 'product_identity'));

  const handleFileChange = (e) => {
    setUploadedFiles(Array.from(e.target.files || []).slice(0, 3));
    setRoles([]);
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    const formData = new FormData();
    formData.append('creativeType', creativeType);
    formData.append('prompt', prompt);
    if (aspectRatio) formData.append('aspectRatio', aspectRatio);
    if (pillarName) formData.append('pillarName', pillarName);
    formData.append('includeLogo', String(includeLogo));
    if (useBriefPipeline) {
      formData.append('useBriefPipeline', 'true');
      if (headline) formData.append('headline', headline);
      if (subline) formData.append('subline', subline);
    }

    formData.append('placement', placement);
    if (productName) formData.append('productName', productName);
    if (uploadedFiles.length > 0) {
      uploadedFiles.forEach((file) => formData.append('referenceImages', file));
      formData.append('referenceRoles', uploadedFiles.map((_, i) => roles[i] || 'product_identity').join(','));
    }

    await generate({ organizationId: activeOrganizationId, formData });
    setPrompt('');
    setUploadedFiles([]);
  };

  return (
    <>
      <p data-panel-intro className="text-sm text-gray-500">Generates 3 options around a real photo of your actual product — pick, revise, or regenerate any of them.</p>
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
                  }}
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
                Upload reference pictures (up to 3), and say what each one is
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleFileChange}
                className="text-sm text-gray-500"
              />
              {uploadedFiles.map((file, i) => (
                <label key={`${file.name}-${i}`} className="mt-1.5 flex items-center gap-2 text-xs text-gray-600">
                  <span className="max-w-[12rem] truncate">{file.name}</span>
                  <select className="rounded border border-gray-300 px-1.5 py-1" value={roles[i] || 'product_identity'} onChange={(e) => setRoles(uploadedFiles.map((_, k) => (k === i ? e.target.value : roles[k])))}>
                    {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              ))}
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
            <label className="flex flex-col gap-1 text-sm text-gray-600">
              Product placement
              <select className="rounded-lg border border-gray-300 px-3 py-2" value={placement} onChange={(e) => setPlacement(e.target.value)}>
                {Object.entries(PLACEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>

          <div className="rounded-lg bg-gray-50 p-3">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={useBriefPipeline} onChange={(e) => setUseBriefPipeline(e.target.checked)} />
              Plan the picture first and print real text on it
            </label>
            <p className="mt-1 text-xs text-gray-400">
              Writes a creative brief (scene, composition, calm space for text), checks each picture against it and your product photo, and draws your headline in clean type.
            </p>
            {useBriefPipeline && (
              <div className="mt-3 flex flex-col gap-3">
                <TextField id="headline" label="Headline to print (optional)" placeholder="e.g. Built for the 6am flight" value={headline} onChange={(e) => setHeadline(e.target.value)} />
                <TextField id="subline" label="Supporting line (optional, otherwise suggested from your business facts)" value={subline} onChange={(e) => setSubline(e.target.value)} />
              </div>
            )}
          </div>

          <FormError message={generateError?.data?.message} />
          <p className="text-xs text-gray-400">Generates 3 independent attempts — uses 3x the quota of a single image.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" isLoading={generating} disabled={!canGenerate} className="w-fit">
              Generate 3 options
            </Button>
            <CreditCost action="creative_generate" />
          </div>
        </form>
      </div>

      {pendingReview.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Review your options</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pendingReview.map((creative) => (
              <ReviewCard key={creative.id} creative={creative} organizationId={activeOrganizationId} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your creative library</h2>
        {library.length === 0 ? (
          <p className="text-sm text-gray-400">Nothing kept yet — generate some options above and keep your favorites.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {library.map((creative) => (
              <LibraryCard key={creative.id} creative={creative} organizationId={activeOrganizationId} accessToken={accessToken} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
