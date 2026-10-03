import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetCampaignDraftsQuery,
  useGenerateCampaignDraftMutation,
  useUpdateDraftAdSetMutation,
  useRejectCampaignDraftMutation,
  useApproveCampaignDraftMutation,
  useGetAvailableCreativesQuery,
  useUpdateDraftAdCreativeMutation,
  useGetEligiblePagesQuery,
} from '../../store/api/campaignBuilderApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetCampaignPlansQuery } from '../../store/api/campaignPlannerApi';
import { useGenerateTestMatrixMutation, useAddSelectedTestVariationsMutation } from '../../store/api/creativeTestingApi';
import { useGetCreativesQuery } from '../../store/api/creativeApi';
import { useGetCarouselsQuery } from '../../store/api/carouselApi';
import { useGetVideosQuery } from '../../store/api/videoApi';
import { useGetCreativeDnaReportsQuery } from '../../store/api/creativeDnaApi';
import { useGetGoogleAdAccountsQuery } from '../../store/api/googleAdsApi';
import { useGetGoogleCampaignPlansQuery } from '../../store/api/googleCampaignPlannerApi';
import { useGetGoogleAdDnaReportsQuery } from '../../store/api/googleCreativeIntelligenceApi';
import {
  useGetGoogleCampaignDraftsQuery,
  useGenerateGoogleCampaignDraftMutation,
  useRejectGoogleCampaignDraftMutation,
  useApproveGoogleCampaignDraftMutation,
} from '../../store/api/googleCampaignBuilderApi';
import AppLayout from '../../components/layout/AppLayout';
import PlatformTabs from '../../components/common/PlatformTabs';
import TextField from '../../components/common/TextField';
import TextArea from '../../components/common/TextArea';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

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

function AdSetEditor({ adSet, organizationId, editable }) {
  const [updateAdSet, { isLoading, error }] = useUpdateDraftAdSetMutation();
  const [budget, setBudget] = useState(adSet.dailyBudget);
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
    await updateAdSet({ organizationId, adSetId: adSet.id, dailyBudget: Number(budget), targeting });
  };

  return (
    <div className="rounded-xl bg-gray-50 p-4">
      <p className="text-sm font-medium text-ink-900">{adSet.name}</p>
      <div className="mt-2 flex flex-wrap gap-4">
        <div className="w-32">
          <TextField
            id={`budget-${adSet.id}`}
            label="Daily budget"
            type="number"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            disabled={!editable}
          />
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
                  {ad.description} · CTA: {ad.ctaType} · Creative: {ad.creativeSourceType} #{ad.creativeSourceId}
                </p>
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
                {ad.metaAdId && <p className="mt-1 text-xs text-emerald-600">Real Meta ad ID: {ad.metaAdId}</p>}
              </div>
            </div>
            {editable && <CreativePicker ad={ad} organizationId={organizationId} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function CreativePicker({ ad, organizationId }) {
  const [open, setOpen] = useState(false);
  const { data } = useGetAvailableCreativesQuery(organizationId, { skip: !open });
  const [updateCreative, { isLoading, error }] = useUpdateDraftAdCreativeMutation();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 text-xs font-medium text-primary-600 hover:underline">
        Use a different creative
      </button>
    );
  }

  const options = [...(data?.creatives || []), ...(data?.carousels || [])];

  return (
    <div className="mt-2 rounded-lg bg-gray-50 p-2">
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => (
          <button
            key={`${opt.sourceType}-${opt.id}`}
            type="button"
            onClick={() => updateCreative({ organizationId, adId: ad.id, creativeSourceType: opt.sourceType, creativeSourceId: opt.id })}
            disabled={isLoading}
            className={`overflow-hidden rounded-lg border-2 ${
              ad.creativeSourceType === opt.sourceType && ad.creativeSourceId === opt.id ? 'border-primary-500' : 'border-transparent'
            }`}
          >
            <img src={opt.imageUrl} alt={opt.label} className="h-14 w-14 object-cover" />
          </button>
        ))}
        {options.length === 0 && <p className="text-xs text-gray-400">No other creatives available yet.</p>}
      </div>
      <FormError message={error?.data?.message} />
      <button type="button" onClick={() => setOpen(false)} className="mt-1 text-xs text-gray-400 hover:text-gray-600">
        Close
      </button>
    </div>
  );
}

function DraftCard({ draft, organizationId }) {
  const [reject, { isLoading: rejecting }] = useRejectCampaignDraftMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveCampaignDraftMutation();
  const [confirming, setConfirming] = useState(false);

  const isEditable = draft.status === 'draft';
  const totalBudget = draft.adSets.reduce((sum, as) => sum + Number(as.dailyBudget), 0);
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
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{draft.name}</p>
          <p className="text-xs text-gray-400">
            {draft.objective} · {draft.adAccount?.name}
            {draft.page?.accountName && <> · Page: {draft.page.accountName}</>}
            {draft.leadEventType && <> · Optimizing for: {draft.leadEventType}</>}
            {' '}· {totalBudget} {draft.currency}{' '}
            {draft.budgetType === 'LIFETIME' ? 'total (lifetime)' : '/day total'} · {draft.budgetStrategy === 'CBO' ? 'CBO' : 'ABO'} ·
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

      {draft.status === 'failed' && <FormError message={draft.errorMessage} />}
      {draft.status === 'created' && (
        <Notice message={`Real Meta campaign ID: ${draft.metaCampaignId} — created PAUSED. Activate it directly in Meta Ads Manager when you're ready to spend.`} />
      )}

      <div className="mt-3 flex flex-col gap-3">
        {draft.adSets.map((adSet) => (
          <AdSetEditor key={adSet.id} adSet={adSet} organizationId={organizationId} editable={isEditable} />
        ))}
      </div>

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
          <Button type="button" onClick={() => setConfirming(true)} className="text-sm">
            Approve &amp; create on Meta
          </Button>
        </div>
      )}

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
  const [budgetAmount, setBudgetAmount] = useState('');
  const [generateFreshCreatives, setGenerateFreshCreatives] = useState(false);
  const [productName, setProductName] = useState('');
  // Both default to false - generating a draft is meant to be a cheap,
  // local preview, and must never have the side effect of creating a
  // real external Meta audience on its own. Without an explicit choice
  // here, every draft would silently create (or reuse) one as soon as a
  // Pixel exists - someone could generate ten drafts and end up with
  // real Meta assets they never asked for.
  const [includeRetargeting, setIncludeRetargeting] = useState(false);
  const [includeLookalike, setIncludeLookalike] = useState(false);
  // Several ads per ad set is how Meta optimizes best (it shifts delivery
  // toward whichever ad works) and the only way Creative DNA can compare
  // anything - but the ads share one ad set's budget, so it's a deliberate
  // choice, not a hidden default.
  const [adsPerAdSet, setAdsPerAdSet] = useState('2');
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

  if (draftsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const drafts = draftsData?.drafts || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');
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

  const handleGenerate = async (e) => {
    e.preventDefault();
    const result = await generate({
      organizationId: activeOrganizationId,
      adAccountId: Number(adAccountId),
      pageId: Number(pageId),
      campaignPlanId: campaignPlanId || undefined,
      goalDescription,
      budgetAmount: Number(budgetAmount),
      endDate: new Date(endDate).toISOString(),
      specialAdCategory,
      generateFreshCreatives,
      productName: generateFreshCreatives ? productName : undefined,
      includeRetargeting,
      includeLookalike,
      adsPerAdSet: Number(adsPerAdSet),
    });
    if (result.data) {
      setGoalDescription('');
      setBudgetAmount('');
      setEndDate(defaultEndDate);
      setSpecialAdCategory('NONE');
      setIncludeRetargeting(false);
      setIncludeLookalike(false);
    }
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
              options={accounts.map((a) => a.name || a.metaAdAccountId)}
              value={accounts.find((a) => String(a.id) === adAccountId)?.name || ''}
              onChange={(e) => {
                const match = accounts.find((a) => (a.name || a.metaAdAccountId) === e.target.value);
                setAdAccountId(match ? String(match.id) : '');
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
                }}
              />
            </div>
          )}
          <div className="w-40">
            <TextField
              id="budgetAmount"
              label="Daily budget"
              type="number"
              value={budgetAmount}
              onChange={(e) => setBudgetAmount(e.target.value)}
              required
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
        <div className="rounded-xl bg-gray-50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-ink-900">
            <input type="checkbox" checked={generateFreshCreatives} onChange={(e) => setGenerateFreshCreatives(e.target.checked)} />
            Also generate fresh creatives for this campaign
          </label>
          <p className="mt-1 text-xs text-gray-500">
            Without this, the draft reuses your existing Creative Studio assets. With it on, real new ad images are generated for
            you — needs a real product with photos in your catalogue.
          </p>
          {generateFreshCreatives && (
            <div className="mt-2 w-64">
              <SelectField
                id="productName"
                label="Product"
                options={['Auto-select the best product', ...products.map((p) => p.name)]}
                value={productName || 'Auto-select the best product'}
                onChange={(e) => setProductName(e.target.value === 'Auto-select the best product' ? '' : e.target.value)}
              />
              {products.length === 0 && (
                <p className="mt-1 text-xs text-danger-500">No products with photos yet — add one first, or this will fail.</p>
              )}
            </div>
          )}
        </div>
        <div className="rounded-xl bg-gray-50 p-3">
          <div className="w-64">
            <SelectField
              id="adsPerAdSet"
              label="Ad variants per ad set"
              options={['1', '2', '3', '4']}
              value={adsPerAdSet}
              onChange={(e) => setAdsPerAdSet(e.target.value)}
            />
          </div>
          <p className="mt-2 text-xs text-gray-500">
            More than one lets Meta shift delivery toward the ad that works, and lets Creative DNA learn which hook, angle, and
            offer perform. The variants share each ad set&apos;s budget, so with a small budget fewer is better.
          </p>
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
        <FormError message={generateError?.data?.message} />
        <Button type="submit" isLoading={generating} disabled={!adAccountId || !pageId} className="w-fit">
          Generate draft
        </Button>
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

function GoogleDraftCard({ draft, organizationId }) {
  const [reject, { isLoading: rejecting }] = useRejectGoogleCampaignDraftMutation();
  const [approve, { isLoading: approving, error: approveError }] = useApproveGoogleCampaignDraftMutation();

  const LANGUAGE_NAMES = { en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian' };

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="font-medium text-ink-900">{draft.name}</p>
          <p className="text-xs text-gray-400">
            {draft.advertisingChannelType} · {draft.dailyBudget} {draft.currency}/day · {draft.adAccount?.name} · runs until {draft.endDate}
            {draft.language && draft.language !== 'en' && <> · {LANGUAGE_NAMES[draft.language] || draft.language}</>}
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            draft.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : draft.status === 'failed' ? 'bg-danger-50 text-danger-600' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {draft.status}
        </span>
      </div>

      {(draft.negativeKeywords?.length > 0 || draft.assets?.callouts?.length > 0 || draft.assets?.structuredSnippet) && (
        <div className="mb-3 flex flex-col gap-1 rounded-lg bg-gray-50 p-3 text-xs text-gray-500">
          {draft.negativeKeywords?.length > 0 && <p>Negative keywords: {draft.negativeKeywords.join(', ')}</p>}
          {draft.assets?.callouts?.length > 0 && <p>Callouts: {draft.assets.callouts.join(', ')}</p>}
          {draft.assets?.structuredSnippet && (
            <p>
              {draft.assets.structuredSnippet.header}: {draft.assets.structuredSnippet.values.join(', ')}
            </p>
          )}
        </div>
      )}

      {draft.adGroups?.map((adGroup) => (
        <div key={adGroup.id} className="mt-3 rounded-lg bg-gray-50 p-3">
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
            <div key={ad.id} className="mt-2 rounded-lg bg-white p-2">
              <p className="text-xs font-medium text-gray-500">Headlines</p>
              <p className="text-sm text-ink-900">{ad.headlines.join(' / ')}</p>
              <p className="mt-1 text-xs font-medium text-gray-500">Descriptions</p>
              <p className="text-sm text-gray-700">{ad.descriptions.join(' / ')}</p>
              {ad.path1 && <p className="mt-1 text-xs text-gray-400">Display URL path: /{ad.path1}</p>}
              {ad.googleAdId && <p className="mt-1 text-xs text-emerald-600">Real Google ad ID: {ad.googleAdId}</p>}
            </div>
          ))}
        </div>
      ))}

      {draft.errorMessage && <p className="mt-3 text-xs text-danger-500">{draft.errorMessage}</p>}
      <FormError message={approveError?.data?.message} />

      {draft.status === 'draft' && (
        <div className="mt-4 flex gap-2 border-t border-gray-100 pt-4">
          <button
            type="button"
            onClick={() => reject({ organizationId, draftId: draft.id })}
            disabled={rejecting}
            className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-200"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={() => approve({ organizationId, draftId: draft.id })}
            disabled={approving}
            className="rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-600"
          >
            {approving ? 'Creating on Google…' : 'Approve & create (paused)'}
          </button>
        </div>
      )}
    </div>
  );
}

// Genuinely separate from the Meta section above, not threaded through
// its ad-set/creative-picker complexity - Google's Search-only flow is
// simpler (keywords instead of audiences, no visual creative selection)
// and deserves its own clear, self-contained UI rather than overloading
// Meta's more complex one.
function GoogleCampaignBuilderSection({ organizationId: activeOrganizationId }) {
  const [adAccountId, setAdAccountId] = useState('');
  const [campaignPlanId, setCampaignPlanId] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [finalUrl, setFinalUrl] = useState('');
  const defaultEndDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const minEndDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [language, setLanguage] = useState('en');

  const { data: draftsData, isLoading: draftsLoading } = useGetGoogleCampaignDraftsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: accountsData } = useGetGoogleAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: plansData } = useGetGoogleCampaignPlansQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: googleDnaData } = useGetGoogleAdDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateGoogleCampaignDraftMutation();

  if (draftsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const drafts = draftsData?.drafts || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const plans = (plansData?.plans || []).filter((p) => p.recommendedChannelType === 'SEARCH');

  const LANGUAGE_OPTIONS = { English: 'en', Hindi: 'hi', Spanish: 'es', French: 'fr', German: 'de', Italian: 'it' };
  const languageLabel = Object.keys(LANGUAGE_OPTIONS).find((label) => LANGUAGE_OPTIONS[label] === language);

  const handleGenerate = async (e) => {
    e.preventDefault();
    const result = await generate({
      organizationId: activeOrganizationId,
      adAccountId: Number(adAccountId),
      campaignPlanId: campaignPlanId || undefined,
      goalDescription,
      budgetAmount: Number(budgetAmount),
      finalUrl: finalUrl || undefined,
      endDate: new Date(endDate).toISOString(),
      language,
    });
    if (result.data) {
      setGoalDescription('');
      setBudgetAmount('');
      setEndDate(defaultEndDate);
      setLanguage('en');
    }
  };

  return (
    <>
      <Notice message="Every campaign and ad is created PAUSED on Google, even after approval. A separate action in Google Ads is required to actually start spending. Only Search campaigns can be built and launched here for now." />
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
              options={accounts.map((a) => a.name || a.googleCustomerId)}
              value={accounts.find((a) => String(a.id) === adAccountId)?.name || ''}
              onChange={(e) => {
                const match = accounts.find((a) => (a.name || a.googleCustomerId) === e.target.value);
                setAdAccountId(match ? String(match.id) : '');
              }}
              required
            />
          </div>
          {plans.length > 0 && (
            <div className="w-64">
              <SelectField
                id="googleCampaignPlanId"
                label="Use a plan (optional)"
                options={['None', ...plans.map((p) => p.goalDescription.slice(0, 40))]}
                value={campaignPlanId ? plans.find((p) => String(p.id) === campaignPlanId)?.goalDescription.slice(0, 40) : 'None'}
                onChange={(e) => {
                  if (e.target.value === 'None') {
                    setCampaignPlanId('');
                    return;
                  }
                  const match = plans.find((p) => p.goalDescription.slice(0, 40) === e.target.value);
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
          <div className="w-40">
            <SelectField
              id="googleLanguage"
              label="Language"
              options={Object.keys(LANGUAGE_OPTIONS)}
              value={languageLabel}
              onChange={(e) => setLanguage(LANGUAGE_OPTIONS[e.target.value])}
            />
          </div>
          <div className="w-64">
            <TextField
              id="finalUrl"
              label="Landing page URL (optional)"
              placeholder="Defaults to your Brand Profile website"
              value={finalUrl}
              onChange={(e) => setFinalUrl(e.target.value)}
            />
          </div>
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
        <FormError message={generateError?.data?.message} />
        <Button type="submit" isLoading={generating} disabled={!adAccountId} className="w-fit">
          Generate draft
        </Button>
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

export default function CampaignBuilderPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const [platform, setPlatform] = useState('meta');

  useEffect(() => {
    if (router.query.platform === 'google' || router.query.platform === 'meta') {
      setPlatform(router.query.platform);
    }
  }, [router.query.platform]);

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">AI Campaign Builder</h1>
      <p className="mt-1 text-base text-gray-500">Generate a launch-ready campaign structure — nothing goes live until you approve it.</p>
      <PlatformTabs value={platform} onChange={setPlatform} />
      {platform === 'meta' ? (
        <MetaCampaignBuilderSection organizationId={activeOrganizationId} />
      ) : (
        <GoogleCampaignBuilderSection organizationId={activeOrganizationId} />
      )}
    </AppLayout>
  );
}
