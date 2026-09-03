import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetCampaignPlansQuery,
  useGenerateCampaignPlanMutation,
  useDeleteCampaignPlanMutation,
} from '../../store/api/campaignPlannerApi';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetCreativeDnaReportsQuery } from '../../store/api/creativeDnaApi';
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

const OBJECTIVE_LABELS = {
  OUTCOME_AWARENESS: 'Awareness',
  OUTCOME_TRAFFIC: 'Traffic',
  OUTCOME_ENGAGEMENT: 'Engagement',
  OUTCOME_LEADS: 'Leads',
  OUTCOME_APP_PROMOTION: 'App Promotion',
  OUTCOME_SALES: 'Sales',
};

function PlanCard({ plan, organizationId }) {
  const [remove, { isLoading }] = useDeleteCampaignPlanMutation();
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="text-sm text-gray-500">&ldquo;{plan.goalDescription}&rdquo;</p>
          <p className="mt-1 text-xs text-gray-400">
            Budget: {plan.budgetAmount} {plan.budgetCurrency}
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
            <p className="text-sm text-gray-700">{plan.budgetAllocation}</p>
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

      <button
        type="button"
        onClick={() => remove({ organizationId, planId: plan.id })}
        disabled={isLoading}
        className="mt-4 text-xs font-medium text-gray-400 hover:text-danger-500"
      >
        Delete
      </button>
    </div>
  );
}

export default function CampaignPlannerPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [goalDescription, setGoalDescription] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState('INR');
  const [adAccountId, setAdAccountId] = useState('');

  const { data: plansData, isLoading: plansLoading } = useGetCampaignPlansQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: accountsData } = useGetMetaAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: dnaData } = useGetCreativeDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCampaignPlanMutation();

  if (authLoading || workspaceLoading || plansLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const plans = plansData?.plans || [];
  const accounts = (accountsData?.adAccounts || []).filter((a) => a.status === 'connected');

  const handleGenerate = async (e) => {
    e.preventDefault();
    const result = await generate({
      organizationId: activeOrganizationId,
      goalDescription,
      budgetAmount: Number(budgetAmount),
      budgetCurrency,
      adAccountId: adAccountId || undefined,
    });
    if (result.data) {
      setGoalDescription('');
      setBudgetAmount('');
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">AI Campaign Planner</h1>
      <p className="mt-1 text-base text-gray-500">Describe your budget and goal — get a grounded, reviewable plan.</p>
      <Notice message="This only produces a recommendation to review — nothing here creates a real campaign or spends money. That's a separate, later step you'll explicitly approve." />
      {dnaData?.reports?.length > 0 && (
        <div className="mt-3">
          <Notice message="This recommendation is also informed by your Creative DNA — the proven patterns from your own past-performing ads." />
        </div>
      )}

      <form onSubmit={handleGenerate} className="mt-6 flex flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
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
          <div className="w-40">
            <TextField
              id="budgetAmount"
              label="Budget amount"
              type="number"
              value={budgetAmount}
              onChange={(e) => setBudgetAmount(e.target.value)}
              required
            />
          </div>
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
                options={['None', ...accounts.map((a) => a.name || a.metaAdAccountId)]}
                value={adAccountId ? accounts.find((a) => String(a.id) === adAccountId)?.name : 'None'}
                onChange={(e) => {
                  if (e.target.value === 'None') {
                    setAdAccountId('');
                    return;
                  }
                  const match = accounts.find((a) => (a.name || a.metaAdAccountId) === e.target.value);
                  setAdAccountId(match ? String(match.id) : '');
                }}
              />
            </div>
          )}
        </div>
        <FormError message={generateError?.data?.message} />
        <Button type="submit" isLoading={generating} className="w-fit">
          Generate plan
        </Button>
      </form>

      <div className="mt-8 flex flex-col gap-4">
        {plans.length === 0 ? (
          <p className="text-sm text-gray-400">No plans generated yet.</p>
        ) : (
          plans.map((plan) => <PlanCard key={plan.id} plan={plan} organizationId={activeOrganizationId} />)
        )}
      </div>
    </AppLayout>
  );
}
