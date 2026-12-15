// Moved here from its own page (/campaign-planner): the Plans panel of Ads > Campaigns. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import Link from 'next/link';
import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCampaignPlansQuery,
  useGenerateCampaignPlanMutation,
  useDeleteCampaignPlanMutation,
} from '../../../store/api/campaignPlannerApi';
import {
  useGetGoogleCampaignPlansQuery,
  useGenerateGoogleCampaignPlanMutation,
  useDeleteGoogleCampaignPlanMutation,
} from '../../../store/api/googleCampaignPlannerApi';
import { useGetMetaAdAccountsQuery } from '../../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery } from '../../../store/api/googleAdsApi';
import { useGetCreativeDnaReportsQuery } from '../../../store/api/creativeDnaApi';
import PanelHeader from '../../common/PanelHeader';
import PlatformTabs from '../../common/PlatformTabs';
import TextField from '../../common/TextField';
import BudgetFields, { describeBudget } from '../../common/BudgetFields';
import TextArea from '../../common/TextArea';
import SelectField from '../../common/SelectField';
import Button from '../../common/Button';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import CreditCost from '../../common/CreditCost';
import { planBuildHref } from '../../../utils/ads';

// App Promotion removed - the planner backend no longer recommends it
// (this platform collects no app ID, app store URL, or SDK event data),
// so this label would never be looked up. Kept in sync with the backend's
// own narrowed objective list rather than left as misleading dead code.
const OBJECTIVE_LABELS = {
  OUTCOME_AWARENESS: 'Awareness',
  OUTCOME_TRAFFIC: 'Traffic',
  OUTCOME_ENGAGEMENT: 'Engagement',
  OUTCOME_LEADS: 'Leads',
  OUTCOME_SALES: 'Sales',
};

function MetaPlanCard({ plan, organizationId }) {
  const [remove, { isLoading }] = useDeleteCampaignPlanMutation();
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm text-gray-500">&ldquo;{plan.goalDescription}&rdquo;</p>
          <p className="mt-1 text-xs text-gray-400">
            Budget: {describeBudget(plan.budgetAmount, plan.budgetType, plan.budgetCurrency)}
            {plan.adAccount && ` · ${plan.adAccount.name}`}
          </p>
        </div>
        <span className="rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-600">
          {OBJECTIVE_LABELS[plan.recommendedObjective] || plan.recommendedObjective}
        </span>
      </div>
      {plan.reasoning && <p className="mb-3 text-sm text-ink-900">{plan.reasoning}</p>}
      <div className="grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2">
        {plan.campaignStructure && (
          <div>
            <p className="text-xs font-medium text-gray-400">Campaign structure</p>
            <p className="text-sm text-gray-700">{plan.campaignStructure}</p>
          </div>
        )}
        {plan.budgetAllocation && (
          <div>
            <p className="text-xs font-medium text-gray-400">Budget allocation</p>
            <p className="whitespace-pre-line text-sm text-gray-700">{plan.budgetAllocation}</p>
          </div>
        )}
        {plan.placements && (
          <div>
            <p className="text-xs font-medium text-gray-400">Placements</p>
            <p className="text-sm text-gray-700">{plan.placements}</p>
          </div>
        )}
        {plan.creativeStrategy && (
          <div>
            <p className="text-xs font-medium text-gray-400">Creative strategy</p>
            <p className="text-sm text-gray-700">{plan.creativeStrategy}</p>
          </div>
        )}
        {plan.testingStrategy && (
          <div>
            <p className="text-xs font-medium text-gray-400">Testing strategy</p>
            <p className="text-sm text-gray-700">{plan.testingStrategy}</p>
          </div>
        )}
        {plan.audienceRecommendations?.length > 0 && (
          <div>
            <p className="text-xs font-medium text-gray-400">Audiences</p>
            <ul className="text-sm text-gray-700">
              {plan.audienceRecommendations.map((a, i) => (
                <li key={i}>
                  <span className="font-medium">{a.name}</span> — {a.description}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Link href={planBuildHref('meta', plan)} data-build-from-plan className="text-xs font-medium text-primary-600 hover:underline">
          Build a draft from this plan
        </Link>
        <button
          type="button"
          onClick={() => remove({ organizationId, planId: plan.id })}
          disabled={isLoading}
          className="text-xs font-medium text-gray-400 hover:text-danger-500"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

function GooglePlanCard({ plan, organizationId }) {
  const [remove, { isLoading }] = useDeleteGoogleCampaignPlanMutation();
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm text-gray-500">&ldquo;{plan.goalDescription}&rdquo;</p>
          <p className="mt-1 text-xs text-gray-400">
            Budget: {describeBudget(plan.budgetAmount, 'DAILY', plan.budgetCurrency)}
            {plan.adAccount && ` · ${plan.adAccount.name}`}
          </p>
        </div>
        <span className="rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-600">
          {plan.recommendedChannelType === 'SEARCH' ? 'Search' : 'Performance Max'}
        </span>
      </div>
      {plan.reasoning && <p className="mb-3 text-sm text-ink-900">{plan.reasoning}</p>}
      <div className="grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2">
        {plan.adGroupStructure && (
          <div>
            <p className="text-xs font-medium text-gray-400">Ad group structure</p>
            <p className="text-sm text-gray-700">{plan.adGroupStructure}</p>
          </div>
        )}
        {plan.budgetAllocation && (
          <div>
            <p className="text-xs font-medium text-gray-400">Budget allocation</p>
            <p className="whitespace-pre-line text-sm text-gray-700">{plan.budgetAllocation}</p>
          </div>
        )}
        {plan.adCopyStrategy && (
          <div>
            <p className="text-xs font-medium text-gray-400">Ad copy strategy</p>
            <p className="text-sm text-gray-700">{plan.adCopyStrategy}</p>
          </div>
        )}
        {plan.testingStrategy && (
          <div>
            <p className="text-xs font-medium text-gray-400">Testing strategy</p>
            <p className="text-sm text-gray-700">{plan.testingStrategy}</p>
          </div>
        )}
        {plan.keywordRecommendations?.length > 0 && (
          <div className="sm:col-span-2">
            <p className="text-xs font-medium text-gray-400">Keyword groups</p>
            {plan.keywordRecommendations.map((g, i) => (
              <div key={i} className="mt-1 text-sm text-gray-700">
                <span className="font-medium">{g.adGroupName}:</span>{' '}
                {g.keywords.map((k) => `${k.text} (${k.matchType.toLowerCase()})`).join(', ')}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Link href={planBuildHref('google', plan)} data-build-from-plan className="text-xs font-medium text-primary-600 hover:underline">
          Build a draft from this plan
        </Link>
        <button
          type="button"
          onClick={() => remove({ organizationId, planId: plan.id })}
          disabled={isLoading}
          className="text-xs font-medium text-gray-400 hover:text-danger-500"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

// `platform` (when the page already chose Meta or Google) limits the panel to that platform: its form, its plans and nothing of the other. Without it the panel keeps its own Meta | Google tabs.
export default function CampaignPlannerPanel({ platform: fixedPlatform } = {}) {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [ownPlatform, setPlatform] = useState('meta');
  const platform = fixedPlatform || ownPlatform;

  const [goalDescription, setGoalDescription] = useState('');
  const [budgetType, setBudgetType] = useState(''); // Meta plans only; deliberately empty so the person chooses
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState('INR');
  const [adAccountId, setAdAccountId] = useState('');

  const { data: metaPlansData, isLoading: metaPlansLoading } = useGetCampaignPlansQuery(activeOrganizationId, {
    skip: !activeOrganizationId || platform !== 'meta',
  });
  const { data: googlePlansData, isLoading: googlePlansLoading } = useGetGoogleCampaignPlansQuery(activeOrganizationId, {
    skip: !activeOrganizationId || platform !== 'google',
  });
  const { data: metaAccountsData } = useGetMetaAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: googleAccountsData } = useGetGoogleAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: dnaData } = useGetCreativeDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generateMeta, { isLoading: generatingMeta, error: metaError }] = useGenerateCampaignPlanMutation();
  const [generateGoogle, { isLoading: generatingGoogle, error: googleError }] = useGenerateGoogleCampaignPlanMutation();

  const plansLoading = platform === 'meta' ? metaPlansLoading : googlePlansLoading;
  if (plansLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const metaAccounts = (metaAccountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const googleAccounts = (googleAccountsData?.adAccounts || []).filter((a) => a.status === 'connected');
  const accounts = platform === 'meta' ? metaAccounts : googleAccounts;
  const plans = (platform === 'meta' ? metaPlansData?.plans : googlePlansData?.plans) || [];
  const generating = platform === 'meta' ? generatingMeta : generatingGoogle;
  const generateError = platform === 'meta' ? metaError : googleError;

  const handleGenerate = async (e) => {
    e.preventDefault();
    const payload = {
      organizationId: activeOrganizationId,
      goalDescription,
      ...(platform === 'meta' ? { budgetType } : {}),
      budgetAmount: Number(budgetAmount),
      budgetCurrency,
      adAccountId: adAccountId || undefined,
    };
    const result = platform === 'meta' ? await generateMeta(payload) : await generateGoogle(payload);
    if (result.data) {
      setGoalDescription('');
      setBudgetType('');
      setBudgetAmount('');
    }
  };

  return (
    <>
      <PanelHeader title={fixedPlatform ? `${fixedPlatform === 'google' ? 'Google' : 'Meta'} campaign plans` : 'AI Campaign Planner'} description="Describe your budget and goal — get a grounded, reviewable plan." />
      <p data-new-flow className="mt-2 text-sm text-gray-500">Creating a new campaign? The <Link href="/ads?create=campaign" className="font-medium text-primary-600 hover:underline">guided flow in Ads</Link> takes you from goal to draft in one place. This page keeps your saved plans.</p>
      <Notice message="This only produces a recommendation to review — nothing here creates a real campaign or spends money. That's a separate, later step you'll explicitly approve." />
      {dnaData?.reports?.length > 0 && (
        <div className="mt-3">
          <Notice message="This recommendation is also informed by your proven creative/ad-copy patterns from past performance." />
        </div>
      )}

      {!fixedPlatform && <PlatformTabs value={platform} onChange={setPlatform} />}

      <form onSubmit={handleGenerate} className="flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
        <TextArea
          id="goalDescription"
          label="What's your budget and goal?"
          placeholder="e.g. I have ₹1 lakh budget and want purchases"
          rows={3}
          value={goalDescription}
          onChange={(e) => setGoalDescription(e.target.value)}
          required
        />
        <div className="flex flex-wrap gap-4">
          {platform === 'meta' ? (
            <div className="w-full">
              <BudgetFields idPrefix="planBudget" budgetType={budgetType} onTypeChange={setBudgetType} budgetAmount={budgetAmount} onAmountChange={setBudgetAmount} currency={budgetCurrency} />
            </div>
          ) : (
            <div className="w-40">
              <TextField id="budgetAmount" label="Daily budget" type="number" value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} required />
            </div>
          )}
          <div className="w-32">
            <TextField
              id="budgetCurrency"
              label="Currency"
              value={budgetCurrency}
              onChange={(e) => setBudgetCurrency(e.target.value.toUpperCase())}
              maxLength={3}
              required
            />
          </div>
          {accounts.length > 0 && (
            <div className="w-64">
              <SelectField
                id="adAccountId"
                label="Ad account (optional)"
                options={['None', ...accounts.map((a) => a.name || a.metaAdAccountId || a.googleCustomerId)]}
                value={adAccountId ? accounts.find((a) => String(a.id) === adAccountId)?.name : 'None'}
                onChange={(e) => {
                  if (e.target.value === 'None') {
                    setAdAccountId('');
                    return;
                  }
                  const match = accounts.find((a) => (a.name || a.metaAdAccountId || a.googleCustomerId) === e.target.value);
                  setAdAccountId(match ? String(match.id) : '');
                }}
              />
            </div>
          )}
        </div>
        <FormError message={generateError?.data?.message} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" isLoading={generating} className="w-fit">
            Generate plan
          </Button>
          <CreditCost action="campaign_plan" />
        </div>
      </form>

      <div className="mt-8 flex flex-col gap-4">
        {plans.length === 0 ? (
          <p className="text-sm text-gray-400">No {platform === 'meta' ? 'Meta' : 'Google'} plans generated yet.</p>
        ) : platform === 'meta' ? (
          plans.map((plan) => <MetaPlanCard key={plan.id} plan={plan} organizationId={activeOrganizationId} />)
        ) : (
          plans.map((plan) => <GooglePlanCard key={plan.id} plan={plan} organizationId={activeOrganizationId} />)
        )}
      </div>
    </>
  );
}
