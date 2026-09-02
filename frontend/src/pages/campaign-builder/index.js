import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCampaignDraftsQuery,
  useGenerateCampaignDraftMutation,
  useUpdateDraftAdSetMutation,
  useRejectCampaignDraftMutation,
  useApproveCampaignDraftMutation,
} from '../../store/api/campaignBuilderApi';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetCampaignPlansQuery } from '../../store/api/campaignPlannerApi';
import AppLayout from '../../components/layout/AppLayout';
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

function AdSetEditor({ adSet, organizationId, editable }) {
  const [updateAdSet, { isLoading, error }] = useUpdateDraftAdSetMutation();
  const [budget, setBudget] = useState(adSet.dailyBudget);
  const [targetingText, setTargetingText] = useState(JSON.stringify(adSet.targeting, null, 2));
  const [targetingError, setTargetingError] = useState(null);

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
        </>
      )}

      <div className="mt-3 flex flex-col gap-2 border-t border-gray-200 pt-3">
        {adSet.ads.map((ad) => (
          <div key={ad.id} className="rounded-lg bg-white p-3">
            <p className="text-sm font-medium text-ink-900">{ad.headline}</p>
            <p className="text-xs text-gray-500">{ad.primaryText}</p>
            <p className="mt-1 text-xs text-gray-400">
              {ad.description} · CTA: {ad.ctaType} · Creative: {ad.creativeSourceType} #{ad.creativeSourceId}
            </p>
            {ad.metaAdId && <p className="mt-1 text-xs text-emerald-600">Real Meta ad ID: {ad.metaAdId}</p>}
          </div>
        ))}
      </div>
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

  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{draft.name}</p>
          <p className="text-xs text-gray-400">
            {draft.objective} · {draft.adAccount?.name} · {totalBudget} {draft.currency}/day total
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

export default function CampaignBuilderPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [adAccountId, setAdAccountId] = useState('');
  const [campaignPlanId, setCampaignPlanId] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');

  const { data: draftsData, isLoading: draftsLoading } = useGetCampaignDraftsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: accountsData } = useGetMetaAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: plansData } = useGetCampaignPlansQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCampaignDraftMutation();

  if (authLoading || workspaceLoading || draftsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const drafts = draftsData?.drafts || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const plans = plansData?.plans || [];

  const handleGenerate = async (e) => {
    e.preventDefault();
    const result = await generate({
      organizationId: activeOrganizationId,
      adAccountId: Number(adAccountId),
      campaignPlanId: campaignPlanId || undefined,
      goalDescription,
      budgetAmount: Number(budgetAmount),
    });
    if (result.data) {
      setGoalDescription('');
      setBudgetAmount('');
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">AI Campaign Builder</h1>
      <p className="mt-1 text-base text-gray-500">Generate a launch-ready campaign structure — nothing goes live until you approve it.</p>
      <Notice message="Every campaign, ad set, and ad is created PAUSED on Meta, even after approval. A separate action in Meta Ads Manager is required to actually start spending." />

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
              }}
              required
            />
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
        </div>
        <TextArea
          id="goalDescription"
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
          <p className="text-sm text-gray-400">No campaign drafts yet.</p>
        ) : (
          drafts.map((draft) => <DraftCard key={draft.id} draft={draft} organizationId={activeOrganizationId} />)
        )}
      </div>
    </AppLayout>
  );
}
