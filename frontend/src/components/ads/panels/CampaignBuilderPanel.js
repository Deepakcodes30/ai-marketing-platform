// Moved here from its own page (/campaign-builder): the Drafts panel of Ads > Campaigns. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import { useState, useEffect, useRef } from 'react';
import ProvenanceNotice from '../../learning/ProvenanceNotice';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetCampaignDraftsQuery,
  useGenerateCampaignDraftMutation,
  useUpdateDraftAdSetMutation,
  useUpdateDraftBudgetMutation,
  useRejectCampaignDraftMutation,
  useApproveCampaignDraftMutation,
  useGetAvailableCreativesQuery,
  useRegenerateDraftAdCreativeMutation,
  useGetExistingPostsQuery,
  useSetDraftAdExistingPostMutation,
  useUpdateDraftAdCreativeMutation,
  useUpdateDraftAdDestinationMutation,
  useGetEligiblePagesQuery,
} from '../../../store/api/campaignBuilderApi';
import { prefillFromQuery, accountPicker } from '../../../utils/ads';
import { useGetProductsQuery } from '../../../store/api/productApi';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import { useGetBrandProfileQuery } from '../../../store/api/brandProfileApi';
import { DestinationLinkField, AdLinkEditor } from '../DestinationLink';
import SitelinksPanel from '../Sitelinks';
import { MetaBiddingPanel, CardLinks } from '../MetaBidding';
import { CatalogPanel, RetailPanel } from '../CatalogSales';
import { checkLink } from '../../../utils/destinationLink';
import { useGetMetaAdAccountsQuery } from '../../../store/api/metaAdsApi';
import { useGetCampaignPlansQuery } from '../../../store/api/campaignPlannerApi';
import { useGenerateTestMatrixMutation, useAddSelectedTestVariationsMutation } from '../../../store/api/creativeTestingApi';
import { useGetCreativesQuery, useGenerateCreativeMutation, useRegenerateCreativeMutation } from '../../../store/api/creativeApi';
import { useGetCarouselsQuery } from '../../../store/api/carouselApi';
import { useGetVideosQuery } from '../../../store/api/videoApi';
import { useGetCreativeDnaReportsQuery } from '../../../store/api/creativeDnaApi';
import { useGetGoogleAdAccountsQuery } from '../../../store/api/googleAdsApi';
import { useGetGoogleCampaignPlansQuery } from '../../../store/api/googleCampaignPlannerApi';
import { useGetGoogleAdDnaReportsQuery } from '../../../store/api/googleCreativeIntelligenceApi';
import {
  useGetGoogleCampaignDraftsQuery,
  useGenerateGoogleCampaignDraftMutation,
  useUpdateGoogleAdFinalUrlMutation,
  useRejectGoogleCampaignDraftMutation,
  useApproveGoogleCampaignDraftMutation,
  useRebuildRemovedGoogleCampaignPartsMutation,
  useGetEligibleGoogleCreativesQuery,
  useUpdateGoogleAssetGroupMutation,
  useLazyGetGoogleLocationSearchQuery,
  useUpdateGoogleNegativeKeywordsMutation,
  useUpdateGoogleDraftKeywordsMutation,
  useRetryGoogleAiMaxMutation,
  useGetGoogleAudiencesQuery,
  useCheckGoogleYoutubeVideosMutation,
  useRetryGoogleAssetAutomationMutation,
  useGetGoogleConversionSetupQuery,
  useCreateGoogleConversionActionMutation,
  useLazyGetGoogleConversionActionTagQuery,
  useRetryGoogleConversionGoalMutation,
} from '../../../store/api/googleCampaignBuilderApi';
import PanelHeader from '../../common/PanelHeader';
import PlatformTabs from '../../common/PlatformTabs';
import TextField from '../../common/TextField';
import BudgetFields, { describeBudget, budgetAmountHint } from '../../common/BudgetFields';
import TextArea from '../../common/TextArea';
import SelectField from '../../common/SelectField';
import Button from '../../common/Button';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import { selectionNote } from '../../../utils/adAssets';
import DecisionRecordPanel, { VersionChips } from '../../common/DecisionRecordPanel';
import CreditCost from '../../common/CreditCost';
import CampaignReviewPanel, { PlanOutOfDate, PlanUse, BlockedNote, useCampaignReview } from '../../common/CampaignReviewPanel';
import { outOfDate, withReuse } from '../../../utils/campaignReview';
import AssetReview from '../../common/AssetReview';

const STATUS_STYLES = {
  draft: 'bg-gray-100 text-gray-600',
  approved: 'bg-amber-50 text-amber-700',
  created: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-gray-100 text-gray-400',
  failed: 'bg-danger-50 text-danger-600',
};
const STATUS_LABELS = {
  draft: 'Draft — awaiting review',
  approved: 'Approved',
  created: 'Created on Meta (paused)',
  rejected: 'Rejected',
  failed: 'Creation failed',
};

// Google drafts say the same things as Meta drafts, in the same words and colours.
const GOOGLE_STATUS_STYLES = { ...STATUS_STYLES, approved: STATUS_STYLES.created, approved_needs_attention: 'bg-amber-50 text-amber-700' };
const GOOGLE_STATUS_LABELS = { ...STATUS_LABELS, approved: 'Created on Google (paused)', approved_needs_attention: 'Created on Google - needs attention' };

const HOOK_TYPE_OPTIONS = ['curiosity', 'pain', 'desire', 'contrarian', 'story', 'problem', 'benefit', 'social_proof', 'fear', 'education'];
const CTA_TYPE_OPTIONS = ['SHOP_NOW', 'LEARN_MORE', 'SIGN_UP', 'DOWNLOAD', 'BOOK_NOW', 'CONTACT_US', 'SUBSCRIBE', 'GET_OFFER'];

// Generates a full hooks x creatives x CTAs test matrix as a preview, then
// lets the person pick which combinations are actually worth adding as
// real ads to this ad set - nothing is persisted until they select.
function TestMatrixPanel({ adSetId, organizationId, onClose }) {
  const [topic, setTopic] = useState('');
  const [selectedHookTypes, setSelectedHookTypes] = useState([]);
  const [selectedCreatives, setSelectedCreatives] = useState([]);
  const [selectedCtas, setSelectedCtas] = useState([]);
  const [matrix, setMatrix] = useState(null);
  const [checkedIndexes, setCheckedIndexes] = useState([]);

  const { data: creativesData } = useGetCreativesQuery(organizationId);
  const { data: carouselsData } = useGetCarouselsQuery(organizationId);
  const { data: videosData } = useGetVideosQuery(organizationId);
  const [generateMatrix, { isLoading: generating, error: generateError }] = useGenerateTestMatrixMutation();
  const [addSelected, { isLoading: adding, error: addError }] = useAddSelectedTestVariationsMutation();

  const availableAssets = [
    ...(creativesData?.creatives || []).filter((c) => c.status === 'completed').map((c) => ({ sourceType: 'creative', sourceId: c.id, label: c.prompt?.slice(0, 30) || `Creative #${c.id}` })),
    ...(carouselsData?.carousels || []).filter((c) => c.status === 'completed').map((c) => ({ sourceType: 'carousel', sourceId: c.id, label: c.topic?.slice(0, 30) || `Carousel #${c.id}` })),
    ...(videosData?.videos || []).filter((v) => v.status === 'completed').map((v) => ({ sourceType: 'video', sourceId: v.id, label: v.topic?.slice(0, 30) || `Video #${v.id}` })),
  ];

  const toggle = (list, setList, value) =>
    setList(list.some((v) => JSON.stringify(v) === JSON.stringify(value)) ? list.filter((v) => JSON.stringify(v) !== JSON.stringify(value)) : [...list, value]);

  const totalCombinations = selectedHookTypes.length * selectedCreatives.length * selectedCtas.length;

  const handleGenerate = async () => {
    const result = await generateMatrix({
      organizationId,
      adSetId,
      topic,
      hookTypes: selectedHookTypes,
      creativeSelections: selectedCreatives,
      ctaTypes: selectedCtas,
    });
    if (result.data) {
      setMatrix(result.data.variations);
      setCheckedIndexes(result.data.variations.map((_, i) => i));
    }
  };

  const handleAddSelected = async () => {
    const variations = checkedIndexes.map((i) => matrix[i]);
    const result = await addSelected({ organizationId, adSetId, variations });
    if (result.data) onClose();
  };

  return (
    <div className="mt-3 rounded-xl border-2 border-primary-200 bg-primary-50/30 p-4">
      <p className="mb-2 text-sm font-medium text-ink-900">Test creative combinations</p>

      {!matrix ? (
        <div className="flex flex-col gap-3">
          <TextField id="ctTopic" label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. backpack durability" />

          <div>
            <p className="mb-1 text-xs font-medium text-gray-500">Hook angles to test (up to 5)</p>
            <div className="flex flex-wrap gap-1">
              {HOOK_TYPE_OPTIONS.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => toggle(selectedHookTypes, setSelectedHookTypes, h)}
                  disabled={!selectedHookTypes.includes(h) && selectedHookTypes.length >= 5}
                  className={`rounded-full px-2 py-1 text-xs ${selectedHookTypes.includes(h) ? 'bg-primary-500 text-white' : 'bg-white text-gray-500'}`}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-medium text-gray-500">Creative assets to test (up to 5)</p>
            <div className="flex flex-wrap gap-1">
              {availableAssets.map((a) => (
                <button
                  key={`${a.sourceType}-${a.sourceId}`}
                  type="button"
                  onClick={() => toggle(selectedCreatives, setSelectedCreatives, { sourceType: a.sourceType, sourceId: a.sourceId })}
                  disabled={
                    !selectedCreatives.some((s) => s.sourceType === a.sourceType && s.sourceId === a.sourceId) && selectedCreatives.length >= 5
                  }
                  className={`rounded-full px-2 py-1 text-xs ${
                    selectedCreatives.some((s) => s.sourceType === a.sourceType && s.sourceId === a.sourceId) ? 'bg-primary-500 text-white' : 'bg-white text-gray-500'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-medium text-gray-500">CTAs to test (up to 3)</p>
            <div className="flex flex-wrap gap-1">
              {CTA_TYPE_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggle(selectedCtas, setSelectedCtas, c)}
                  disabled={!selectedCtas.includes(c) && selectedCtas.length >= 3}
                  className={`rounded-full px-2 py-1 text-xs ${selectedCtas.includes(c) ? 'bg-primary-500 text-white' : 'bg-white text-gray-500'}`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {totalCombinations > 0 && <p className="text-xs text-gray-500">Will generate {totalCombinations} combinations to review.</p>}
          <FormError message={generateError?.data?.message} />
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
            <Button type="button" onClick={handleGenerate} isLoading={generating} disabled={!topic || totalCombinations === 0} className="text-xs">
              Generate matrix
            </Button>
            <CreditCost action="creative_test_matrix" />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-gray-500">{matrix.length} combinations — uncheck any you don't want to add.</p>
          <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {matrix.map((v, i) => (
              <label key={i} className="flex items-start gap-2 rounded-lg bg-white p-2 text-xs">
                <input
                  type="checkbox"
                  checked={checkedIndexes.includes(i)}
                  onChange={() => setCheckedIndexes((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]))}
                  className="mt-0.5"
                />
                <div>
                  <p className="font-medium text-ink-900">{v.headline}</p>
                  <p className="text-gray-500">{v.primaryText}</p>
                  <p className="text-gray-400">
                    {v.hookType} · {v.creativeSourceType}#{v.creativeSourceId} · {v.ctaType}
                  </p>
                </div>
              </label>
            ))}
          </div>
          <FormError message={addError?.data?.message} />
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
            <Button type="button" onClick={handleAddSelected} isLoading={adding} disabled={checkedIndexes.length === 0} className="text-xs">
              Add {checkedIndexes.length} selected ad(s)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function AdSetEditor({ adSet, draft, organizationId, editable, canChangeLinks = true, website, products }) {
  const [updateAdSet, { isLoading, error }] = useUpdateDraftAdSetMutation();
  const [share, setShare] = useState(adSet.allocationPercent != null ? String(Number(adSet.allocationPercent)) : '');
  const [targetingText, setTargetingText] = useState(JSON.stringify(adSet.targeting, null, 2));
  const [targetingError, setTargetingError] = useState(null);
  const [showTestMatrix, setShowTestMatrix] = useState(false);

  const handleSave = async () => {
    let targeting;
    try {
      targeting = JSON.parse(targetingText);
      setTargetingError(null);
    } catch {
      setTargetingError('Targeting must be valid JSON.');
      return;
    }
    const changedShare = share !== '' && Number(share) !== Number(adSet.allocationPercent);
    await updateAdSet({ organizationId, adSetId: adSet.id, ...(changedShare ? { allocationPercent: Number(share) } : {}), targeting });
  };

  return (
    <div className="rounded-xl bg-gray-50 p-4">
      <p className="text-sm font-medium text-ink-900">{adSet.name}</p>
      <div className="mt-2 flex flex-wrap gap-4">
        <div className="w-44">
          <TextField
            id={`share-${adSet.id}`}
            label="Share of budget (%)"
            type="number"
            min="0.01"
            max="100"
            step="0.01"
            value={share}
            onChange={(e) => setShare(e.target.value)}
            disabled={!editable || adSet.allocationPercent == null}
          />
          <p className="mt-1 text-xs text-gray-500">
            = {describeBudget(adSet.budgetAmount, draft.budgetType, draft.currency)}
            {draft.budgetStrategy === 'CBO' && <span className="block text-gray-400">Under CBO this is a guide; Meta moves the pooled budget toward what works.</span>}
          </p>
        </div>
        <div className="flex-1 min-w-[240px]">
          <p className="mb-1 text-xs font-medium text-gray-500">Targeting (JSON)</p>
          <textarea
            value={targetingText}
            onChange={(e) => setTargetingText(e.target.value)}
            disabled={!editable}
            rows={4}
            className="w-full rounded-md border border-gray-300 p-2 font-mono text-xs outline-none focus:ring-2 focus:ring-primary-400 disabled:bg-gray-100"
          />
        </div>
      </div>
      {editable && (
        <>
          {targetingError && <p className="mt-1 text-xs text-danger-500">{targetingError}</p>}
          <FormError message={error?.data?.message} />
          <button
            type="button"
            onClick={handleSave}
            disabled={isLoading}
            className="mt-2 text-xs font-medium text-primary-600 hover:underline"
          >
            Save changes
          </button>
          {' · '}
          <button
            type="button"
            onClick={() => setShowTestMatrix((v) => !v)}
            className="mt-2 text-xs font-medium text-primary-600 hover:underline"
          >
            {showTestMatrix ? 'Hide test panel' : 'Test more creative combinations'}
          </button>
          {showTestMatrix && (
            <TestMatrixPanel adSetId={adSet.id} organizationId={organizationId} onClose={() => setShowTestMatrix(false)} />
          )}
        </>
      )}

      <div className="mt-3 flex flex-col gap-2 border-t border-gray-200 pt-3">
        {adSet.ads.map((ad) => (
          <div key={ad.id} className="rounded-lg bg-white p-3">
            <div className="flex gap-3">
              {ad.creativeImageUrl && (
                <img src={ad.creativeImageUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink-900">{ad.headline}</p>
                <p className="text-xs text-gray-500">{ad.primaryText}</p>
                <p className="mt-1 text-xs text-gray-400">
                  {ad.existingPost
                    ? `Uses your existing ${ad.existingPost.platform === 'instagram' ? 'Instagram' : 'Facebook'} post - its own picture and text are shown as they are`
                    : `${ad.description} · CTA: ${ad.ctaType} · Creative: ${ad.creativeSourceType} #${ad.creativeSourceId}`}
                </p>
                {!ad.existingPost && <AssetReview organizationId={organizationId} sourceType={ad.creativeSourceType} sourceId={ad.creativeSourceId} />}
                {ad.existingPost && ad.existingPost.message && <p data-existing-post-text className="mt-1 line-clamp-2 text-xs italic text-gray-500">&ldquo;{ad.existingPost.message}&rdquo;</p>}
                {(ad.hookType || ad.angle || ad.offer) && (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {[['hook', ad.hookType], ['angle', ad.angle], ['offer', ad.offer]]
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <span key={k} className="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] text-primary-700">
                          {k}: {String(v).replace(/_/g, ' ')}
                        </span>
                      ))}
                  </p>
                )}
                <CreativeWhy selection={ad.creativeSelection} />
                {ad.metaAdId && <p className="mt-1 text-xs text-emerald-600">Real Meta ad ID: {ad.metaAdId}</p>}
              </div>
            </div>
            <MetaAdLink ad={ad} organizationId={organizationId} editable={editable && canChangeLinks} website={website} products={products} />
            <CardLinks ad={ad} organizationId={organizationId} editable={editable && canChangeLinks} website={website} products={products} />
            {editable && <CreativePicker ad={ad} organizationId={organizationId} draftId={draft.id} placement={adSet.placement} />}
          </div>
        ))}
      </div>
    </div>
  );
}

// Why this creative is in the ad: who chose it (the AI, the person or the automatic default) and the reasons recorded at the time.
function CreativeWhy({ selection }) {
  const note = selectionNote(selection);
  if (!note) return null;
  return (
    <div data-creative-why className="mt-1 rounded-lg bg-gray-50 p-2">
      <p className="text-[11px] font-medium text-gray-600">{note.who}</p>
      {note.lines.map((line, i) => <p key={i} className="text-[11px] text-gray-500">{line}</p>)}
    </div>
  );
}

// One Meta ad's destination: its own link, or the business website when it has none.
function MetaAdLink({ ad, organizationId, editable, website, products }) {
  const [save, { isLoading, error }] = useUpdateDraftAdDestinationMutation();
  return (
    <AdLinkEditor
      testId={`meta-${ad.id}`} current={ad.destinationUrl} fallback={website} editable={editable} saving={isLoading} products={products}
      error={error?.data?.error?.message || error?.data?.message}
      onSave={(link) => save({ organizationId, adId: ad.id, destinationUrl: link })}
    />
  );
}

// What can be done to the picture of one ad: make a new one, pick another from the library, or use a post that already exists on the Page or Instagram.
function CreativePicker({ ad, organizationId, draftId, placement }) {
  const [open, setOpen] = useState(false);
  const [postsOpen, setPostsOpen] = useState(false);
  const { data } = useGetAvailableCreativesQuery(organizationId, { skip: !open });
  const [updateCreative, { isLoading, error }] = useUpdateDraftAdCreativeMutation();
  const [regenerate, { isLoading: regenerating, error: regenError }] = useRegenerateDraftAdCreativeMutation();
  const postsAllowed = !placement || String(placement).toUpperCase() === 'AUTOMATIC';

  const options = [...(data?.creatives || []), ...(data?.carousels || [])];

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          data-regenerate-creative
          onClick={() => regenerate({ organizationId, adId: ad.id })}
          disabled={regenerating}
          className="text-xs font-medium text-primary-600 hover:underline disabled:opacity-50"
        >
          {regenerating ? 'Making a new picture…' : 'Make a new picture'}
        </button>
        <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-primary-600 hover:underline">
          {open ? 'Close' : 'Use a different creative'}
        </button>
        {postsAllowed && (
          <button type="button" data-use-existing-post onClick={() => setPostsOpen((v) => !v)} className="text-xs font-medium text-primary-600 hover:underline">
            {postsOpen ? 'Close posts' : 'Use an existing post'}
          </button>
        )}
        <CreditCost action="creative_regenerate" />
      </div>
      <FormError message={regenError?.data?.message} />
      {open && (
        <div className="mt-2 rounded-lg bg-gray-50 p-2">
          <div className="flex flex-wrap gap-2">
            {options.map((opt) => (
              <button
                key={`${opt.sourceType}-${opt.id}`}
                type="button"
                onClick={() => updateCreative({ organizationId, adId: ad.id, creativeSourceType: opt.sourceType, creativeSourceId: opt.id })}
                disabled={isLoading}
                data-picker-option={`${opt.sourceType}-${opt.id}`}
                title={opt.label}
                className={`relative overflow-hidden rounded-lg border-2 ${
                  ad.creativeSourceType === opt.sourceType && ad.creativeSourceId === opt.id ? 'border-primary-500' : 'border-transparent'
                }`}
              >
                <img src={opt.imageUrl} alt={opt.label} className="h-14 w-14 object-cover" />
              </button>
            ))}
            {options.length === 0 && <p className="text-xs text-gray-400">No other creatives available yet.</p>}
          </div>
          <FormError message={error?.data?.message} />
        </div>
      )}
      {postsOpen && postsAllowed && <ExistingPostPicker ad={ad} organizationId={organizationId} draftId={draftId} onDone={() => setPostsOpen(false)} />}
    </div>
  );
}

// Posts that already exist on the business's Facebook Page or Instagram account, chosen as the ad - like "Use existing post" on Meta's own ad creation.
function ExistingPostPicker({ ad, organizationId, draftId, onDone }) {
  const [platform, setPlatform] = useState('facebook');
  const { data, isFetching, error } = useGetExistingPostsQuery({ organizationId, draftId, platform }, { refetchOnMountOrArgChange: true });
  const [choose, { isLoading: choosing, error: chooseError }] = useSetDraftAdExistingPostMutation();
  const posts = data?.posts || [];
  const chosen = ad.existingPost;
  return (
    <div data-existing-post-picker className="mt-2 rounded-lg bg-gray-50 p-3">
      <div className="flex gap-2" role="tablist" aria-label="Where the post is">
        {[['facebook', 'Facebook posts'], ['instagram', 'Instagram posts']].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={platform === key} data-post-tab={key} onClick={() => setPlatform(key)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${platform === key ? 'bg-ink-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-100'}`}>
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        The post runs exactly as it is - its own picture and text. The ad copy above is not used for it, and it runs on automatic placements.
      </p>
      {isFetching && <div className="py-4"><Spinner /></div>}
      {!isFetching && error && <p role="alert" className="mt-2 text-xs text-danger-500">{error.data?.message || 'Could not load your posts. Try again.'}</p>}
      {!isFetching && !error && data?.notLinked && <p className="mt-2 text-xs text-gray-500">No Instagram account is linked to this campaign&apos;s Facebook Page, so there are no Instagram posts to choose from.</p>}
      {!isFetching && !error && !data?.notLinked && posts.length === 0 && <p className="mt-2 text-xs text-gray-400">No posts found on this {platform === 'instagram' ? 'Instagram account' : 'Page'} yet.</p>}
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {posts.map((post) => {
          const isChosen = chosen && chosen.platform === post.platform && chosen.id === post.id;
          return (
            <button
              key={post.id}
              type="button"
              data-post-option={post.id}
              disabled={choosing || !post.eligible}
              onClick={async () => { const r = await choose({ organizationId, adId: ad.id, platform: post.platform, postId: post.id }); if (r.data) onDone(); }}
              title={post.eligible ? undefined : post.reason}
              className={`flex gap-2 rounded-lg border-2 bg-white p-2 text-left ${isChosen ? 'border-primary-500' : 'border-transparent'} ${post.eligible ? 'hover:bg-gray-50' : 'cursor-not-allowed opacity-60'}`}
            >
              {post.imageUrl ? <img src={post.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" /> : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-gray-100 text-[10px] text-gray-400">text</span>}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-xs text-ink-900">{post.message || '(no text)'}</span>
                <span className="mt-0.5 block text-[11px] text-gray-400">{post.createdAt ? new Date(post.createdAt).toLocaleDateString() : ''}{post.mediaType ? ` · ${String(post.mediaType).toLowerCase()}` : ''}</span>
                {!post.eligible && <span className="mt-0.5 block text-[11px] text-amber-700">Cannot be an ad: {post.reason}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <FormError message={chooseError?.data?.message} />
    </div>
  );
}

// The budget is the person's: they chose its type and amount, and can change either here. The AI only proposed how it is shared between
// ad sets (the percentages below); changing the budget re-splits it using those same shares.
function DraftBudgetEditor({ draft, organizationId, totalBudget }) {
  const [updateBudget, { isLoading, error }] = useUpdateDraftBudgetMutation();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(draft.budgetType);
  const [amount, setAmount] = useState(String(totalBudget));
  const dirty = type !== draft.budgetType || Number(amount) !== Number(totalBudget);

  return (
    <div className="mt-2 rounded-xl border border-gray-200 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-ink-900">
          Budget: <span className="font-medium">{describeBudget(totalBudget, draft.budgetType, draft.currency)}</span>
          <span className="ml-2 text-xs text-gray-400">set by you. The AI only decides how it is shared.</span>
        </p>
        <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-primary-600 hover:underline">
          {open ? 'Close' : 'Change budget'}
        </button>
      </div>
      {open && (
        <div className="mt-3">
          <BudgetFields idPrefix={`draft-${draft.id}`} budgetType={type} onTypeChange={setType} budgetAmount={amount} onAmountChange={setAmount} currency={draft.currency} />
          <FormError message={error?.data?.message} />
          <Button
            type="button"
            className="mt-3 w-fit"
            isLoading={isLoading}
            disabled={!dirty || !(Number(amount) > 0)}
            onClick={async () => {
              const result = await updateBudget({ organizationId, draftId: draft.id, budgetType: type, budgetAmount: Number(amount) });
              if (result.data) setOpen(false);
            }}
          >
            Save budget
          </Button>
        </div>
      )}
    </div>
  );
}

function DraftCard({ draft, organizationId }) {
  const [reject, { isLoading: rejecting }] = useRejectCampaignDraftMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveCampaignDraftMutation();
  const [confirming, setConfirming] = useState(false);
  const review = useCampaignReview('meta', organizationId, draft);
  const canApprove = review.canApprove;
  const orgData = useGetOrganizationQuery(organizationId, { skip: !organizationId }).data?.organization;
  const website = orgData?.website || null;
  const canChangeLinks = orgData?.role !== 'viewer'; // a viewer reads; the server would refuse the change anyway
  const products = useGetProductsQuery(organizationId, { skip: !organizationId }).data?.products;

  const isEditable = draft.status === 'draft';
  const totalBudget = draft.budgetAmount != null ? Number(draft.budgetAmount) : draft.adSets.reduce((sum, as) => sum + Number(as.budgetAmount), 0);
  const totalObjects = 1 + draft.adSets.length * 2; // campaign + (adset + ad) per ad set
  // Matches Meta's real, current special_ad_categories enum exactly
  // (campaignBuilder.service.js's VALID_SPECIAL_AD_CATEGORIES) - this used
  // to include "SOCIAL_ISSUES_ELECTIONS_POLITICS", which was never a real
  // Meta value, and was missing Credit and Online Gambling/Gaming
  // entirely, leaving a lending or gambling business no way to correctly
  // declare their category.
  const SPECIAL_AD_CATEGORY_LABELS = {
    HOUSING: 'Housing',
    EMPLOYMENT: 'Employment',
    CREDIT: 'Credit',
    FINANCIAL_PRODUCTS_SERVICES: 'Financial products/services',
    ISSUES_ELECTIONS_POLITICS: 'Social issues, elections, or politics',
    ONLINE_GAMBLING_AND_GAMING: 'Online gambling or gaming',
  };

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <ProvenanceNotice organizationId={organizationId} targetType="meta_campaign_draft" targetId={draft.id} />
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{draft.name}</p>
          <p className="text-xs text-gray-400">
            {draft.objective} · {draft.adAccount?.name}
            {draft.page?.accountName && <> · Page: {draft.page.accountName}</>}
            {draft.leadEventType && <> · Optimizing for: {draft.leadEventType}</>}
            {' '}· {draft.budgetType === 'LIFETIME' ? 'Lifetime' : 'Daily'} budget {describeBudget(totalBudget, draft.budgetType, draft.currency)} · {draft.budgetStrategy === 'CBO' ? 'CBO' : 'ABO'} ·
            runs until {draft.endDate}
            {draft.specialAdCategory && draft.specialAdCategory !== 'NONE' && (
              <> · Special category: {SPECIAL_AD_CATEGORY_LABELS[draft.specialAdCategory] || draft.specialAdCategory}</>
            )}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${STATUS_STYLES[draft.status]}`}>
          {STATUS_LABELS[draft.status]}
        </span>
      </div>
      <VersionChips draft={draft} />
      <PlanUse draft={draft} />
      <DecisionRecordPanel organizationId={organizationId} draftId={draft.id} platform="meta" />

      {draft.status === 'failed' && (
        <div className="mt-2">
          <FormError message={draft.errorMessage} />
          <p className="mt-2 text-sm text-gray-600">
            {draft.metaCampaignId
              ? 'Part of this campaign was already created on Meta. Trying again continues from where it stopped - what exists is kept, and nothing is created twice.'
              : 'Nothing was created on Meta before it failed. Trying again starts the creation again.'}
          </p>
          <FormError message={approveError?.data?.message} />
          <Button type="button" isLoading={approving} onClick={() => approve({ organizationId, draftId: draft.id })} className="mt-2 text-sm">
            Try again
          </Button>
        </div>
      )}
      {draft.status === 'created' && (
        <Notice message={`Real Meta campaign ID: ${draft.metaCampaignId} — created PAUSED. Activate it directly in Meta Ads Manager when you're ready to spend.`} />
      )}

      {isEditable && <DraftBudgetEditor draft={draft} organizationId={organizationId} totalBudget={totalBudget} />}
      <CatalogPanel draft={draft} organizationId={organizationId} canChange={canChangeLinks} />
      <MetaBiddingPanel draft={draft} organizationId={organizationId} canChange={canChangeLinks} />

      <div className="mt-3 flex flex-col gap-3">
        {draft.adSets.map((adSet) => (
          <AdSetEditor key={adSet.id} adSet={adSet} draft={draft} organizationId={organizationId} editable={isEditable} canChangeLinks={canChangeLinks} website={website} products={products} />
        ))}
      </div>

      {isEditable && <CampaignReviewPanel platform="meta" organizationId={organizationId} draft={draft} />}

      {isEditable && !confirming && (
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => reject({ organizationId, draftId: draft.id })}
            disabled={rejecting}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-200"
          >
            Reject
          </button>
          <Button type="button" onClick={() => setConfirming(true)} disabled={!canApprove} className="text-sm">
            Approve &amp; create on Meta
          </Button>
        </div>
      )}
      {isEditable && !confirming && !canApprove && <BlockedNote blockers={review.blockers} />}
      {isEditable && !confirming && <FormError message={approveError?.data?.message} />}

      {confirming && (
        <div className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-900">Confirm before creating real objects on Meta</p>
          <p className="mt-1 text-sm text-amber-800">
            This will create {totalObjects} real object(s) on your Meta ad account — 1 campaign, {draft.adSets.length} ad set(s), and{' '}
            {draft.adSets.length} ad(s) — all set to <strong>PAUSED</strong>. Nothing will start spending until you separately activate it
            in Meta Ads Manager.
          </p>
          <FormError message={approveError?.data?.message} />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100"
            >
              Cancel
            </button>
            <Button
              type="button"
              onClick={async () => {
                await approve({ organizationId, draftId: draft.id });
                setConfirming(false);
              }}
              isLoading={approving}
              className="text-sm"
            >
              Yes, create these real objects
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function MetaCampaignBuilderSection({ organizationId: activeOrganizationId }) {
  const [adAccountId, setAdAccountId] = useState('');
  const [pageId, setPageId] = useState('');
  const [campaignPlanId, setCampaignPlanId] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [budgetType, setBudgetType] = useState(''); // deliberately empty: the person must choose
  const [budgetAmount, setBudgetAmount] = useState('');
  const [generateFreshCreatives, setGenerateFreshCreatives] = useState(false);
  const [productName, setProductName] = useState('');
  const [destinationUrl, setDestinationUrl] = useState(''); // where every ad starts out sending people; blank = the business website
  // Both default to false - generating a draft is meant to be a cheap,
  // local preview, and must never have the side effect of creating a
  // real external Meta audience on its own. Without an explicit choice
  // here, every draft would silently create (or reuse) one as soon as a
  // Pixel exists - someone could generate ten drafts and end up with
  // real Meta assets they never asked for.
  const [includeRetargeting, setIncludeRetargeting] = useState(false);
  const [includeLookalike, setIncludeLookalike] = useState(false);
  // How many ad sets and how many ads each is decided by the AI for the goal and the budget - there is no menu for it.
  const defaultEndDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const minEndDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [specialAdCategory, setSpecialAdCategory] = useState('NONE');

  const { data: draftsData, isLoading: draftsLoading } = useGetCampaignDraftsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: accountsData } = useGetMetaAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: plansData } = useGetCampaignPlansQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: dnaData } = useGetCreativeDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: productsData } = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const orgWebsite = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId }).data?.organization?.website || null;
  // Re-queried every time adAccountId changes - these are only the Pages
  // Meta itself confirms THIS specific ad account can actually use, never
  // a flat list of every Page the organization happens to have connected
  // (the exact gap that let the wrong Page get paired with the wrong ad
  // account before).
  const { data: eligiblePagesData, isFetching: pagesLoading } = useGetEligiblePagesQuery(
    { organizationId: activeOrganizationId, adAccountId },
    { skip: !activeOrganizationId || !adAccountId }
  );
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCampaignDraftMutation();
  // A saved plan that no longer matches stops the build; this keeps what was asked so "use it as background" can send exactly the same request again.
  const [stale, setStale] = useState(null);
  const lastRequest = useRef(null);
  const router = useRouter();
  // Arriving from "Create campaign", a saved plan or "Create more like this": what the link carries is filled in once, and the person can change it.
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (prefilled || !router.isReady) return;
    setPrefilled(true);
    const f = prefillFromQuery(router.query);
    if (f.planId) setCampaignPlanId(f.planId);
    if (f.adAccountId) setAdAccountId(f.adAccountId);
    if (f.budgetAmount) setBudgetAmount(f.budgetAmount);
    if (f.goal) setGoalDescription(f.goal);
  }, [router.isReady, router.query, prefilled]);

  if (draftsLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner />
      </div>
    );
  }

  const drafts = draftsData?.drafts || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const metaPicker = accountPicker(accounts, (a) => a.metaAdAccountId, adAccountId);
  const plans = plansData?.plans || [];
  const products = (productsData?.products || []).filter((p) => p.images?.length > 0);
  const eligiblePages = eligiblePagesData?.pages || [];
  const selectedAccount = accounts.find((a) => String(a.id) === adAccountId);
  const hasPrimaryPixel = !!selectedAccount?.primaryPixelId;

  const SPECIAL_AD_CATEGORY_OPTIONS = {
    'None of these apply': 'NONE',
    Housing: 'HOUSING',
    Employment: 'EMPLOYMENT',
    Credit: 'CREDIT',
    'Financial products or services': 'FINANCIAL_PRODUCTS_SERVICES',
    'Social issues, elections, or politics': 'ISSUES_ELECTIONS_POLITICS',
    'Online gambling or gaming': 'ONLINE_GAMBLING_AND_GAMING',
  };
  const specialAdCategoryLabel = Object.keys(SPECIAL_AD_CATEGORY_OPTIONS).find(
    (label) => SPECIAL_AD_CATEGORY_OPTIONS[label] === specialAdCategory
  );

  const submitMeta = async (request) => {
    setStale(null);
    lastRequest.current = request;
    const result = await generate(request);
    const old = outOfDate(result.error);
    if (old) { setStale(old); return; }
    if (result.data) {
      setGoalDescription('');
      setBudgetType('');
      setBudgetAmount('');
      setEndDate(defaultEndDate);
      setSpecialAdCategory('NONE');
      setIncludeRetargeting(false);
      setIncludeLookalike(false);
    }
  };

  const handleGenerate = (e) => {
    e.preventDefault();
    return submitMeta({
      organizationId: activeOrganizationId,
      adAccountId: Number(adAccountId),
      pageId: Number(pageId),
      campaignPlanId: campaignPlanId || undefined,
      goalDescription,
      budgetType,
      budgetAmount: Number(budgetAmount),
      endDate: new Date(endDate).toISOString(),
      specialAdCategory,
      generateFreshCreatives,
      productName: generateFreshCreatives ? productName : undefined,
      destinationUrl: destinationUrl.trim() || undefined,
      includeRetargeting,
      includeLookalike,
    });
  };

  return (
    <>
      <Notice message="Every campaign, ad set, and ad is created PAUSED on Meta, even after approval. A separate action in Meta Ads Manager is required to actually start spending." />
      {dnaData?.reports?.length > 0 && (
        <div className="mt-3">
          <Notice message="Generated drafts and creative test copy are also informed by your Creative DNA — the proven patterns from your own past-performing ads." />
        </div>
      )}

      <form onSubmit={handleGenerate} className="mt-6 flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap gap-4">
          <div className="w-64">
            <SelectField
              id="adAccountId"
              label="Ad account"
              options={metaPicker.options}
              value={metaPicker.value}
              onChange={(e) => {
                setAdAccountId(metaPicker.idFor(e.target.value));
                // A Page valid for the previous ad account may not be
                // valid for this one - never carry a stale selection
                // across accounts. Retargeting/lookalike availability is
                // also account-specific (depends on that account's own
                // chosen Pixel), so a choice made for one account
                // shouldn't silently carry into another.
                setPageId('');
                setIncludeRetargeting(false);
                setIncludeLookalike(false);
              }}
              required
            />
          </div>
          <div className="w-64">
            {adAccountId && !pagesLoading && eligiblePages.length === 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                No connected Facebook Page is available for this ad account. Connect a Page that shares this ad account's Business Manager under Social Accounts first.
              </div>
            ) : (
              <SelectField
                id="pageId"
                label="Facebook Page"
                options={eligiblePages.map((p) => p.accountName || p.platformAccountId)}
                value={eligiblePages.find((p) => String(p.id) === pageId)?.accountName || ''}
                onChange={(e) => {
                  const match = eligiblePages.find((p) => (p.accountName || p.platformAccountId) === e.target.value);
                  setPageId(match ? String(match.id) : '');
                }}
                disabled={!adAccountId || pagesLoading}
                required
              />
            )}
          </div>
          {plans.length > 0 && (
            <div className="w-64">
              <SelectField
                id="campaignPlanId"
                label="Base on a plan (optional)"
                options={['None', ...plans.map((p) => p.goalDescription.slice(0, 40))]}
                value={campaignPlanId ? plans.find((p) => String(p.id) === campaignPlanId)?.goalDescription.slice(0, 40) : 'None'}
                onChange={(e) => {
                  if (e.target.value === 'None') {
                    setCampaignPlanId('');
                    return;
                  }
                  const match = plans.find((p) => p.goalDescription.slice(0, 40) === e.target.value);
                  setCampaignPlanId(match ? String(match.id) : '');
                  // The plan already states the person's budget (type and amount): carry it over rather than asking again.
                  if (match) { setBudgetType(match.budgetType || ''); setBudgetAmount(String(match.budgetAmount)); }
                }}
              />
            </div>
          )}
          <div className="w-full">
            <BudgetFields
              idPrefix="metaBudget"
              budgetType={budgetType}
              onTypeChange={setBudgetType}
              budgetAmount={budgetAmount}
              onAmountChange={setBudgetAmount}
              currency={selectedAccount?.currency}
            />
          </div>
          <div className="w-48">
            <TextField
              id="endDate"
              label="Run until"
              type="date"
              min={minEndDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
          <div className="w-64">
            <SelectField
              id="specialAdCategory"
              label="Special ad category"
              options={Object.keys(SPECIAL_AD_CATEGORY_OPTIONS)}
              value={specialAdCategoryLabel}
              onChange={(e) => setSpecialAdCategory(SPECIAL_AD_CATEGORY_OPTIONS[e.target.value])}
              required
            />
          </div>
        </div>
        {(specialAdCategory === 'ISSUES_ELECTIONS_POLITICS' || specialAdCategory === 'ONLINE_GAMBLING_AND_GAMING') && (
          <Notice
            message={
              specialAdCategory === 'ISSUES_ELECTIONS_POLITICS'
                ? 'Meta separately requires advertiser identity verification for this category, completed directly in Meta Business Suite - this platform cannot complete that step. The campaign will not be able to run until it is done.'
                : "Meta requires prior written authorization for this ad account before gambling or gaming ads can run, completed directly with Meta - this platform cannot verify or complete that step. If this account isn't yet authorized, approval will fail at Meta's end."
            }
          />
        )}
        <TextArea
          id="goalDescription"
          label="Goal"
          placeholder="e.g. I have ₹500/day and want purchases"
          rows={2}
          value={goalDescription}
          onChange={(e) => setGoalDescription(e.target.value)}
          required
        />
        <DestinationLinkField id="metaDestinationUrl" value={destinationUrl} onChange={setDestinationUrl} products={productsData?.products} fallbackSite={orgWebsite} />
        <div className="rounded-xl bg-gray-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-ink-900">
            <input type="checkbox" checked={generateFreshCreatives} onChange={(e) => setGenerateFreshCreatives(e.target.checked)} />
            Also generate fresh creatives for this campaign
          </label>
          <p className="mt-1 text-xs text-gray-500">
            Off: the draft picks from the creatives you already have in Images, Carousels and Videos. On: 3 new ad images are made now for this campaign and the draft is built from them
            (they are also kept in Images). Not happy with one? Use &ldquo;Make a new picture&rdquo; on the ad. Needs a real product with photos in your catalogue.
          </p>
          {generateFreshCreatives && (
            <div className="mt-2 w-64">
              <SelectField
                id="productName"
                label="Product"
                options={['Auto-select the best product', ...products.map((p) => p.name)]}
                value={productName || 'Auto-select the best product'}
                onChange={(e) => {
                  const name = e.target.value === 'Auto-select the best product' ? '' : e.target.value;
                  setProductName(name);
                  // A chosen product's own page is the natural destination - offered only while the box is still empty, never over what the person typed.
                  const page = (productsData?.products || []).find((p) => p.name === name)?.url;
                  if (page && !destinationUrl.trim()) setDestinationUrl(page);
                }}
              />
              {products.length === 0 && (
                <p className="mt-1 text-xs text-danger-500">No products with photos yet — add one first, or this will fail.</p>
              )}
            </div>
          )}
        </div>
        {adAccountId && (
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-sm font-medium text-ink-900">Retargeting</p>
            {hasPrimaryPixel ? (
              <div className="mt-2 flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm text-ink-900">
                  <input type="checkbox" checked={includeRetargeting} onChange={(e) => setIncludeRetargeting(e.target.checked)} />
                  Include website visitors as a retargeting audience
                </label>
                <label className="flex items-center gap-2 text-sm text-ink-900">
                  <input type="checkbox" checked={includeLookalike} onChange={(e) => setIncludeLookalike(e.target.checked)} />
                  Also try a lookalike audience for prospecting
                </label>
                <p className="text-xs text-gray-500">
                  Neither is used unless checked. Checking a box may create a real, reusable audience on Meta the first time —
                  nothing is created if both stay unchecked.
                </p>
              </div>
            ) : (
              <p className="mt-1 text-xs text-gray-500">
                Not available — this ad account has no primary Pixel chosen. Select one under Meta Ads settings to enable
                retargeting.
              </p>
            )}
          </div>
        )}
        <FormError message={outOfDate(generateError) ? null : generateError?.data?.message} />
        <PlanOutOfDate
          details={stale}
          busy={generating}
          onReuse={() => submitMeta(withReuse(lastRequest.current))}
          onNewPlan={() => { setStale(null); setCampaignPlanId(''); router.push('/ads/campaigns?view=plans'); }}
        />
        <MissingNote items={[!adAccountId && 'choose an ad account', !pageId && 'choose a Facebook Page', !checkLink(destinationUrl).ok && 'a valid destination link (fix it or leave it empty)'].filter(Boolean)} />
        <Button type="submit" isLoading={generating} disabled={!adAccountId || !pageId || !checkLink(destinationUrl).ok} className="w-fit">
          Generate draft
        </Button>
        <CreditCost action="campaign_draft" />
      </form>

      <div className="mt-8 flex flex-col gap-4">
        {drafts.length === 0 ? (
          <p className="text-sm text-gray-400">No campaign drafts yet.</p>
        ) : (
          drafts.map((draft) => <DraftCard key={draft.id} draft={draft} organizationId={activeOrganizationId} />)
        )}
      </div>
    </>
  );
}

const BIDDING_LABELS = { MAXIMIZE_CLICKS: 'Maximize Clicks', MAXIMIZE_CONVERSIONS: 'Maximize Conversions', MAXIMIZE_CONVERSION_VALUE: 'Maximize Conversion Value' };
const GOAL_LABELS = { TRAFFIC: 'Traffic', LEADS: 'Leads', SALES: 'Sales', REVENUE: 'Revenue', PROFIT: 'Profit' };

// The bidding decision the platform made from the goal and this account's real data - shown with its reasoning so the
// strategy is reviewed like everything else on the draft, not hidden behind a default.
function BiddingPanel({ bidding, currency }) {
  if (!bidding?.strategy) return null;
  const target = bidding.target;
  const sig = bidding.signals;
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        Bidding: {BIDDING_LABELS[bidding.strategy]}
        {target?.type === 'CPA' && ` · target cost per conversion ${(target.micros / 1e6).toFixed(2)} ${currency}`}
        {target?.type === 'ROAS' && ` · target return ${target.value}x`}
        <span className="ml-2 font-normal text-gray-500">for the goal &ldquo;{GOAL_LABELS[bidding.goal] || bidding.goal}&rdquo;</span>
      </p>
      {bidding.overridden && <p className="mt-1 text-gray-500">You chose this strategy yourself.</p>}
      {bidding.degraded && <p className="mt-1 text-amber-700">Bidding for clicks for now - this account can&apos;t optimize for the goal yet.</p>}
      {bidding.rationale?.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-gray-600">
          {bidding.rationale.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {bidding.warnings?.length > 0 && (
        <ul className="mt-2 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-amber-700">
          {bidding.warnings.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {sig && (
        <p className="mt-2 text-[11px] text-gray-400">
          Based on this account&apos;s last 30 days: {sig.conversionsLast30Days} conversions, {sig.spendLast30Days} {currency} spend
          {sig.averageCpa != null && `, ${sig.averageCpa} ${currency} per conversion`}
          {sig.returnOnAdSpend != null && `, ${sig.returnOnAdSpend}x return`}.
        </p>
      )}
    </div>
  );
}

const CONVERSION_GOAL_TYPES = {
  'Select a conversion goal…': '',
  Purchase: 'PURCHASE',
  Lead: 'LEAD',
  'Sign-up': 'SIGN_UP',
  'Phone call': 'PHONE_CALL',
  'Add to cart': 'ADD_TO_CART',
  Other: 'OTHER',
};
const CONVERSION_GOAL_LABELS = { PURCHASE: 'Purchase', LEAD: 'Lead', SIGN_UP: 'Sign-up', PHONE_CALL: 'Phone call', ADD_TO_CART: 'Add to cart', OTHER: 'Other' };

const LOCATION_MODES = {
  'Select where you sell…': '',
  Worldwide: 'WORLDWIDE',
  Countries: 'COUNTRIES',
  'States / regions': 'STATES',
  'Cities & postal areas': 'CITIES',
  'Radius around a place': 'RADIUS',
};
const LOCATION_MODE_LABELS = { WORLDWIDE: 'Worldwide', COUNTRIES: 'Countries', STATES: 'States / regions', CITIES: 'Cities & postal areas', RADIUS: 'Radius around a place' };
const LOCATION_KIND = { COUNTRIES: 'COUNTRY', STATES: 'STATE', CITIES: 'CITY' };
const LOCATION_NOUN = { COUNTRIES: 'country', STATES: 'state or region', CITIES: 'city, town or postal code' };
const EMPTY_LOCATION = { mode: '', countryCode: '', targets: [], exclusions: [], proximities: [], presence: 'PRESENCE_OR_INTEREST', acknowledgeWorldwide: false };

// Is the "where do you sell?" answer complete enough to send?
const locationReady = (l) =>
  !!l.mode && (l.mode === 'WORLDWIDE' ? l.acknowledgeWorldwide : l.mode === 'RADIUS' ? l.proximities.length > 0 : l.targets.length > 0);

// What is sent: only ids (and, for a radius, the address). The server re-checks every place with Google and keeps Google's own names/types.
const locationPayload = (l) => ({
  mode: l.mode,
  countryCode: l.countryCode ? l.countryCode.toUpperCase() : undefined,
  targets: l.targets.map((p) => ({ id: p.id })),
  exclusions: l.exclusions.map((p) => ({ id: p.id })),
  proximities: l.proximities.map(({ address, radius, radiusUnits }) => ({ address, radius, radiusUnits })),
  presence: l.presence,
  acknowledgeWorldwide: l.mode === 'WORLDWIDE' ? true : undefined,
});

// Search Google's real places. Results show their TYPE, so a person can tell a city from a state from a country - and the server refuses
// a place that doesn't fit what they chose to pick.
function PlaceSearch({ organizationId, adAccountId, kind, countryCode, placeholder, takenIds, onPick, onSuggestCountry }) {
  const [text, setText] = useState('');
  const [search, { data, isFetching, error }] = useLazyGetGoogleLocationSearchQuery();
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onType = (value) => {
    setText(value);
    clearTimeout(timer.current);
    if (value.trim().length >= 2) {
      timer.current = setTimeout(() => search({ organizationId, adAccountId: Number(adAccountId), q: value.trim(), kind, countryCode: countryCode || undefined }), 400);
    }
  };
  const showing = text.trim().length >= 2;
  const results = (data?.results || []).filter((r) => !takenIds.includes(r.id));
  return (
    <div>
      <input className="w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={text} onChange={(e) => onType(e.target.value)} placeholder={placeholder} />
      {showing && isFetching && <p className="mt-1 text-[11px] text-gray-500">Searching…</p>}
      <FormError message={error?.data?.message} />
      {showing && !isFetching && data && results.length === 0 && (
        <p className="mt-1 text-[11px] text-gray-500">No matching places{countryCode ? ` in ${countryCode.toUpperCase()}` : ''}.</p>
      )}
      {showing && results.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded-lg border border-gray-200 bg-white">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-xs hover:bg-gray-50"
                onClick={() => {
                  onPick(r);
                  setText('');
                }}
              >
                <span>
                  <b className="text-ink-900">{r.name}</b> <span className="text-gray-500">- {r.canonicalName}</span>
                </span>
                <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">{r.targetType}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {showing && data?.defaultCountryCode && !countryCode && onSuggestCountry && (
        <button type="button" className="mt-1 text-[11px] font-medium text-primary-600" onClick={() => onSuggestCountry(data.defaultCountryCode)}>
          These come from every country - show only places in {data.defaultCountryCode}
        </button>
      )}
    </div>
  );
}

function PlaceChips({ places, onRemove, tone = 'neutral' }) {
  if (!places.length) return null;
  const color = tone === 'exclude' ? 'bg-danger-50 text-danger-600' : 'bg-primary-50 text-primary-700';
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {places.map((p, i) => (
        <span key={p.id || i} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] ${color}`}>
          {p.label || p.canonicalName || p.name}
          {p.targetType && <span className="opacity-60">({p.targetType})</span>}
          <button type="button" aria-label="Remove" className="font-bold" onClick={() => onRemove(i)}>
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

// "Where do you sell?" - worldwide, countries, states, cities and postal areas, or a radius around an address; places to exclude; and how
// people are matched to the places. Nothing is assumed from the organization's country any more.
function LocationSection({ organizationId, adAccountId, value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const [radius, setRadius] = useState({ streetAddress: '', cityName: '', postalCode: '', countryCode: '', radius: '10', radiusUnits: 'KILOMETERS' });
  const [radiusError, setRadiusError] = useState('');
  const mode = value.mode;
  const kind = LOCATION_KIND[mode];
  const takenIds = [...value.targets, ...value.exclusions].map((p) => p.id);
  const addRadius = () => {
    const country = (radius.countryCode || value.countryCode || '').trim().toUpperCase();
    const km = Number(radius.radius) * (radius.radiusUnits === 'MILES' ? 1.609344 : 1);
    if (!/^[A-Z]{2}$/.test(country)) return setRadiusError('Enter the two-letter country code, e.g. IN.');
    if (!radius.cityName.trim() && !radius.postalCode.trim() && !radius.streetAddress.trim()) return setRadiusError('Enter a city, a postal code or a street address for the centre.');
    if (!Number.isFinite(km) || km < 1) return setRadiusError('Google needs a radius of at least 1 km.');
    if (Number(radius.radius) > (radius.radiusUnits === 'MILES' ? 300 : 500)) return setRadiusError('The largest radius supported here is 500 km (300 miles). For a wider area, choose states or countries.');
    const address = { streetAddress: radius.streetAddress.trim(), cityName: radius.cityName.trim(), postalCode: radius.postalCode.trim(), countryCode: country };
    const label = `${Number(radius.radius)} ${radius.radiusUnits === 'MILES' ? 'mi' : 'km'} around ${[address.streetAddress, address.cityName, address.postalCode, country].filter(Boolean).join(', ')}`;
    set({ proximities: [...value.proximities, { label, address, radius: Number(radius.radius), radiusUnits: radius.radiusUnits }] });
    setRadiusError('');
    setRadius({ ...radius, streetAddress: '', cityName: '', postalCode: '' });
  };
  const names = (list) => list.map((p) => p.name || p.label).join(', ');
  const who = value.presence === 'PRESENCE' ? 'in, or regularly in,' : 'in, regularly in, or interested in';
  const input = 'rounded-lg border border-gray-200 p-2 text-sm text-ink-900';
  return (
    <div className="w-full max-w-md rounded-xl bg-gray-50 p-3">
      <SelectField
        id="googleLocationMode"
        label="Where do you sell?"
        options={Object.keys(LOCATION_MODES)}
        value={Object.keys(LOCATION_MODES).find((label) => LOCATION_MODES[label] === mode)}
        onChange={(e) => onChange({ ...value, mode: LOCATION_MODES[e.target.value], targets: [], proximities: [], acknowledgeWorldwide: false })}
        required
      />
      <p className="mt-1 text-xs text-gray-500">Your campaign shows ads only in the places you choose here - not just your organization&apos;s country.</p>

      {mode === 'WORLDWIDE' && (
        <div className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
          <p>Worldwide shows your ads in every country and territory Google supports, and your budget is spent across all of them. Most small businesses sell somewhere specific.</p>
          <label className="mt-2 flex cursor-pointer items-start gap-2 text-ink-900">
            <input type="checkbox" className="mt-0.5" checked={value.acknowledgeWorldwide} onChange={(e) => set({ acknowledgeWorldwide: e.target.checked })} />
            <span>Yes, show my ads worldwide.</span>
          </label>
        </div>
      )}

      {kind && (
        <div className="mt-3">
          {mode !== 'COUNTRIES' && (
            <label className="mb-2 block text-xs text-gray-600">
              Search only in country (optional, two letters)
              <input className={`${input} mt-1 w-24`} maxLength={2} value={value.countryCode} onChange={(e) => set({ countryCode: e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase() })} placeholder="IN" />
            </label>
          )}
          <p className="mb-1 text-xs font-medium text-gray-600">Add a {LOCATION_NOUN[mode]} to target</p>
          <PlaceSearch
            key={mode}
            organizationId={organizationId}
            adAccountId={adAccountId}
            kind={kind}
            countryCode={mode === 'COUNTRIES' ? undefined : value.countryCode}
            placeholder={mode === 'COUNTRIES' ? 'e.g. India' : mode === 'STATES' ? 'e.g. Maharashtra' : 'e.g. Mumbai or 400001'}
            takenIds={takenIds}
            onPick={(p) => set({ targets: [...value.targets, p] })}
            onSuggestCountry={mode === 'COUNTRIES' ? undefined : (code) => set({ countryCode: code })}
          />
          <PlaceChips places={value.targets} onRemove={(i) => set({ targets: value.targets.filter((_, j) => j !== i) })} />
        </div>
      )}

      {mode === 'RADIUS' && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-white p-2 text-xs">
          <p className="font-medium text-gray-600">Add a place and a radius around it</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <input className={`${input} col-span-2`} placeholder="Street address (optional)" value={radius.streetAddress} onChange={(e) => setRadius({ ...radius, streetAddress: e.target.value })} />
            <input className={input} placeholder="City" value={radius.cityName} onChange={(e) => setRadius({ ...radius, cityName: e.target.value })} />
            <input className={input} placeholder="Postal code" value={radius.postalCode} onChange={(e) => setRadius({ ...radius, postalCode: e.target.value })} />
            <input className={input} placeholder="Country code, e.g. IN" maxLength={2} value={radius.countryCode || value.countryCode} onChange={(e) => setRadius({ ...radius, countryCode: e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase() })} />
            <div className="flex gap-1">
              <input className={`${input} w-full`} type="number" min="1" step="any" value={radius.radius} onChange={(e) => setRadius({ ...radius, radius: e.target.value })} />
              <select className={input} value={radius.radiusUnits} onChange={(e) => setRadius({ ...radius, radiusUnits: e.target.value })}>
                <option value="KILOMETERS">km</option>
                <option value="MILES">miles</option>
              </select>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-gray-400">Google finds the centre from the address. Minimum 1 km; Google notes a very small radius may show ads only intermittently.</p>
          {radiusError && <p className="mt-1 text-[11px] text-danger-600">{radiusError}</p>}
          <button type="button" className="mt-2 text-xs font-medium text-primary-600" onClick={addRadius}>
            + Add this radius
          </button>
          <PlaceChips places={value.proximities} onRemove={(i) => set({ proximities: value.proximities.filter((_, j) => j !== i) })} />
        </div>
      )}

      {mode && (
        <details className="mt-3" open={value.exclusions.length > 0}>
          <summary className="cursor-pointer text-xs font-medium text-gray-600">Exclude places (optional){value.exclusions.length ? ` - ${value.exclusions.length}` : ''}</summary>
          <div className="mt-2">
            <PlaceSearch
              organizationId={organizationId}
              adAccountId={adAccountId}
              kind="ANY"
              countryCode={value.countryCode}
              placeholder="A country, state or city NOT to show ads in"
              takenIds={takenIds}
              onPick={(p) => set({ exclusions: [...value.exclusions, p] })}
            />
            <PlaceChips tone="exclude" places={value.exclusions} onRemove={(i) => set({ exclusions: value.exclusions.filter((_, j) => j !== i) })} />
            <p className="mt-1 text-[11px] text-gray-400">Exclusions always apply to people physically in the excluded place.</p>
          </div>
        </details>
      )}

      {mode && (
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-gray-600">Who should see your ads?</legend>
          {[
            ['PRESENCE_OR_INTEREST', 'People in, regularly in, or interested in these places', "Google's default and recommendation. Also reaches people who aren't there but have shown interest in the place."],
            ['PRESENCE', 'Only people in, or regularly in, these places', 'Narrower. Choose this if you only serve people who are physically there (a salon, a plumber). Google notes switching away from the default usually lowers impressions.'],
          ].map(([id, label, help]) => (
            <label key={id} className="mt-1 flex cursor-pointer items-start gap-2 text-xs text-ink-900">
              <input type="radio" name="googleLocationPresence" className="mt-0.5" checked={value.presence === id} onChange={() => set({ presence: id })} />
              <span>
                <b>{label}</b>
                <span className="block text-gray-500">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {locationReady(value) && (
        <p className="mt-3 rounded-lg bg-white p-2 text-xs text-gray-600">
          Your ads will be shown to people {who}{' '}
          <b>{mode === 'WORLDWIDE' ? 'any country' : names(mode === 'RADIUS' ? value.proximities : value.targets)}</b>
          {value.exclusions.length > 0 && (
            <>
              , but <b>not</b> people in <b>{names(value.exclusions)}</b>
            </>
          )}
          .
        </p>
      )}
    </div>
  );
}

// Where a draft will run, as Google knows the places (names and types are Google's).
function LocationPanel({ draft }) {
  const lt = draft.locationTargeting;
  if (!lt?.mode) return null;
  const who = lt.presence === 'PRESENCE' ? 'People in, or regularly in,' : 'People in, regularly in, or interested in';
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">Where it runs: {LOCATION_MODE_LABELS[lt.mode]}</p>
      <p className="mt-1 text-gray-600">
        {who} {lt.mode === 'WORLDWIDE' ? 'any country' : (lt.mode === 'RADIUS' ? lt.proximities.map((p) => p.label) : lt.targets.map((t) => `${t.canonicalName} (${t.targetType})`)).join('; ')}
        {lt.exclusions?.length > 0 && <>; not in {lt.exclusions.map((t) => `${t.canonicalName} (${t.targetType})`).join('; ')}</>}.
      </p>
      {lt.warnings?.length > 0 && (
        <ul className="mt-2 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-amber-700">
          {lt.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Negative keywords stop your ads showing on searches. Used wrongly they silently remove the searches you want - a course company blocking
// "course", a recruiter blocking "jobs" - so nothing is added just because it is on a generic list. Each term here was proposed with a reason and
// then checked against your business, your campaign's own keywords and ads, and your account's real searches. What is added carries the reason;
// what only needs your yes is a suggestion; what failed a check is shown with exactly why.
function NegativeKeywordPanel({ draft, organizationId }) {
  const [update, { isLoading, error }] = useUpdateGoogleNegativeKeywordsMutation();
  const [custom, setCustom] = useState('');
  const [exact, setExact] = useState(false);
  const [needsAck, setNeedsAck] = useState(false);
  const plan = draft.negativeKeywordPlan;
  if (draft.advertisingChannelType !== 'SEARCH') return null;
  if (!plan) {
    return draft.negativeKeywords?.length > 0 ? (
      <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
        <p className="font-medium text-ink-900">Negative keywords</p>
        <p className="mt-1">{draft.negativeKeywords.join(', ')}</p>
        <p className="mt-1 text-amber-700">This draft was made before negative keywords were checked against your business. They are reviewed when you approve it: only the ones that survive the checks are added.</p>
      </div>
    ) : null;
  }
  const editable = draft.status === 'draft';
  const send = (body) => update({ organizationId, draftId: draft.id, ...body });
  const submitAdd = async (acknowledge) => {
    const res = await send({ add: [{ term: custom.trim(), matchType: exact ? 'EXACT' : 'PHRASE' }], ...(acknowledge ? { acknowledgeRisks: true } : {}) });
    if (res.data) {
      setCustom('');
      setNeedsAck(false);
    } else if (res.error?.status === 409) {
      setNeedsAck(true);
    }
  };
  const evidence = (e) => (e.evidence && e.evidence.matchingSearchTerms > 0 ? ` (${e.evidence.clicks} clicks, ${e.evidence.cost} spent, ${e.evidence.conversions} conversions in your account)` : '');
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        Negative keywords: {plan.applied.length} will be added · {plan.suggested.length} suggested · {plan.rejected.length} not added
      </p>
      <p className="mt-1 text-[11px] text-gray-500">
        {plan.searchTermsAnalyzed != null
          ? `Checked against ${plan.searchTermsAnalyzed} real searches from your account over the last ${plan.windowDays} days, your business description, and this campaign's own keywords and ads.`
          : "No search history was available, so only your business description and this campaign's own keywords and ads were used - suggestions are cautious."}
      </p>
      {plan.note && <p className="mt-1 text-[11px] text-amber-700">{plan.note}</p>}

      <p className="mt-3 font-medium text-gray-600">Will be added</p>
      {plan.applied.length === 0 && <p className="mt-1 text-gray-500">Nothing - no term passed every check with enough justification.</p>}
      <ul className="mt-1 flex flex-col gap-1">
        {plan.applied.map((e) => (
          <li key={`${e.term}-${e.matchType}`} className="rounded-lg bg-white p-2">
            <span className="font-medium text-ink-900">{e.term}</span>
            {e.matchType === 'EXACT' && <span className="ml-1 rounded-full bg-gray-100 px-1.5 text-[10px] text-gray-600">exact</span>}
            {e.variantOf && <span className="ml-1 text-gray-400">(plural/singular form of &ldquo;{e.variantOf}&rdquo;)</span>}
            <span className="block text-gray-500">{e.variantOf ? e.reason : e.why}{evidence(e)}</span>
            {e.acknowledgedRisks && <span className="block text-amber-700">You added this after being warned: {e.acknowledgedRisks.join(', ').toLowerCase().replace(/_/g, ' ')}.</span>}
            {editable && !e.variantOf && (
              <button type="button" className="mt-1 text-[11px] font-medium text-primary-600" disabled={isLoading} onClick={() => send({ remove: [e.term] })}>
                Take out
              </button>
            )}
          </li>
        ))}
      </ul>

      {plan.suggested.length > 0 && (
        <>
          <p className="mt-3 font-medium text-gray-600">Suggested - only if you know these searches aren&apos;t for you</p>
          <ul className="mt-1 flex flex-col gap-1">
            {plan.suggested.map((e) => (
              <li key={`${e.term}-${e.matchType}`} className="rounded-lg bg-white p-2">
                <span className="font-medium text-ink-900">{e.term}</span>
                {e.matchType === 'EXACT' && <span className="ml-1 rounded-full bg-gray-100 px-1.5 text-[10px] text-gray-600">exact</span>}
                <span className="block text-gray-500">{e.reason ? `${e.reason} ` : ''}{e.why}{evidence(e)}</span>
                {editable && (
                  <button type="button" className="mt-1 text-[11px] font-medium text-primary-600" disabled={isLoading} onClick={() => send({ apply: [e.term] })}>
                    Add this
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {plan.rejected.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium text-gray-600">Not added, and why ({plan.rejected.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {plan.rejected.map((e) => (
              <li key={`${e.term}-${e.matchType}`} className="rounded-lg bg-white p-2">
                <span className="font-medium text-ink-900 line-through">{e.term}</span>
                {e.reasons.map((r, i) => (
                  <span key={i} className="block text-gray-500">{r.message}</span>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}

      {editable && (
        <div className="mt-3 border-t border-gray-200 pt-3">
          <p className="font-medium text-gray-600">Add your own</p>
          <div className="mt-1 flex gap-2">
            <input className="w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={custom} maxLength={80} onChange={(e) => { setCustom(e.target.value); setNeedsAck(false); }} placeholder="A search you don't want your ads to show on" />
            <Button type="button" isLoading={isLoading && !needsAck} disabled={!custom.trim()} onClick={() => submitAdd(false)}>
              Add
            </Button>
          </div>
          <label className="mt-1 flex cursor-pointer items-center gap-2 text-[11px] text-gray-500">
            <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} />
            Exact match only (block just this precise search, not searches that contain it)
          </label>
          {needsAck && (
            <div className="mt-2 rounded-lg bg-amber-50 p-2 text-amber-700">
              <p>{error?.data?.message}</p>
              <Button type="button" isLoading={isLoading} onClick={() => submitAdd(true)}>
                Add it anyway
              </Button>
            </div>
          )}
          {!needsAck && <FormError message={error?.data?.message} />}
        </div>
      )}
    </div>
  );
}

const INTENT_LABELS = {
  TRANSACTIONAL: 'Ready to buy',
  HIGH_INTENT: 'Urgent or specific need',
  COMMERCIAL: 'Comparing options to buy',
  COMPARISON: 'Comparing alternatives',
  PROBLEM_AWARE: 'Has a problem to solve',
  BRAND: 'Looking for this business',
  COMPETITOR: 'Looking for a competitor',
  INFORMATIONAL: 'Learning, not buying yet',
};

// AI Max for Search: lets Google match searches beyond your keywords, write ad text from your landing page, and send people to a different page. It is an
// explicit choice - OFF unless you turn it on (Google's own screen turns it on by default) - and the platform reads the result back from Google.
function AiMaxPanel({ draft, organizationId }) {
  const [retry, { isLoading, error }] = useRetryGoogleAiMaxMutation();
  const ai = draft.aiMax;
  if (draft.advertisingChannelType !== 'SEARCH' || !ai?.choice) return null;
  const c = ai.choice;
  const matchingOff = (draft.adGroups || []).filter((g) => ['BRAND', 'COMPETITOR', 'INFORMATIONAL'].includes(g.intent));
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        AI Max for Search: {c.enabled ? 'on' : 'off'}
        {c.enabled && ` · text customization ${c.textCustomization ? 'on' : 'off'} · Final URL expansion ${c.finalUrlExpansion ? 'on' : 'off'}`}
      </p>
      {ai.assessment?.reasons?.[0] && (
        <p className="mt-1 text-gray-600">
          {c.enabled || !ai.assessment.eligible ? ai.assessment.reasons[0] : 'This campaign uses conversion-based Smart Bidding, so AI Max could be used - it is off because you did not turn it on.'}
        </p>
      )}
      {c.enabled && matchingOff.length > 0 && (
        <p className="mt-1 text-gray-600">Search term matching is switched OFF for {matchingOff.map((g) => `"${g.name}"`).join(', ')} so AI Max can&apos;t dilute brand, competitor or learning searches.</p>
      )}
      {c.enabled && ai.assessment?.notes?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-gray-500">What AI Max changes</summary>
          <ul className="mt-1 list-disc pl-5 text-gray-600">
            {ai.assessment.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
      {ai.status === 'pending' && <p className="mt-2 text-gray-500">Applied to Google, and read back, when you approve.</p>}
      {ai.status === 'configured' && <p className="mt-2 text-emerald-700">Set on Google and read back{ai.verified ? ' - confirmed' : ''}: AI Max is {c.enabled ? 'on' : 'off'} as chosen.</p>}
      {ai.status === 'failed' && (
        <div className="mt-2 rounded-lg bg-amber-50 p-2 text-amber-700">
          <p>The campaign was created, but its AI Max setting could not be applied: {ai.error}</p>
          <p className="mt-1 font-medium">Don&apos;t enable this campaign yet - it could run with Google&apos;s default AI Max settings instead of yours.</p>
          {['approved', 'approved_needs_attention'].includes(draft.status) && (
            <div className="mt-2">
              <Button type="button" isLoading={isLoading} onClick={() => retry({ organizationId, draftId: draft.id })}>
                Retry the AI Max setup
              </Button>
              <FormError message={error?.data?.message} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// How a Search draft's keyword list was built and checked. Every keyword - from a plan, the AI, you, or Google's Keyword Planner - is checked:
// sentences about your goal ("I want to"), over-long or illegal text, job-seeker phrases your business doesn't serve, duplicates, and (where Google
// can tell) keywords nobody searches. What was removed is shown with the reason; nothing is invented to fill a gap.
function KeywordPanel({ draft, organizationId }) {
  const [update, { isLoading, error }] = useUpdateGoogleDraftKeywordsMutation();
  const [adGroupId, setAdGroupId] = useState('');
  const [text, setText] = useState('');
  const [matchType, setMatchType] = useState('PHRASE');
  const r = draft.keywordReport;
  if (draft.advertisingChannelType !== 'SEARCH' || !r) return null;
  const sourceLabel = { user: 'yours', ideas: 'from Keyword Planner' };
  const editable = draft.status === 'draft';
  const totalKeywords = (draft.adGroups || []).reduce((n, g) => n + (g.keywords || []).length, 0);
  const selectedGroup = adGroupId || String(draft.adGroups?.[0]?.id || '');
  const send = (body) => update({ organizationId, draftId: draft.id, ...body });
  const removeKeyword = (g, k) => {
    if ((g.keywords || []).length === 1 && !window.confirm(`"${k.text}" is the only keyword in "${g.name}". Removing it removes that ad group and its ad. Continue?`)) return;
    send({ remove: [{ adGroupId: g.id, text: k.text, matchType: k.matchType }] });
  };
  const addKeyword = async () => {
    const res = await send({ add: [{ adGroupId: Number(selectedGroup), text: text.trim(), matchType }] });
    if (res.data) setText('');
  };
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        Keywords: {r.kept} kept{r.dropped?.length ? ` · ${r.dropped.length} removed` : ''}
        {r.addedFromIdeas ? ` · ${r.addedFromIdeas} from Google Keyword Planner` : ''}
      </p>
      <p className="mt-1 text-[11px] text-gray-500">
        {r.demandChecked ? 'Monthly search volume (an average) comes from Google Keyword Planner.' : 'Search volume could not be checked for these keywords.'}
      </p>
      {r.intents?.split?.length > 0 && (
        <p className="mt-1 text-[11px] text-gray-500">
          Each ad group has ONE search intent, because each needs its own ad and landing page. Mixed keywords were separated:{' '}
          {r.intents.split.map((s) => `"${s.from}" → ${s.into.map((i) => i.label.toLowerCase()).join(' / ')}`).join('; ')}.
        </p>
      )}
      {(draft.adGroups || []).map((g) => (
        <div key={g.id || g.name} className="mt-2">
          <p className="font-medium text-gray-600">
            {g.name}
            {g.intent && <span className="ml-2 rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-normal text-primary-700">{INTENT_LABELS[g.intent] || g.intent}</span>}
          </p>
          {g.ads?.[0]?.finalUrl && (
            <p className="mt-0.5 text-[11px] text-gray-500">
              Lands on <span className="text-ink-900">{g.ads[0].finalUrl.replace(/^https:\/\//, '')}</span>
              {g.landingPageReason ? ` - ${g.landingPageReason}` : ''}
            </p>
          )}
          <ul className="mt-1 flex flex-wrap gap-1">
            {(g.keywords || []).map((k) => (
              <li key={`${k.text}-${k.matchType}`} className="rounded-full bg-white px-2 py-1 text-[11px] text-ink-900">
                {k.text} <span className="text-gray-400">{String(k.matchType || '').toLowerCase()}</span>
                {k.volume != null && <span className="text-gray-500"> · ~{Number(k.volume).toLocaleString()}/mo</span>}
                {sourceLabel[k.source] && <span className="text-primary-600"> · {sourceLabel[k.source]}</span>}
                {editable && (
                  <button
                    type="button"
                    aria-label={`Remove ${k.text}`}
                    title={totalKeywords <= 1 ? 'A campaign needs at least one keyword' : 'Remove this keyword'}
                    className="ml-1 font-bold text-gray-400 hover:text-danger-600 disabled:opacity-30"
                    disabled={isLoading || totalKeywords <= 1}
                    onClick={() => removeKeyword(g, k)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {editable && (
        <div className="mt-3 border-t border-gray-200 pt-3">
          <p className="font-medium text-gray-600">Add a keyword</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <select className="rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={selectedGroup} onChange={(e) => setAdGroupId(e.target.value)}>
              {(draft.adGroups || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.intent ? ` (${INTENT_LABELS[g.intent] || g.intent})` : ''}
                </option>
              ))}
            </select>
            <input className="min-w-[10rem] flex-1 rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} placeholder="what a customer would type" />
            <select className="rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={matchType} onChange={(e) => setMatchType(e.target.value)}>
              <option value="PHRASE">phrase</option>
              <option value="EXACT">exact</option>
              <option value="BROAD">broad</option>
            </select>
            <Button type="button" isLoading={isLoading} disabled={!text.trim()} onClick={addKeyword}>
              Add
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-gray-400">Checked like every other keyword. Broad match only works with conversion-based Smart Bidding; otherwise it is changed to phrase.</p>
          <FormError message={error?.data?.message} />
        </div>
      )}
      {r.changed?.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-gray-600">
          {r.changed.map((c, i) => (
            <li key={i}>
              &ldquo;{c.text}&rdquo;: {c.notes.join(' ')}
            </li>
          ))}
        </ul>
      )}
      {r.warnings?.length > 0 && (
        <ul className="mt-2 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-amber-700">
          {r.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      {r.dropped?.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer font-medium text-gray-600">Removed, and why ({r.dropped.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {r.dropped.map((d, i) => (
              <li key={i} className="rounded-lg bg-white p-2">
                <span className="font-medium text-ink-900 line-through">{d.text}</span>
                <span className="block text-gray-500">{d.reasons.join(' ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const CREATABLE_GOAL_TYPES = ['PURCHASE', 'LEAD', 'SIGN_UP', 'ADD_TO_CART'];

// The tag a website conversion needs. Google: the global site tag goes on EVERY page of the site; the event snippet goes on the page
// that means the conversion happened. Until it is live the action records nothing - and a campaign pointed at it has nothing to learn from.
function TagInstructions({ snippets, where, name }) {
  const [copied, setCopied] = useState('');
  const pageLoad = snippets?.find((s) => s.type === 'WEBPAGE');
  const onClick = snippets?.find((s) => s.type === 'WEBPAGE_ONCLICK');
  const copy = async (key, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    } catch (e) {
      /* clipboard unavailable - the text is selectable */
    }
  };
  if (!pageLoad && !onClick) {
    return <p className="mt-2 text-xs text-gray-500">No website tag is available for &ldquo;{name}&rdquo; - it may be imported or managed elsewhere. Open it in Google Ads (Goals → Conversions) for its setup.</p>;
  }
  const block = (key, label, text) => (
    <div className="mt-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-gray-600">{label}</span>
        <button type="button" className="text-[11px] text-primary-600" onClick={() => copy(key, text)}>
          {copied === key ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-white p-2 text-[11px] text-gray-700">{text}</pre>
    </div>
  );
  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-white p-2 text-xs text-gray-600">
      <p className="font-medium text-ink-900">Install the tag for &ldquo;{name}&rdquo;</p>
      <ol className="mt-1 list-decimal pl-4">
        <li>Put the <b>global site tag</b> on <b>every page</b> of your website (inside &lt;head&gt;).</li>
        <li>Put the <b>event snippet</b> on {where || 'the page that means the conversion happened'}, below the global tag.</li>
        <li>Until it&apos;s live this action records nothing, and a campaign aimed at it has nothing to learn from.</li>
      </ol>
      {pageLoad?.globalSiteTag && block('global', 'Global site tag', pageLoad.globalSiteTag)}
      {pageLoad?.eventSnippet && block('event', 'Event snippet (fires when that page loads)', pageLoad.eventSnippet)}
      {onClick?.eventSnippet && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] text-gray-500">Click-triggered version (for a button or link instead of a page load)</summary>
          {block('onclick', 'Event snippet (call it from a click handler)', onClick.eventSnippet)}
        </details>
      )}
    </div>
  );
}

// Creates a website conversion action in the person's Google Ads account. This changes their ACCOUNT (not just this draft), so it
// is explicit: it says exactly what will be created, defaults to a SECONDARY action (so it can't start steering their other campaigns),
// and needs a confirmation tick. The tag to install is shown straight away.
function CreateConversionAction({ organizationId, adAccountId, goalType, onCreated, onRecheck }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [makePrimary, setMakePrimary] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState(null);
  const [create, { isLoading, error }] = useCreateGoogleConversionActionMutation();
  const label = CONVERSION_GOAL_LABELS[goalType];
  const handleCreate = async () => {
    const res = await create({
      organizationId,
      adAccountId: Number(adAccountId),
      goalType,
      name: name.trim() || undefined,
      defaultValue: value ? Number(value) : undefined,
      makePrimary,
      confirm: true,
    });
    if (res.data) {
      setResult(res.data);
      onCreated(res.data.action.id);
    }
  };
  return (
    <div className="mt-3">
      {!open && !result && (
        <button type="button" className="text-xs font-medium text-primary-600" onClick={() => setOpen(true)}>
          + Create a new {label} conversion action
        </button>
      )}
      {open && !result && (
        <div className="rounded-lg border border-gray-200 bg-white p-3 text-xs">
          <p className="font-medium text-ink-900">Create a {label} conversion action in your Google Ads account</p>
          <p className="mt-1 text-gray-500">A website conversion: Google gives you a tag to put on your site, and it starts counting once the tag is live.</p>
          <label className="mt-2 block text-gray-600">
            Name (optional)
            <input className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder={`AI Marketing - ${label}`} />
          </label>
          <label className="mt-2 block text-gray-600">
            Typical value of one conversion (optional){goalType === 'PURCHASE' ? ' - used only when an order doesn\'t report its own amount' : ''}
            <input className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" type="number" min="0" step="any" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 25" />
          </label>
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-gray-600">
            <input type="checkbox" className="mt-0.5" checked={makePrimary} onChange={(e) => setMakePrimary(e.target.checked)} />
            <span>
              Make it a <b>primary</b> action for the whole account. Leave this off unless you want your <i>other</i> campaigns that use account-level goals to start
              optimizing for it too. Off, it affects only the campaign that chooses it.
            </span>
          </label>
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-ink-900">
            <input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            <span>I confirm: create this conversion action in my Google Ads account.</span>
          </label>
          <FormError message={error?.data?.message} />
          <div className="mt-3 flex gap-2">
            <Button type="button" isLoading={isLoading} disabled={!confirm} onClick={handleCreate}>
              Create conversion action
            </Button>
            <button type="button" className="text-xs text-gray-500" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {result && (
        <div className="rounded-lg border border-emerald-200 bg-white p-3 text-xs">
          <p className="font-medium text-emerald-700">
            {result.created ? 'Created' : 'Already in your account'}: &ldquo;{result.action.name}&rdquo;
          </p>
          {result.created && !result.action.primary && !result.primaryUpdateFailed && (
            <p className="mt-1 text-gray-600">It&apos;s a secondary action, so it won&apos;t steer any of your other campaigns - only campaigns that choose it.</p>
          )}
          {result.primaryUpdateFailed && (
            <p className="mt-1 text-amber-700">
              It was created, but Google wouldn&apos;t mark it secondary ({result.primaryUpdateFailed}). It is currently a primary action, so it may also steer your other campaigns once it
              records conversions - change it in Google Ads (Goals → Conversions) if you don&apos;t want that.
            </p>
          )}
          <TagInstructions snippets={result.snippets} where={result.where} name={result.action.name} />
          <button type="button" className="mt-2 text-xs font-medium text-primary-600" onClick={onRecheck}>
            I&apos;ve installed the tag - check for conversions
          </button>
        </div>
      )}
    </div>
  );
}

// Shows the install tag for an action that has recorded nothing yet.
function ShowTagButton({ organizationId, adAccountId, action }) {
  const [load, { data, isFetching, error }] = useLazyGetGoogleConversionActionTagQuery();
  const [shown, setShown] = useState(false);
  return (
    <>
      <button
        type="button"
        className="mt-1 block text-[11px] font-medium text-primary-600"
        onClick={() => {
          setShown(true);
          load({ organizationId, adAccountId: Number(adAccountId), actionId: action.id });
        }}
      >
        {shown ? 'Refresh tag' : 'Show install tag'}
      </button>
      {shown && isFetching && <span className="mt-1 block text-[11px] text-gray-500">Loading…</span>}
      {shown && error && <FormError message={error?.data?.message} />}
      {shown && data && <TagInstructions snippets={data.snippets} where={data.where} name={action.name} />}
    </>
  );
}

// Which conversion this campaign should chase. By default a Google campaign optimizes toward EVERY conversion the account counts
// (page views, an old test action, a newsletter sign-up...), not the outcome the business actually wants. The person picks the kind
// of conversion, sees the account's real matching actions (with their real 30-day volume), is offered a recommendation, and must
// confirm - nothing is applied silently.
function ConversionSetupSection({ organizationId, adAccountId, goalType, onGoalType, view, loading, error, onRetry, chosenId, onChoose, onCreated, confirmed, onConfirm }) {
  const chosen = view?.candidates?.find((a) => a.id === chosenId);
  const rec = view?.recommendation;
  const recommended = rec?.recommendedId ? view.candidates.find((a) => a.id === rec.recommendedId) : null;
  return (
    <div className="w-full max-w-md rounded-xl bg-gray-50 p-3">
      <p className="text-sm font-medium text-ink-900">Conversion setup</p>
      <p className="mt-1 text-xs text-gray-500">
        Unless told otherwise, a Google campaign optimizes toward <b>every</b> conversion the account counts - not just the one you care about.
        Choose the one this campaign should chase, and it will optimize only for that.
      </p>
      <div className="mt-3">
        <SelectField
          id="googleConversionGoalType"
          label="Which conversion goal?"
          options={Object.keys(CONVERSION_GOAL_TYPES)}
          value={Object.keys(CONVERSION_GOAL_TYPES).find((label) => CONVERSION_GOAL_TYPES[label] === goalType)}
          onChange={(e) => onGoalType(CONVERSION_GOAL_TYPES[e.target.value])}
          required
        />
      </div>
      {goalType && loading && <p className="mt-2 text-xs text-gray-500">Reading this account&apos;s conversion actions…</p>}
      {goalType && !loading && error && (
        <div className="mt-2">
          <FormError message={error?.data?.message || "Couldn't read this account's conversion actions."} />
          <button type="button" className="text-xs font-medium text-primary-600" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
      {view?.crossAccount && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
          This Google Ads account uses conversion tracking managed in another (manager) account. Campaign conversion goals have to be set there,
          which this app can&apos;t do yet - set this campaign&apos;s goals in Google Ads, or use an account that manages its own conversions.
        </p>
      )}
      {view && !view.crossAccount && (
        <>
          {view.warnings?.map((w, i) => (
            <p key={i} className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
              {w}
            </p>
          ))}
          {view.candidates.length === 0 ? (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
              This account has no enabled <b>{CONVERSION_GOAL_LABELS[goalType]}</b> conversion action. A conversion action is how Google counts the result you want
              {goalType === 'PURCHASE' ? ' (a completed purchase on your website or app)' : ''} - without one, Google has nothing to optimise toward and cannot report results.
              Set one up in Google Ads (Goals → Conversions), use &ldquo;Create a new {CONVERSION_GOAL_LABELS[goalType]} conversion action&rdquo; below, or
              choose &ldquo;Other&rdquo; to pick from every action in the account.
            </p>
          ) : (
            <>
              {recommended && (
                <p className="mt-2 rounded-lg bg-primary-50 p-2 text-xs text-primary-700">
                  Recommended: <b>{recommended.name}</b> <span className="opacity-70">({rec.source === 'ai' ? 'AI pick' : 'best match by volume and type'})</span> - {rec.reasoning}
                </p>
              )}
              <ul className="mt-2 flex flex-col gap-2">
                {view.candidates.map((a) => (
                  <li key={a.id} className={`rounded-lg border p-2 text-xs ${chosenId === a.id ? 'border-primary-600 bg-white' : 'border-gray-200 bg-white'}`}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="googleConversionAction" className="mt-0.5" checked={chosenId === a.id} onChange={() => onChoose(a.id)} />
                      <span className="flex-1">
                        <span className="font-medium text-ink-900">{a.name}</span>
                        <span className="ml-2 text-gray-500">
                          {String(a.category).toLowerCase().replace(/_/g, ' ')} · {a.primary ? 'primary' : 'secondary'} · {a.conversions30} conversions in 30 days
                          {a.value30 > 0 && ` · value ${a.value30}`}
                        </span>
                        {a.warnings?.map((w, i) => (
                          <span key={i} className="mt-1 block text-amber-700">
                            This action {w}.
                          </span>
                        ))}
                        {a.conversions30 === 0 && <ShowTagButton organizationId={organizationId} adAccountId={adAccountId} action={a} />}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {chosen && (
                <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-ink-900">
                  <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} />
                  <span>
                    I confirm this campaign should optimize <b>only</b> toward &ldquo;{chosen.name}&rdquo; - not the account&apos;s other conversion goals.
                  </span>
                </label>
              )}
            </>
          )}
          {CREATABLE_GOAL_TYPES.includes(goalType) && (
            <CreateConversionAction organizationId={organizationId} adAccountId={adAccountId} goalType={goalType} onCreated={onCreated} onRecheck={onRetry} />
          )}
          {goalType && !CREATABLE_GOAL_TYPES.includes(goalType) && view.candidates.length === 0 && (
            <p className="mt-2 text-[11px] text-gray-500">
              {CONVERSION_GOAL_LABELS[goalType]} conversions can&apos;t be created from here (they aren&apos;t a page on your website). Set one up in Google Ads, then come back.
            </p>
          )}
          {view.others?.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-gray-500">Other conversion actions in this account ({view.others.length})</summary>
              <ul className="mt-1 text-[11px] text-gray-500">
                {view.others.map((a) => (
                  <li key={a.id}>
                    {a.name} - {String(a.category).toLowerCase().replace(/_/g, ' ')}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-gray-400">These don&apos;t match the goal you chose. Pick &ldquo;Other&rdquo; as the goal to choose one of them.</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}

// The conversion goal on a draft: what the campaign will (or does) optimize toward, and whether Google really has it set.
function ConversionGoalPanel({ draft, organizationId }) {
  const [retry, { isLoading, error }] = useRetryGoogleConversionGoalMutation();
  const setup = draft.conversionSetup;
  if (!setup?.actions?.length) return null;
  const names = setup.actions.map((a) => `"${a.name}"`).join(', ');
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        Conversion goal: {CONVERSION_GOAL_LABELS[setup.goalType] || setup.goalType} · {names}
      </p>
      {setup.status === 'pending' && (
        <p className="mt-1 text-gray-600">Applied when you approve: this campaign will optimize only toward {names}, not the account&apos;s other conversion goals.</p>
      )}
      {setup.status === 'configured' && (
        <p className="mt-1 text-emerald-700">
          Set in Google Ads: this campaign optimizes only toward {names}
          {setup.verified === true ? ' (read back from Google and confirmed).' : '.'}
        </p>
      )}
      {setup.status === 'failed' && (
        <div className="mt-1 rounded-lg bg-amber-50 p-2 text-amber-700">
          <p>The campaign was created, but its conversion goal could not be set: {setup.error}</p>
          <p className="mt-1 font-medium">Don&apos;t enable this campaign yet - it would optimize toward the account&apos;s default conversion goals instead.</p>
          {['approved', 'approved_needs_attention'].includes(draft.status) && (
            <div className="mt-2">
              <Button type="button" isLoading={isLoading} onClick={() => retry({ organizationId, draftId: draft.id })}>
                Retry setting the conversion goal
              </Button>
              <FormError message={error?.data?.message} />
            </div>
          )}
        </div>
      )}
      {setup.warnings?.length > 0 && (
        <ul className="mt-2 list-disc rounded-lg bg-amber-50 p-2 pl-6 text-amber-700">
          {setup.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// A grid of this workspace's own creatives to choose from. Nothing is pre-selected on a form: a person
// picks the images that represent their business, they are not silently chosen for them.
// A short list, next to a disabled button, of what is still missing. Nothing is shown once everything is in place.
function MissingNote({ items }) {
  if (!items || items.length === 0) return null;
  return (
    <p role="status" data-missing-list className="text-xs text-amber-700">
      To continue, you still need: {items.join('; ')}.
    </p>
  );
}

// Make the two image sizes Performance Max needs (landscape 16:9 and square 1:1) with AI, from a product's photos or a photo of your own, and choose them straight away.
// Each can be made again if it is not right. This uses Creative Studio's own endpoints, so the pictures also appear in the Library.
function GoogleImageMaker({ organizationId, goal, products, onUse, onRefresh }) {
  const [generateCreative, { isLoading: making }] = useGenerateCreativeMutation();
  const [regenerateCreative] = useRegenerateCreativeMutation();
  const [source, setSource] = useState('product');
  const [productName, setProductName] = useState('');
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [made, setMade] = useState({ landscape: null, square: null });
  const [remaking, setRemaking] = useState('');
  const [error, setError] = useState('');
  const withPhotos = (products || []).filter((p) => Array.isArray(p.images) && p.images.length > 0);
  const ready = source === 'product' ? !!productName : files.length > 0;
  const SIZES = [['landscape', '16:9', 'Landscape'], ['square', '1:1', 'Square']];

  const make = async () => {
    setError('');
    const prompt = (note.trim() || `An ad image for the campaign goal: ${goal || productName || 'my business'}.`).slice(0, 1000);
    const next = { landscape: null, square: null };
    const failed = [];
    for (const [kind, ratio, label] of SIZES) {
      const formData = new FormData();
      formData.append('creativeType', 'ad_creative');
      formData.append('prompt', prompt);
      formData.append('aspectRatio', ratio);
      formData.append('candidates', '1');
      formData.append('includeLogo', 'true');
      if (source === 'product') formData.append('productName', productName);
      else files.forEach((f) => formData.append('referenceImages', f));
      try {
        const res = await generateCreative({ organizationId, formData }).unwrap();
        const c = (res?.creatives || []).find((x) => x.status === 'completed' && x.imageUrl);
        if (c) { next[kind] = { id: c.id, imageUrl: c.imageUrl }; onUse(kind, c.id); } else failed.push(`${label}: the picture could not be made this time`);
      } catch (err) {
        failed.push(`${label}: ${err?.data?.message || 'the picture could not be made this time'}`);
        if (err?.status === 402 || err?.data?.code === 'INSUFFICIENT_CREDITS') break; // no point trying the next size
      }
    }
    setMade((m) => ({ landscape: next.landscape || m.landscape, square: next.square || m.square }));
    if (failed.length) setError(`${failed.join('. ')}. Nothing is charged for a picture that was not made - try again.`);
    onRefresh();
  };

  const makeAnother = async (kind) => {
    setError('');
    setRemaking(kind);
    try {
      const res = await regenerateCreative({ organizationId, creativeId: made[kind].id }).unwrap();
      const c = res?.creative;
      if (c && c.status === 'completed' && c.imageUrl) setMade((m) => ({ ...m, [kind]: { id: c.id, imageUrl: c.imageUrl } }));
      else setError('That picture could not be made again this time. The one you had is unchanged - try again.');
    } catch (err) {
      setError(err?.data?.message || 'That picture could not be made again this time. The one you had is unchanged - try again.');
    } finally {
      setRemaking('');
      onRefresh();
    }
  };

  return (
    <div data-image-maker className="mt-3 rounded-xl bg-gray-50 p-3">
      <p className="text-sm font-medium text-ink-900">Make new images with AI</p>
      <p className="text-xs text-gray-500">Makes the two sizes Performance Max needs, landscape and square, from a product&apos;s photos or a photo of your own. They are chosen for you, and you can make either one again.</p>
      <div className="mt-2 flex gap-4 text-sm text-ink-900">
        <label className="flex items-center gap-1"><input type="radio" name="gImageSource" checked={source === 'product'} onChange={() => setSource('product')} /> From a product</label>
        <label className="flex items-center gap-1"><input type="radio" name="gImageSource" checked={source === 'upload'} onChange={() => setSource('upload')} /> From my own photo</label>
      </div>
      {source === 'product' ? (
        withPhotos.length === 0 ? (
          <p className="mt-2 text-xs text-amber-700">None of your products has photos yet. Add product photos, or upload a photo of your own.</p>
        ) : (
          <select id="gImageProduct" aria-label="Product to make images from" className="mt-2 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" value={productName} onChange={(e) => setProductName(e.target.value)}>
            <option value="">Select a product…</option>
            {withPhotos.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
          </select>
        )
      ) : (
        <div className="mt-2">
          <input id="gImageFiles" type="file" accept="image/png,image/jpeg,image/webp" multiple aria-label="Your photo" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 3))} className="text-xs" />
          {files.length > 0 && <p className="mt-1 text-xs text-gray-500">{files.map((f) => f.name).join(', ')}</p>}
        </div>
      )}
      <textarea id="gImageNote" aria-label="What the images should show" className="mt-2 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the images show? (optional - the campaign goal is used if you leave this blank)" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" isLoading={making} disabled={!ready || making} onClick={make} data-make-images>Make landscape and square images</Button>
        <CreditCost action="creative_generate" units={2} />
      </div>
      {!ready && <p className="mt-1 text-xs text-gray-500">{source === 'product' ? 'Choose a product to start.' : 'Choose a photo to start.'}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-danger-500">{error}</p>}
      {(made.landscape || made.square) && (
        <div className="mt-3 flex flex-wrap gap-4">
          {SIZES.map(([kind, , label]) => made[kind] && (
            <div key={kind} data-made-image={kind} className="text-xs text-gray-500">
              <img src={made[kind].imageUrl} alt={`${label} image`} className={`rounded-lg object-cover ${kind === 'landscape' ? 'h-20 w-36' : 'h-20 w-20'}`} />
              <p className="mt-1">{label} - chosen</p>
              <button type="button" data-make-another={kind} disabled={!!remaking} onClick={() => makeAnother(kind)} className="text-primary-600 hover:underline disabled:opacity-50">
                {remaking === kind ? 'Making…' : 'Make another'}
              </button>
              <CreditCost action="creative_regenerate" className="ml-1" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ImageChoiceGrid({ label, options, selected, onToggle, max = 5 }) {
  return (
    <div className="mt-2">
      <p className="text-xs font-medium text-gray-500">
        {label} - {selected.length}/{max} chosen
      </p>
      {options.length === 0 ? (
        <p className="mt-1 text-xs text-danger-500">None yet - make some with AI below, or create one in Creative Studio.</p>
      ) : (
        <div className="mt-1 flex flex-wrap gap-2">
          {options.map((c) => {
            const on = selected.includes(c.id);
            return (
              <button
                type="button"
                key={c.id}
                onClick={() => onToggle(c.id)}
                aria-pressed={on}
                className={`overflow-hidden rounded-lg border-2 ${on ? 'border-primary-600' : 'border-transparent opacity-70 hover:opacity-100'}`}
              >
                <img src={c.imageUrl} alt="" className="h-16 w-16 object-cover" />
              </button>
            );
          })}
        </div>
      )}
      {options.length > 0 && (
        <button type="button" className="mt-1 text-xs text-primary-600" onClick={() => options.slice(0, 3).forEach((c) => !selected.includes(c.id) && onToggle(c.id))}>
          Choose the newest 3
        </button>
      )}
    </div>
  );
}

// Editing a Performance Max draft before it is approved: images, copy, search themes. Every save is
// re-checked against Google's real limits by the server, so a rejected edit explains exactly why.
// Google switches several automations ON by default for Performance Max: writing text, generating video, and editing images. Left alone, ads go out with
// content nobody here reviewed. They are OFF unless you turn them on, and the platform reads the result back from Google.
const AUTOMATION_OPTIONS = [
  ['textAssetAutomation', 'Let Google write headlines and descriptions', "Google creates extra text from your landing page and assets. You won't have reviewed those lines."],
  ['enhancedVideoGeneration', 'Let Google generate videos', 'Google makes videos from your images and other assets if you add none (or to adapt the ones you add).'],
  ['imageEnhancement', 'Let Google edit and enhance my images', 'Google may crop, restyle or otherwise alter the images you chose.'],
];

// An asset group's audience signals: the account's EXISTING audiences (remarketing and customer-match lists, built in Google Ads). They are hints to Google about
// who is most likely to convert - not targeting.
function AudiencePicker({ organizationId, adAccountId, selected, onChange }) {
  const { data, isFetching, error } = useGetGoogleAudiencesQuery({ organizationId, adAccountId }, { skip: !organizationId || !adAccountId });
  const list = data?.audiences || [];
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : selected.length >= 10 ? selected : [...selected, id]);
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-gray-500">Audience signals (optional) - hints to Google about who is most likely to convert, not targeting</p>
      {!adAccountId && <p className="mt-1 text-xs text-gray-400">Choose an ad account to see its audiences.</p>}
      {isFetching && <p className="mt-1 text-xs text-gray-500">Reading this account&apos;s audiences…</p>}
      <FormError message={error?.data?.message} />
      {adAccountId && !isFetching && !error && list.length === 0 && (
        <p className="mt-1 text-xs text-gray-500">
          This account has no reusable audiences yet. Audiences (for example a customer list or website visitors) are created in Google Ads; once they exist they appear here. Search themes below are
          the other kind of signal.
        </p>
      )}
      <ul className="mt-1 flex flex-col gap-1">
        {list.map((a) => (
          <li key={a.id}>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-ink-900">
              <input type="checkbox" className="mt-0.5" checked={selected.includes(a.id)} onChange={() => toggle(a.id)} />
              <span>
                <b>{a.name}</b>
                {a.description && <span className="block text-gray-500">{a.description}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Pasted YouTube links: checked against YouTube so a mistyped, deleted or private video is caught before anything is generated.
function VideoField({ organizationId, value, onChange }) {
  const [check, { data, isLoading, error }] = useCheckGoogleYoutubeVideosMutation();
  const lines = value.split('\n').map((l) => l.trim()).filter(Boolean);
  const mark = { ok: 'text-emerald-600', not_found: 'text-danger-600', unverified: 'text-amber-700' };
  return (
    <div className="mt-3">
      <label className="block text-xs font-medium text-gray-500">
        YouTube videos (optional, up to 5) - one link per line. They must be public or unlisted on YouTube and longer than 10 seconds.
        <textarea className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900" rows={2} value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
      </label>
      <p className="text-[11px] text-gray-400">With no video, Google may generate one from your other assets - unless you leave that switched off below.</p>
      {lines.length > 0 && (
        <button type="button" className="mt-1 text-xs font-medium text-primary-600" disabled={isLoading} onClick={() => check({ organizationId, videos: lines })}>
          {isLoading ? 'Checking…' : 'Check these videos'}
        </button>
      )}
      <FormError message={error?.data?.message} />
      {data && (
        <ul className="mt-1 text-xs">
          {data.videos.map((v) => (
            <li key={v.id} className={mark[v.status]}>
              {v.id}: {v.status === 'ok' ? `found - ${v.title || 'public video'}` : v.note}
            </li>
          ))}
          {data.rejected.map((r, i) => (
            <li key={i} className="text-danger-600">
              &ldquo;{r.input}&rdquo;: {r.reason}
            </li>
          ))}
          <li className="text-gray-400">{data.requirement}</li>
        </ul>
      )}
    </div>
  );
}

// What Google is and isn't allowed to generate for this campaign, and whether Google really holds it.
function PmaxAutomationPanel({ draft, organizationId }) {
  const [retry, { isLoading, error }] = useRetryGoogleAssetAutomationMutation();
  if (draft.advertisingChannelType !== 'PERFORMANCE_MAX') return null;
  const a = draft.assetAutomation;
  const choice = a?.choice || { textAssetAutomation: false, enhancedVideoGeneration: false, imageEnhancement: false };
  const onOff = (v) => (v ? 'on' : 'off');
  return (
    <div className="mb-3 rounded-lg bg-gray-50 p-3 text-xs">
      <p className="font-medium text-ink-900">
        Google-generated content: text {onOff(choice.textAssetAutomation)} · video {onOff(choice.enhancedVideoGeneration)} · image editing {onOff(choice.imageEnhancement)}
      </p>
      <p className="mt-1 text-gray-500">
        Google switches these ON by default for Performance Max. They are off here unless you allowed them, so nothing is written, generated or edited that you did not review. Text Google writes
        for pages it picks follows the &ldquo;send traffic to other pages&rdquo; choice
        {draft.urlExpansionOptOut ? ' (off).' : ' (on - so that text is on too).'}
      </p>
      {a?.status === 'pending' && <p className="mt-1 text-gray-500">Sent with the campaign and read back from Google when you approve.</p>}
      {a?.status === 'configured' && <p className="mt-1 text-emerald-700">Read back from Google and confirmed{a.corrected ? ' (Google had to be corrected)' : ''}.</p>}
      {a?.status === 'failed' && (
        <div className="mt-2 rounded-lg bg-amber-50 p-2 text-amber-700">
          <p>The campaign was created, but these settings could not be confirmed: {a.error}</p>
          <p className="mt-1 font-medium">Don&apos;t enable this campaign yet - Google may generate content for it that you never reviewed.</p>
          {['approved', 'approved_needs_attention'].includes(draft.status) && (
            <div className="mt-2">
              <Button type="button" isLoading={isLoading} onClick={() => retry({ organizationId, draftId: draft.id })}>
                Check and fix these settings
              </Button>
              <FormError message={error?.data?.message} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// One Google Search ad's landing page. Changing it affects only this ad group's ad.
function GoogleAdLink({ ad, organizationId, editable, website, products, reason }) {
  const [save, { isLoading, error }] = useUpdateGoogleAdFinalUrlMutation();
  return (
    <>
      <AdLinkEditor
        testId={`google-${ad.id}`} current={ad.finalUrl} fallback={website} editable={editable} saving={isLoading} products={products}
        error={error?.data?.error?.message || error?.data?.message} resetLabel="Use my business website"
        onSave={(link) => save({ organizationId, adId: ad.id, finalUrl: link })}
      />
      {reason && <p className="mt-0.5 text-[11px] text-gray-400">{reason}</p>}
    </>
  );
}

// A Performance Max asset group's landing page, saved through the same edit as its text and pictures.
function PmaxAssetLink({ group, organizationId, editable, website, products }) {
  const [save, { isLoading, error }] = useUpdateGoogleAssetGroupMutation();
  return (
    <AdLinkEditor
      testId={`pmax-${group.id}`} current={group.finalUrl} fallback={website} editable={editable} saving={isLoading} products={products}
      error={error?.data?.error?.message || error?.data?.message} resetLabel="Use my business website"
      onSave={(link) => save({ organizationId, assetGroupId: group.id, finalUrl: link })}
    />
  );
}

function PmaxAssetEditor({ group, organizationId, adAccountId, onDone }) {
  const { data } = useGetEligibleGoogleCreativesQuery(organizationId, { skip: !organizationId });
  const [save, { isLoading, error }] = useUpdateGoogleAssetGroupMutation();
  const [landscape, setLandscape] = useState(group.landscapeCreativeIds || []);
  const [square, setSquare] = useState(group.squareCreativeIds || []);
  const [headlines, setHeadlines] = useState((group.headlines || []).join('\n'));
  const [longHeadlines, setLongHeadlines] = useState((group.longHeadlines || []).join('\n'));
  const [descriptions, setDescriptions] = useState((group.descriptions || []).join('\n'));
  const [themes, setThemes] = useState((group.searchThemes || []).join('\n'));
  const [videos, setVideos] = useState((group.youtubeVideos || []).map((v) => `https://www.youtube.com/watch?v=${v.id}`).join('\n'));
  const [audienceIds, setAudienceIds] = useState((group.audienceSignals || []).map((a) => a.id));
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  const toggle = (setter) => (id) => setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 5 ? prev : [...prev, id]));
  const handleSave = async () => {
    const result = await save({
      organizationId,
      assetGroupId: group.id,
      landscapeCreativeIds: landscape,
      squareCreativeIds: square,
      headlines: lines(headlines),
      longHeadlines: lines(longHeadlines),
      descriptions: lines(descriptions),
      searchThemes: lines(themes),
      youtubeVideos: lines(videos),
      audienceSignalIds: audienceIds,
    });
    if (result.data) onDone();
  };
  const area = 'mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900';
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <ImageChoiceGrid label="Landscape images (16:9, cropped to 1.91:1)" options={data?.landscape || []} selected={landscape} onToggle={toggle(setLandscape)} />
      <ImageChoiceGrid label="Square images (1:1)" options={data?.square || []} selected={square} onToggle={toggle(setSquare)} />
      <label className="mt-3 block text-xs font-medium text-gray-500">
        Headlines - one per line (3 to 15, each 30 characters or fewer, at least one 15 or fewer)
        <textarea className={area} rows={4} value={headlines} onChange={(e) => setHeadlines(e.target.value)} />
      </label>
      <label className="mt-2 block text-xs font-medium text-gray-500">
        Long headlines - one per line (1 to 5, each 90 characters or fewer)
        <textarea className={area} rows={2} value={longHeadlines} onChange={(e) => setLongHeadlines(e.target.value)} />
      </label>
      <label className="mt-2 block text-xs font-medium text-gray-500">
        Descriptions - one per line (2 to 5, each 90 characters or fewer, at least one 60 or fewer)
        <textarea className={area} rows={3} value={descriptions} onChange={(e) => setDescriptions(e.target.value)} />
      </label>
      <label className="mt-2 block text-xs font-medium text-gray-500">
        Search themes - one per line (hints about likely buyers, not targeting)
        <textarea className={area} rows={3} value={themes} onChange={(e) => setThemes(e.target.value)} />
      </label>
      <VideoField organizationId={organizationId} value={videos} onChange={setVideos} />
      <AudiencePicker organizationId={organizationId} adAccountId={adAccountId} selected={audienceIds} onChange={setAudienceIds} />
      <FormError message={error?.data?.message} />
      <div className="mt-2 flex gap-2">
        <Button type="button" isLoading={isLoading} disabled={landscape.length === 0 || square.length === 0} onClick={handleSave}>
          Save changes
        </Button>
        <button type="button" className="text-xs text-gray-500" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function PmaxAssetGroupExtras({ draft, group, organizationId }) {
  const [editing, setEditing] = useState(false);
  const editable = draft.status === 'draft';
  const themes = group.searchThemes || [];
  const signals = group.signalsStatus;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {editable && group.imagesAutoSelected && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
          Nobody chose these images, so the best-fitting ones that passed their quality checks (or that you approved) were used. Check them, or choose your own with Edit assets.
        </p>
      )}
      {themes.length > 0 && <p className="text-xs text-gray-500">Search themes (hints to Google, not targeting): {themes.join(', ')}</p>}
      {(group.audienceSignals || []).length > 0 && (
        <p className="text-xs text-gray-500">Audience signals (hints to Google, not targeting): {group.audienceSignals.map((a) => a.name).join(', ')}</p>
      )}
      {(group.youtubeVideos || []).length > 0 && (
        <ul className="text-xs text-gray-500">
          {group.youtubeVideos.map((v) => (
            <li key={v.id}>
              Video: {v.title || v.id}
              {v.status === 'unverified' ? ` - ${v.note}` : ''}
            </li>
          ))}
        </ul>
      )}
      {signals?.audiences && (
        <div className={`text-xs ${signals.audiences.message ? 'text-amber-700' : 'text-emerald-600'}`}>
          <p>{signals.audiences.message || `All ${signals.audiences.applied} audiences were accepted by Google.`}</p>
          {signals.audiences.failed?.map((f, i) => (
            <p key={i}>
              Not accepted: {f.name ? `"${f.name}" - ` : ''}
              {f.reason}
            </p>
          ))}
        </div>
      )}
      {signals && (
        <div className={`text-xs ${signals.message ? 'text-amber-700' : 'text-emerald-600'}`}>
          <p>{signals.message || `All ${signals.applied} search themes were accepted by Google.`}</p>
          {signals.failed?.map((f, i) => (
            <p key={i}>
              Not accepted: {f.text ? `"${f.text}" - ` : ''}
              {f.reason}
            </p>
          ))}
        </div>
      )}
      {editable &&
        (editing ? (
          <PmaxAssetEditor group={group} organizationId={organizationId} adAccountId={draft.adAccountId} onDone={() => setEditing(false)} />
        ) : (
          <button type="button" className="w-fit text-xs font-medium text-primary-600" onClick={() => setEditing(true)}>
            Edit assets
          </button>
        ))}
    </div>
  );
}

function GoogleDraftCard({ draft, organizationId }) {
  const [reject, { isLoading: rejecting }] = useRejectGoogleCampaignDraftMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveGoogleCampaignDraftMutation();
  const [rebuild, { isLoading: rebuilding, error: rebuildError }] = useRebuildRemovedGoogleCampaignPartsMutation();
  const [rebuildPreview, setRebuildPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const review = useCampaignReview('google', organizationId, draft);
  // The business website is one setting (Business details and Brand Setup always agree), so either one will do; the other covers a business that has only filled in one.
  const orgData = useGetOrganizationQuery(organizationId, { skip: !organizationId }).data?.organization;
  const website = useGetBrandProfileQuery(organizationId, { skip: !organizationId }).data?.brandProfile?.website || orgData?.website || null;
  const canChangeLinks = orgData?.role !== 'viewer';
  const products = useGetProductsQuery(organizationId, { skip: !organizationId }).data?.products;
  const removedOnGoogle = draft.status === 'draft' && /removed on Google/i.test(draft.errorMessage || '');
  const showRebuild = async () => {
    const r = await rebuild({ organizationId, draftId: draft.id, confirm: false });
    if (!r.error) setRebuildPreview(r.data?.data || r.data);
  };
  const confirmRebuild = async () => {
    const r = await rebuild({ organizationId, draftId: draft.id, confirm: true });
    if (!r.error) setRebuildPreview(null);
  };

  const LANGUAGE_NAMES = { en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian' };

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <ProvenanceNotice organizationId={organizationId} targetType="google_campaign_draft" targetId={draft.id} />
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{draft.name}</p>
          <p className="text-xs text-gray-400">
            {draft.advertisingChannelType === 'PERFORMANCE_MAX' ? 'Performance Max' : 'Search'} · {draft.dailyBudget} {draft.currency}/day · {draft.adAccount?.name} · runs until {draft.endDate}
            {draft.language && draft.language !== 'en' && <> · {LANGUAGE_NAMES[draft.language] || draft.language}</>}
            {draft.containsEuPoliticalAdvertising === true && <> · declared: EU political advertising</>}
            {draft.advertisingChannelType === 'PERFORMANCE_MAX' && <> · {draft.urlExpansionOptOut ? 'ads go only to the landing page' : 'Google may use other pages'}</>}
            {draft.bidding?.strategy ? (
              <> · bids: {BIDDING_LABELS[draft.bidding.strategy]}</>
            ) : (
              draft.advertisingChannelType === 'PERFORMANCE_MAX' && <> · bids for {draft.biddingFocus === 'CONVERSION_VALUE' ? 'conversion value' : 'conversions'}</>
            )}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${GOOGLE_STATUS_STYLES[draft.status] || STATUS_STYLES.draft}`}>
          {GOOGLE_STATUS_LABELS[draft.status] || draft.status}
        </span>
      </div>
      {draft.attention && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-medium">⚠ {draft.attention.headline}</p>
          <ul className="mt-1 list-disc pl-4">
            {draft.attention.items.map((i) => (<li key={i.key}>{i.title}. {i.consequence}</li>))}
          </ul>
          <p className="mt-1 font-medium">{draft.attention.paused}</p>
        </div>
      )}
      <VersionChips draft={draft} />
      <PlanUse draft={draft} />
      <DecisionRecordPanel organizationId={organizationId} draftId={draft.id} platform="google" />

      {draft.status === 'failed' && (
        <div className="mt-2">
          <FormError message={draft.errorMessage} />
          <p className="mt-2 text-sm text-gray-600">
            {draft.googleCampaignId
              ? 'Part of this campaign was already created on Google. Trying again continues from where it stopped - what exists is kept, and nothing is created twice.'
              : 'Nothing was created on Google before it failed. Trying again starts the creation again.'}
          </p>
          <FormError message={approveError?.data?.message} />
          <Button type="button" isLoading={approving} onClick={() => approve({ organizationId, draftId: draft.id })} className="mt-2 text-sm">
            Try again
          </Button>
        </div>
      )}
      {['approved', 'approved_needs_attention'].includes(draft.status) && draft.googleCampaignId && (
        <Notice message={`Real Google campaign ID: ${draft.googleCampaignId} — created PAUSED. Enable it directly in Google Ads when you're ready to spend.`} />
      )}
      {draft.status === 'draft' && (
        <div className="mt-2 rounded-xl border border-gray-200 p-3">
          <p className="text-sm text-ink-900">
            Budget: <span className="font-medium">{draft.dailyBudget} {draft.currency} per day</span>
            <span className="ml-2 text-xs text-gray-400">set by you.</span>
          </p>
        </div>
      )}

      <BiddingPanel bidding={draft.bidding} currency={draft.currency} />
      <ConversionGoalPanel draft={draft} organizationId={organizationId} />
      <LocationPanel draft={draft} />
      <NegativeKeywordPanel draft={draft} organizationId={organizationId} />
      <KeywordPanel draft={draft} organizationId={organizationId} />
      <AiMaxPanel draft={draft} organizationId={organizationId} />
      <PmaxAutomationPanel draft={draft} organizationId={organizationId} />
      {draft.budgetAdvisory && (
        <p className={`mb-3 rounded-lg p-3 text-xs ${draft.budgetAdvisory.status === 'low' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
          {draft.budgetAdvisory.status === 'low'
            ? `Google recommends a daily budget of at least 3x your cost per conversion. Based on ${draft.budgetAdvisory.basis} (${draft.budgetAdvisory.averageCpa} ${draft.budgetAdvisory.currency} from ${draft.budgetAdvisory.conversionsConsidered} conversions), that is about ${draft.budgetAdvisory.recommendedDailyBudget} ${draft.budgetAdvisory.currency}/day. At ${draft.budgetAdvisory.dailyBudget} ${draft.budgetAdvisory.currency}/day this campaign may ramp up slowly and get fewer conversions. This is a recommendation, not a limit.`
            : `This daily budget meets Google's guidance of at least 3x your cost per conversion (${draft.budgetAdvisory.averageCpa} ${draft.budgetAdvisory.currency} average over the last 30 days).`}
        </p>
      )}
      <SitelinksPanel draft={draft} organizationId={organizationId} canChange={canChangeLinks} />
      <RetailPanel draft={draft} organizationId={organizationId} canChange={canChangeLinks} />
      {(draft.negativeKeywords?.length > 0 || draft.assets?.callouts?.length > 0 || draft.assets?.structuredSnippet) && (
        <div className="mb-3 flex flex-col gap-1 rounded-lg bg-gray-50 p-3 text-xs text-gray-500">
          {draft.assets?.callouts?.length > 0 && <p>Callouts: {draft.assets.callouts.join(', ')}</p>}
          {draft.assets?.structuredSnippet && (
            <p>
              {draft.assets.structuredSnippet.header}: {draft.assets.structuredSnippet.values.join(', ')}
            </p>
          )}
        </div>
      )}

      {draft.assetGroups?.map((group) => (
        <div key={group.id} className="mt-3 rounded-xl bg-gray-50 p-4">
          <p className="text-sm font-medium text-ink-900">{group.name}</p>
          <p className="mt-1 text-xs text-gray-500">Business name: {group.businessName}</p>
          <PmaxAssetLink group={group} organizationId={organizationId} editable={draft.status === 'draft' && canChangeLinks} website={website} products={products} />
          <div className="mt-2 rounded-lg bg-white p-2">
            <p className="text-xs font-medium text-gray-500">Headlines ({group.headlines.length})</p>
            <p className="text-sm text-ink-900">{group.headlines.join(' / ')}</p>
            <p className="mt-1 text-xs font-medium text-gray-500">Long headlines ({group.longHeadlines.length})</p>
            <p className="text-sm text-ink-900">{group.longHeadlines.join(' / ')}</p>
            <p className="mt-1 text-xs font-medium text-gray-500">Descriptions ({group.descriptions.length})</p>
            <p className="text-sm text-gray-700">{group.descriptions.join(' / ')}</p>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {[...(group.landscapeImages || []), ...(group.squareImages || [])].map((img) =>
              img.url ? <img key={img.id} src={img.url} alt="" className="h-14 w-14 rounded-lg object-cover" /> : null
            )}
            {/* logoUrl is a private storage key no <img> can load; the API sends a short-lived signed URL as logoDisplayUrl */}
            {group.logoDisplayUrl && <img src={group.logoDisplayUrl} alt="Logo" className="h-14 w-14 rounded-lg bg-white object-contain p-1" />}
          </div>
          <p className="mt-1 text-xs text-gray-400">
            Landscape images are cropped to 1.91:1 and the logo is padded to a square when sent to Google.
          </p>
          <PmaxAssetGroupExtras draft={draft} group={group} organizationId={organizationId} />
          {group.googleAssetGroupId && <p className="mt-1 text-xs text-emerald-600">Real Google asset group: {group.googleAssetGroupId}</p>}
        </div>
      ))}

      {draft.adGroups?.map((adGroup) => (
        <div key={adGroup.id} className="mt-3 rounded-xl bg-gray-50 p-4">
          <p className="text-sm font-medium text-ink-900">{adGroup.name}</p>
          {adGroup.keywords?.length > 0 && (
            <p className="mt-1 text-xs text-gray-500">
              Keywords: {adGroup.keywords.map((k) => `${k.text} (${k.matchType.toLowerCase()})`).join(', ')}
            </p>
          )}
          {adGroup.audienceKeywords?.length > 0 && (
            <p className="mt-1 text-xs text-gray-500">Audience signals: {adGroup.audienceKeywords.join(', ')}</p>
          )}
          {adGroup.ads?.map((ad) => (
            <div key={ad.id} className="mt-2 rounded-lg bg-white p-3">
              <p className="text-xs font-medium text-gray-500">Headlines</p>
              <p className="text-sm text-ink-900">{ad.headlines.join(' / ')}</p>
              <p className="mt-1 text-xs font-medium text-gray-500">Descriptions</p>
              <p className="text-sm text-gray-700">{ad.descriptions.join(' / ')}</p>
              {ad.path1 && <p className="mt-1 text-xs text-gray-400">Display URL path: /{ad.path1}</p>}
              <GoogleAdLink ad={ad} organizationId={organizationId} editable={draft.status === 'draft' && canChangeLinks} website={website} products={products} reason={adGroup.landingPageReason} />
              {ad.googleAdId && <p className="mt-1 text-xs text-emerald-600">Real Google ad ID: {ad.googleAdId}</p>}
            </div>
          ))}
        </div>
      ))}

      {draft.status === 'draft' && draft.containsEuPoliticalAdvertising == null && (
        <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
          This draft predates Google's required EU political advertising declaration and can't be approved. Reject it and generate a new one.
        </p>
      )}

      {draft.errorMessage && draft.status !== 'failed' && <p className="mt-3 text-xs text-danger-500">{draft.errorMessage}</p>}
      {removedOnGoogle && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          {!rebuildPreview ? (
            <>
              <p>Something this draft created was removed on Google. Nothing is brought back automatically. You can check what was removed and rebuild it from this draft.</p>
              <button type="button" disabled={rebuilding} onClick={showRebuild} className="mt-2 rounded-lg bg-white px-3 py-1.5 font-medium text-amber-800 shadow-sm hover:bg-amber-100 disabled:opacity-50">{rebuilding ? 'Checking…' : 'Check what was removed'}</button>
            </>
          ) : (
            <>
              <p>{rebuildPreview.message}</p>
              {rebuildPreview.needsConfirmation && (
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={rebuilding} onClick={confirmRebuild} className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 disabled:opacity-50">{rebuilding ? 'Preparing…' : 'Yes, rebuild it'}</button>
                  <button type="button" onClick={() => setRebuildPreview(null)} className="rounded-lg px-3 py-1.5 font-medium text-amber-800 hover:bg-amber-100">Cancel</button>
                </div>
              )}
            </>
          )}
          <FormError message={rebuildError?.data?.message} />
        </div>
      )}
      {!confirming && draft.status !== 'failed' && <FormError message={approveError?.data?.message} />}
      {draft.status === 'draft' && <CampaignReviewPanel platform="google" organizationId={organizationId} draft={draft} />}

      {draft.status === 'draft' && !confirming && (
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => reject({ organizationId, draftId: draft.id })}
            disabled={rejecting}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-200"
          >
            Reject
          </button>
          <Button type="button" onClick={() => setConfirming(true)} disabled={draft.containsEuPoliticalAdvertising == null || !review.canApprove} className="text-sm">
            Approve &amp; create on Google
          </Button>
        </div>
      )}
      {draft.status === 'draft' && !confirming && !review.canApprove && <BlockedNote blockers={review.blockers} />}
      {confirming && (
        <div className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-900">Confirm before creating real objects on Google</p>
          <p className="mt-1 text-sm text-amber-800">
            This will create a real campaign on your Google Ads account
            {draft.assetGroups?.length > 0 ? ` with ${draft.assetGroups.length} asset group(s)` : draft.adGroups?.length > 0 ? ` with ${draft.adGroups.length} ad group(s)` : ''} — all set to <strong>PAUSED</strong>.
            Nothing will start spending until you separately enable it in Google Ads.
          </p>
          <FormError message={approveError?.data?.message} />
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
            <Button
              type="button"
              onClick={async () => { await approve({ organizationId, draftId: draft.id }); setConfirming(false); }}
              isLoading={approving}
              className="text-sm"
            >
              Yes, create these real objects
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Genuinely separate from the Meta section above, not threaded through
// its ad-set/creative-picker complexity - Google's flow is different in
// kind (Search is keyword-based; Performance Max is an asset group of copy
// and images with no keywords or ad sets) and deserves its own clear,
// self-contained UI rather than overloading Meta's more complex one.
function GoogleCampaignBuilderSection({ organizationId: activeOrganizationId }) {
  const [adAccountId, setAdAccountId] = useState('');
  const [campaignPlanId, setCampaignPlanId] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [finalUrl, setFinalUrl] = useState('');
  const googleProductsData = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId }).data;
  const googleBrandSite = useGetBrandProfileQuery(activeOrganizationId, { skip: !activeOrganizationId }).data?.brandProfile?.website;
  const googleOrgSite = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId }).data?.organization?.website;
  const googleSite = googleBrandSite || googleOrgSite || null;
  const defaultEndDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const minEndDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [language, setLanguage] = useState('en');
  // '' means "follow the chosen plan's recommendation (or Search)"; an
  // explicit pick overrides it.
  const [campaignType, setCampaignType] = useState('');
  // Deliberately starts unanswered and is cleared after every submission:
  // Google requires the advertiser's own EU political advertising
  // self-declaration on every campaign, and it must never be defaulted.
  const [euDeclaration, setEuDeclaration] = useState('');
  const [allowUrlExpansion, setAllowUrlExpansion] = useState(false);
  // Performance Max only. Bidding is a choice (only the advertiser knows whether their conversions carry
  // real values); the images are chosen, never defaulted, on this form.
  // What the campaign is trying to achieve. REQUIRED and deliberately unanswered at first: the bidding strategy is chosen
  // from it (plus the account's real conversion data), so it must never be guessed.
  const [businessGoal, setBusinessGoal] = useState('');
  const [biddingStrategy, setBiddingStrategy] = useState(''); // '' = let the platform decide
  // Conversion setup (every goal except Traffic): which kind of conversion, and which action in the account. The chosen action
  // defaults to the recommendation but must be CONFIRMED; changing the account, the goal type or the choice un-confirms it.
  // Where the campaign runs. REQUIRED and unanswered at first - the organization's country is no longer assumed.
  const [location, setLocation] = useState(EMPTY_LOCATION);
  // Keywords the person wants to target (Search). Optional - but when no valid keywords can be found they are the way forward.
  const [seedKeywordsText, setSeedKeywordsText] = useState('');
  // AI Max for Search: an explicit choice, OFF by default. It needs conversion-based Smart Bidding, so it is unavailable for a Traffic goal.
  const [aiMax, setAiMax] = useState({ enabled: false, textCustomization: false, finalUrlExpansion: false });
  const [conversionGoalType, setConversionGoalType] = useState('');
  const [pick, setPick] = useState({ key: '', id: '' });
  const [confirmKey, setConfirmKey] = useState('');
  const needsConversionSetup = !!businessGoal && businessGoal !== 'TRAFFIC';
  const setupKey = `${adAccountId}|${conversionGoalType}`;
  const {
    currentData: setupView, // currentData, not data: a result for a previous account or goal type must never count as the current one
    isFetching: setupLoading,
    error: setupError,
    refetch: refetchSetup,
  } = useGetGoogleConversionSetupQuery(
    { organizationId: activeOrganizationId, adAccountId, goalType: conversionGoalType, businessGoal },
    { skip: !activeOrganizationId || !adAccountId || !needsConversionSetup || !conversionGoalType }
  );
  const chosenActionId = pick.key === setupKey ? pick.id : setupView?.recommendation?.recommendedId || '';
  const conversionConfirmed = !!chosenActionId && confirmKey === `${setupKey}|${chosenActionId}`;
  const conversionReady =
    !needsConversionSetup ||
    (!!conversionGoalType && !!setupView && !setupView.crossAccount && setupView.candidates.some((a) => a.id === chosenActionId) && conversionConfirmed);
  const [landscapeIds, setLandscapeIds] = useState([]);
  // Performance Max extras: YouTube videos, existing audiences as signals, and the automations Google turns ON by default (all OFF unless chosen).
  const [youtubeText, setYoutubeText] = useState('');
  const [audienceIds, setAudienceIds] = useState([]);
  const [pmaxAutomation, setPmaxAutomation] = useState({ textAssetAutomation: false, enhancedVideoGeneration: false, imageEnhancement: false });
  const [squareIds, setSquareIds] = useState([]);
  const [themesText, setThemesText] = useState('');
  const toggleId = (setter) => (id) => setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 5 ? prev : [...prev, id]));

  // Arriving from Create campaign: the recommendation, goal, budget and account are already decided - fill them in once, never overwrite later edits.
  const router = useRouter();
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (prefilled || !router.isReady) return;
    setPrefilled(true);
    const f = prefillFromQuery(router.query);
    if (f.planId) setCampaignPlanId(f.planId);
    if (f.adAccountId) setAdAccountId(f.adAccountId);
    if (f.budgetAmount) setBudgetAmount(f.budgetAmount);
    if (f.goal) setGoalDescription(f.goal);
  }, [router.isReady, router.query, prefilled]);

  const { data: draftsData, isLoading: draftsLoading } = useGetGoogleCampaignDraftsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: accountsData } = useGetGoogleAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: eligibleCreatives, refetch: refetchEligibleRaw } = useGetEligibleGoogleCreativesQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const refetchEligible = () => { if (activeOrganizationId) refetchEligibleRaw(); };
  const { data: plansData } = useGetGoogleCampaignPlansQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: googleDnaData } = useGetGoogleAdDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateGoogleCampaignDraftMutation();
  const [stale, setStale] = useState(null);
  const lastRequest = useRef(null);

  if (draftsLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner />
      </div>
    );
  }

  const drafts = draftsData?.drafts || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const googlePicker = accountPicker(accounts, (a) => a.googleCustomerId, adAccountId);
  // Every plan is buildable now - Performance Max plans used to be silently
  // hidden here, so a plan could be recommended in the planner and never
  // appear in the builder.
  const plans = plansData?.plans || [];
  const CHANNEL_LABELS = { SEARCH: 'Search', PERFORMANCE_MAX: 'Performance Max' };
  const planLabel = (p) => `${p.goalDescription.slice(0, 40)} · ${CHANNEL_LABELS[p.recommendedChannelType] || p.recommendedChannelType}`;
  const selectedPlan = plans.find((p) => String(p.id) === campaignPlanId);
  const effectiveType = campaignType || selectedPlan?.recommendedChannelType || 'SEARCH';
  // Everything the Generate draft button is waiting for, in plain words (the button is disabled while this has anything in it).
  const conversionMissing = !needsConversionSetup || conversionReady ? null
    : !conversionGoalType ? 'choose which conversion to count (under Conversion setup)'
    : !setupView ? 'wait for the conversion setup to load (or press Try again if it failed)'
    : setupView.crossAccount ? "a Google Ads account that manages its own conversions (this one's are managed in another account)"
    : setupView.candidates.length === 0 ? `a ${CONVERSION_GOAL_LABELS[conversionGoalType] || 'matching'} conversion action in Google Ads, or choose "Other" to use another action`
    : 'confirm which conversion action this campaign should chase';
  const googleMissing = [
    !adAccountId && 'choose an ad account',
    !checkLink(finalUrl).ok && 'a valid landing page link (fix it or leave it empty)',
    !businessGoal && 'what this campaign is trying to achieve',
    conversionMissing,
    !locationReady(location) && 'where you sell (add at least one place)',
    !euDeclaration && 'the political advertising declaration',
    effectiveType === 'PERFORMANCE_MAX' && landscapeIds.length === 0 && 'a landscape (16:9) image',
    effectiveType === 'PERFORMANCE_MAX' && squareIds.length === 0 && 'a square (1:1) image',
  ].filter(Boolean);
  const GOAL_OPTIONS = {
    'Select a goal…': '',
    'Traffic - get people to the website': 'TRAFFIC',
    'Leads - sign-ups, enquiries, bookings, calls': 'LEADS',
    'Sales - get purchases': 'SALES',
    'Revenue - maximize the money sales bring in': 'REVENUE',
    'Profit - maximize profit, not just revenue': 'PROFIT',
  };
  const GOAL_HELP = {
    TRAFFIC: 'Bids for as many clicks as your budget allows. Doesn\'t consider whether clicks convert.',
    LEADS: 'Bids for the most conversions. Needs a conversion action (a lead form, call, sign-up) set up in Google Ads.',
    SALES: 'Bids for the most purchases - and for the most value per purchase if your conversions carry real values.',
    REVENUE: 'Bids for the most conversion value. Needs conversion values (e.g. order totals) to be tracked.',
    PROFIT: 'Google bids on the conversion value you report - so the value sent with each conversion must be your profit, not your revenue.',
  };
  const STRATEGY_OPTIONS = {
    'Recommended - the platform decides': '',
    'Maximize Clicks': 'MAXIMIZE_CLICKS',
    'Maximize Conversions': 'MAXIMIZE_CONVERSIONS',
    'Maximize Conversion Value': 'MAXIMIZE_CONVERSION_VALUE',
  };
  const EU_OPTIONS = {
    'Select an answer…': '',
    'No — this campaign has no EU political advertising': 'no',
    'Yes — this campaign contains EU political advertising': 'yes',
  };
  const euLabel = Object.keys(EU_OPTIONS).find((label) => EU_OPTIONS[label] === euDeclaration);

  const LANGUAGE_OPTIONS = { English: 'en', Hindi: 'hi', Spanish: 'es', French: 'fr', German: 'de', Italian: 'it' };
  const languageLabel = Object.keys(LANGUAGE_OPTIONS).find((label) => LANGUAGE_OPTIONS[label] === language);

  const submitGoogle = async (request) => {
    setStale(null);
    lastRequest.current = request;
    const result = await generate(request);
    const old = outOfDate(result.error);
    if (old) { setStale(old); return; }
    if (result.data) {
      setGoalDescription('');
      setBudgetAmount('');
      setEndDate(defaultEndDate);
      setLanguage('en');
      setEuDeclaration('');
      setAllowUrlExpansion(false);
      setBusinessGoal('');
      setConversionGoalType('');
      setLocation(EMPTY_LOCATION);
      setSeedKeywordsText('');
      setYoutubeText('');
      setAudienceIds([]);
      setPmaxAutomation({ textAssetAutomation: false, enhancedVideoGeneration: false, imageEnhancement: false });
      setAiMax({ enabled: false, textCustomization: false, finalUrlExpansion: false });
      setPick({ key: '', id: '' });
      setConfirmKey('');
      setBiddingStrategy('');
      setLandscapeIds([]);
      setSquareIds([]);
      setThemesText('');
    }
  };

  const handleGenerate = (e) => {
    e.preventDefault();
    return submitGoogle({
      organizationId: activeOrganizationId,
      adAccountId: Number(adAccountId),
      campaignPlanId: campaignPlanId || undefined,
      goalDescription,
      budgetAmount: Number(budgetAmount),
      finalUrl: finalUrl || undefined,
      endDate: new Date(endDate).toISOString(),
      language: effectiveType === 'PERFORMANCE_MAX' ? language : undefined,
      campaignType: effectiveType,
      containsEuPoliticalAdvertising: euDeclaration === 'yes',
      allowUrlExpansion: effectiveType === 'PERFORMANCE_MAX' ? allowUrlExpansion : undefined,
      businessGoal,
      biddingStrategy: biddingStrategy || undefined,
      locationTargeting: locationPayload(location),
      aiMax: effectiveType === 'SEARCH' ? (businessGoal && businessGoal !== 'TRAFFIC' ? aiMax : { enabled: false, textCustomization: false, finalUrlExpansion: false }) : undefined,
      seedKeywords: effectiveType === 'SEARCH' ? seedKeywordsText.split('\n').map((k) => k.trim()).filter(Boolean) : undefined,
      conversionGoalType: needsConversionSetup ? conversionGoalType : undefined,
      conversionActionIds: needsConversionSetup ? [chosenActionId] : undefined,
      landscapeCreativeIds: effectiveType === 'PERFORMANCE_MAX' ? landscapeIds : undefined,
      squareCreativeIds: effectiveType === 'PERFORMANCE_MAX' ? squareIds : undefined,
      youtubeVideos: effectiveType === 'PERFORMANCE_MAX' ? youtubeText.split('\n').map((l) => l.trim()).filter(Boolean) : undefined,
      audienceSignalIds: effectiveType === 'PERFORMANCE_MAX' ? audienceIds : undefined,
      assetAutomation: effectiveType === 'PERFORMANCE_MAX' ? pmaxAutomation : undefined,
      searchThemes:
        effectiveType === 'PERFORMANCE_MAX' && themesText.trim() ? themesText.split('\n').map((t) => t.trim()).filter(Boolean) : undefined,
    });
  };

  return (
    <>
      <Notice message="Every campaign and ad is created PAUSED on Google, even after approval. A separate action in Google Ads is required to actually start spending. Both Search and Performance Max campaigns can be built and launched here." />
      {googleDnaData?.reports?.length > 0 && (
        <div className="mt-3">
          <Notice message="Generated ad copy is also informed by your Google Ad Copy DNA — the proven headline and description patterns from your own past-performing ads." />
        </div>
      )}

      <form onSubmit={handleGenerate} className="mt-6 flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap gap-4">
          <div className="w-64">
            <SelectField
              id="googleAdAccountId"
              label="Ad account"
              options={googlePicker.options}
              value={googlePicker.value}
              onChange={(e) => {
                setAdAccountId(googlePicker.idFor(e.target.value));
              }}
              required
            />
          </div>
          {plans.length > 0 && (
            <div className="w-64">
              <SelectField
                id="googleCampaignPlanId"
                label="Use a plan (optional)"
                options={['None', ...plans.map(planLabel)]}
                value={selectedPlan ? planLabel(selectedPlan) : 'None'}
                onChange={(e) => {
                  // A new plan means following ITS recommendation again.
                  setCampaignType('');
                  if (e.target.value === 'None') {
                    setCampaignPlanId('');
                    return;
                  }
                  const match = plans.find((p) => planLabel(p) === e.target.value);
                  setCampaignPlanId(match ? String(match.id) : '');
                }}
              />
            </div>
          )}
          <div className="w-40">
            <TextField id="googleBudgetAmount" label="Daily budget" type="number" value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} required />
          </div>
          <div className="w-48">
            <TextField
              id="googleEndDate"
              label="Run until"
              type="date"
              min={minEndDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
          {effectiveType === 'PERFORMANCE_MAX' ? (
            <div className="w-40">
              <SelectField
                id="googleLanguage"
                label="Language"
                options={Object.keys(LANGUAGE_OPTIONS)}
                value={languageLabel}
                onChange={(e) => setLanguage(LANGUAGE_OPTIONS[e.target.value])}
              />
            </div>
          ) : (
            // Google removed manual language targeting from Search in September 2026 - there is nothing to set.
            <p className="w-56 self-end text-xs text-gray-500">
              Google now matches Search ads to people by the language of your ad copy and landing page, so Search has no language setting.
            </p>
          )}
          <div className="w-48">
            <SelectField
              id="googleCampaignType"
              label="Campaign type"
              options={['Search', 'Performance Max']}
              value={CHANNEL_LABELS[effectiveType]}
              onChange={(e) => setCampaignType(e.target.value === 'Performance Max' ? 'PERFORMANCE_MAX' : 'SEARCH')}
            />
          </div>
          <DestinationLinkField
            id="finalUrl" value={finalUrl} onChange={setFinalUrl} products={googleProductsData?.products} fallbackSite={googleSite}
            label="Where should these ads send people?"
            help="Used for every ad in this campaign. Leave it empty and each ad group is matched to the best page of your website for what people search. You can change the link of any ad group after the draft is made."
          />
        </div>
        <TextArea
          id="googleGoalDescription"
          label="Goal"
          placeholder="e.g. I have ₹500/day and want purchases"
          rows={2}
          value={goalDescription}
          onChange={(e) => setGoalDescription(e.target.value)}
          required
        />
        {effectiveType === 'PERFORMANCE_MAX' && (
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-sm font-medium text-ink-900">Performance Max</p>
            <p className="mt-1 text-xs text-gray-500">
              Google combines your copy and images into ads across Search, YouTube, Display, Gmail and Maps - there are no keywords.
              It needs a 16:9 image and a 1:1 image (make them with AI below, or choose ones from Creative Studio), a logo in Brand Setup, and conversion tracking on the ad account.
              The draft will list anything missing.
            </p>
            <label className="mt-2 flex items-center gap-2 text-sm text-ink-900">
              <input type="checkbox" checked={allowUrlExpansion} onChange={(e) => setAllowUrlExpansion(e.target.checked)} />
              Let Google send traffic to other pages on my website
            </label>
            <p className="text-xs text-gray-500">Off by default: ads go only to the landing page you review.</p>
            <p className="mt-2 text-xs text-gray-500">
              Performance Max can only bid for conversions or conversion value - it has no clicks strategy. With a Traffic goal and Recommended bidding it is adjusted to Maximize Conversions (the draft says so) and needs conversion tracking on the account; for pure website traffic, build a Search campaign.
            </p>
            <p className="mt-3 text-sm font-medium text-ink-900">Images</p>
            <p className="text-xs text-gray-500">Choose the creatives that represent your business - at least one of each.</p>
            <GoogleImageMaker
              organizationId={activeOrganizationId}
              goal={goalDescription}
              products={googleProductsData?.products}
              onUse={(kind, id) => (kind === 'landscape' ? setLandscapeIds : setSquareIds)((ids) => (ids.includes(id) || ids.length >= 5 ? ids : [...ids, id]))}
              onRefresh={refetchEligible}
            />
            <ImageChoiceGrid label="Landscape (16:9, cropped to 1.91:1)" options={eligibleCreatives?.landscape || []} selected={landscapeIds} onToggle={toggleId(setLandscapeIds)} />
            <ImageChoiceGrid label="Square (1:1)" options={eligibleCreatives?.square || []} selected={squareIds} onToggle={toggleId(setSquareIds)} />
            <label className="mt-3 block text-xs font-medium text-gray-500">
              Search themes (optional) - one per line. Hints to Google about the kind of customer to find, not targeting. Leave blank to let the AI suggest some.
              <textarea
                className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900"
                rows={3}
                value={themesText}
                onChange={(e) => setThemesText(e.target.value)}
                placeholder={'e.g. handmade leather wallet\ncustom engraved gifts'}
              />
            </label>
            <VideoField organizationId={activeOrganizationId} value={youtubeText} onChange={setYoutubeText} />
            <AudiencePicker organizationId={activeOrganizationId} adAccountId={adAccountId} selected={audienceIds} onChange={setAudienceIds} />
            <p className="mt-3 text-sm font-medium text-ink-900">What Google may generate for this campaign</p>
            <p className="text-xs text-gray-500">
              For Performance Max, Google turns all of these ON unless told otherwise - so ads can go out with text, video or edited images you never reviewed. Here they are off unless you tick them.
            </p>
            {AUTOMATION_OPTIONS.map(([key, label, help]) => (
              <label key={key} className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-ink-900">
                <input type="checkbox" className="mt-0.5" checked={pmaxAutomation[key]} onChange={(e) => setPmaxAutomation({ ...pmaxAutomation, [key]: e.target.checked })} />
                <span>
                  <b>{label}</b>
                  <span className="block text-gray-500">{help}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {effectiveType === 'SEARCH' && (
          <div className="w-full max-w-md">
            <label htmlFor="googleSeedKeywords" className="block text-sm font-medium text-ink-900">
              Keywords you want to target (optional)
            </label>
            <textarea
              id="googleSeedKeywords"
              rows={3}
              className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-sm text-ink-900"
              value={seedKeywordsText}
              onChange={(e) => setSeedKeywordsText(e.target.value)}
              placeholder={'One per line, e.g.\npremium leather travel bag\nleather weekender bag'}
            />
            <p className="mt-1 text-xs text-gray-500">
              A keyword is what a customer would type into Google - not a sentence about your goal. Yours are checked like every other keyword: goal-style phrases, job-related phrases your business doesn&apos;t
              serve, and keywords with no real search volume are removed.
            </p>
            {generateError?.data?.code === 'NO_VALID_KEYWORDS' && (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">
                No valid keywords could be built, so nothing was created. Type the keywords you want to target above, or add more detail about what you sell to your business profile, then try again.
              </p>
            )}
          </div>
        )}
        {effectiveType === 'SEARCH' && (
          <div className="w-full max-w-md rounded-xl bg-gray-50 p-3">
            <p className="text-sm font-medium text-ink-900">AI Max for Search</p>
            <p className="mt-1 text-xs text-gray-500">
              Lets Google match searches beyond your keywords. Off unless you turn it on. It needs a conversion goal, because it only works with conversion-based Smart Bidding.
            </p>
            {(!businessGoal || businessGoal === 'TRAFFIC') && (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-700">Not available for a Traffic goal (Maximize Clicks isn&apos;t conversion-based Smart Bidding). Choose a conversion goal to use it.</p>
            )}
            <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-ink-900">
              <input
                type="checkbox"
                className="mt-0.5"
                disabled={!businessGoal || businessGoal === 'TRAFFIC'}
                checked={aiMax.enabled && !!businessGoal && businessGoal !== 'TRAFFIC'}
                onChange={(e) => setAiMax({ enabled: e.target.checked, textCustomization: false, finalUrlExpansion: false })}
              />
              <span>
                <b>Turn on AI Max</b> - keywords become signals rather than limits. Negative keywords still apply; brand, competitor and learning ad groups keep search term matching off.
              </span>
            </label>
            {aiMax.enabled && businessGoal && businessGoal !== 'TRAFFIC' && (
              <div className="ml-6 mt-2 flex flex-col gap-2 text-xs text-ink-900">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={aiMax.textCustomization} onChange={(e) => setAiMax({ ...aiMax, textCustomization: e.target.checked, finalUrlExpansion: e.target.checked ? aiMax.finalUrlExpansion : false })} />
                  <span>
                    <b>Text customization</b> - Google writes headlines and descriptions from your landing page. Those lines aren&apos;t ones you reviewed.
                  </span>
                </label>
                <label className={`flex items-start gap-2 ${aiMax.textCustomization ? 'cursor-pointer' : 'opacity-50'}`}>
                  <input type="checkbox" className="mt-0.5" disabled={!aiMax.textCustomization} checked={aiMax.finalUrlExpansion} onChange={(e) => setAiMax({ ...aiMax, finalUrlExpansion: e.target.checked })} />
                  <span>
                    <b>Final URL expansion</b> - Google can send a search to a different page on your site. This <b>overrides the landing page chosen for each ad group</b>. Requires text customization.
                  </span>
                </label>
              </div>
            )}
          </div>
        )}
        <LocationSection organizationId={activeOrganizationId} adAccountId={adAccountId} value={location} onChange={setLocation} />
        <div className="w-full max-w-md rounded-xl bg-gray-50 p-3">
          <SelectField
            id="googleGoal"
            label="What is this campaign trying to achieve?"
            options={Object.keys(GOAL_OPTIONS)}
            value={Object.keys(GOAL_OPTIONS).find((label) => GOAL_OPTIONS[label] === businessGoal)}
            onChange={(e) => setBusinessGoal(GOAL_OPTIONS[e.target.value])}
            required
          />
          {businessGoal && <p className="mt-1 text-xs text-gray-500">{GOAL_HELP[businessGoal]}</p>}
          <p className="mt-1 text-xs text-gray-500">
            The bidding strategy is chosen from this goal and this Google Ads account&apos;s real data: its conversion actions, recent
            conversion volume, whether conversions carry values, and your budget. You&apos;ll see the choice and the reasoning on the draft.
          </p>
          <div className="mt-3">
            <SelectField
              id="googleBiddingStrategy"
              label="Bidding strategy (optional)"
              options={Object.keys(STRATEGY_OPTIONS)}
              value={Object.keys(STRATEGY_OPTIONS).find((label) => STRATEGY_OPTIONS[label] === biddingStrategy)}
              onChange={(e) => setBiddingStrategy(STRATEGY_OPTIONS[e.target.value])}
            />
            <p className="mt-1 text-xs text-gray-500">Leave on Recommended unless you know you want a specific one - a choice that this account can&apos;t support is refused with the reason.</p>
          </div>
        </div>
        {needsConversionSetup && (
          <ConversionSetupSection
            organizationId={activeOrganizationId}
            adAccountId={adAccountId}
            onCreated={(id) => setPick({ key: setupKey, id })}
            goalType={conversionGoalType}
            onGoalType={setConversionGoalType}
            view={setupView}
            loading={setupLoading}
            error={setupError}
            onRetry={refetchSetup}
            chosenId={chosenActionId}
            onChoose={(id) => setPick({ key: setupKey, id })}
            confirmed={conversionConfirmed}
            onConfirm={(checked) => setConfirmKey(checked ? `${setupKey}|${chosenActionId}` : '')}
          />
        )}
        <div className="w-full max-w-md">
          <SelectField
            id="googleEuDeclaration"
            label="Political advertising declaration (required by Google)"
            options={Object.keys(EU_OPTIONS)}
            value={euLabel}
            onChange={(e) => setEuDeclaration(EU_OPTIONS[e.target.value])}
            required
          />
          <p className="mt-1 text-xs text-gray-500">
            Google requires this self-declaration on every campaign. A campaign declared as containing political advertising
            about the EU will not serve in the EU.
          </p>
        </div>
        <FormError message={outOfDate(generateError) ? null : generateError?.data?.message} />
        <PlanOutOfDate
          details={stale}
          busy={generating}
          onReuse={() => submitGoogle(withReuse(lastRequest.current))}
          onNewPlan={() => { setStale(null); setCampaignPlanId(''); router.push('/ads/campaigns?view=plans&platform=google'); }}
        />
        <MissingNote items={googleMissing} />
        <Button type="submit" isLoading={generating} disabled={googleMissing.length > 0} className="w-fit">
          Generate draft
        </Button>
        <CreditCost action="campaign_draft" />
      </form>

      <div className="mt-8 flex flex-col gap-4">
        {drafts.length === 0 ? (
          <p className="text-sm text-gray-400">No Google campaign drafts yet.</p>
        ) : (
          drafts.map((draft) => <GoogleDraftCard key={draft.id} draft={draft} organizationId={activeOrganizationId} />)
        )}
      </div>
    </>
  );
}

// `platform` (when the page already chose Meta or Google) limits the panel to that platform: its form, its drafts and nothing of the other. Without it the
// panel keeps its own Meta | Google tabs (and follows ?platform= in the address).
export default function CampaignBuilderPanel({ platform: fixedPlatform } = {}) {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const [ownPlatform, setPlatform] = useState('meta');
  const platform = fixedPlatform || ownPlatform;

  useEffect(() => {
    if (!fixedPlatform && (router.query.platform === 'google' || router.query.platform === 'meta')) {
      setPlatform(router.query.platform);
    }
  }, [fixedPlatform, router.query.platform]);

  

  return (
    <>
      <PanelHeader title={fixedPlatform ? `${fixedPlatform === 'google' ? 'Google' : 'Meta'} campaign drafts` : 'AI Campaign Builder'} description="Generate a launch-ready campaign structure — nothing goes live until you approve it." />
      {!fixedPlatform && <PlatformTabs value={platform} onChange={setPlatform} />}
      {platform === 'meta' ? (
        <MetaCampaignBuilderSection organizationId={activeOrganizationId} />
      ) : (
        <GoogleCampaignBuilderSection organizationId={activeOrganizationId} />
      )}
    </>
  );
}
