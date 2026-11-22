import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetMarketingGoalsQuery, useCreateMarketingGoalMutation } from '../../store/api/marketingGoalApi';
import { PHASES, phaseOf, groupGoals } from '../../utils/goals';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import SelectField from '../../components/common/SelectField';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const METRICS = {
  revenue: { label: 'Revenue', unit: 'currency', note: 'Can auto check-in from your Meta Ads Dashboard once you have campaign data.' },
  customers: { label: 'Customers', unit: 'count', note: 'Not tracked automatically yet - update this one yourself when you check in.' },
  leads: { label: 'Leads', unit: 'count', note: 'Automatic tracking needs a connected CRM or lead source.' },
  roas: { label: 'ROAS', unit: 'x', note: 'Can auto check-in from your Meta Ads Dashboard once you have campaign data.' },
  cac: { label: 'CAC', unit: 'currency', note: 'Automatic tracking needs ad spend + customer data.' },
  website_traffic: { label: 'Website traffic', unit: 'visits', note: 'Not tracked automatically yet - update this one yourself when you check in.' },
  social_growth: { label: 'Social growth', unit: 'followers', note: 'Can auto check-in from your connected social accounts\' real follower counts.' },
  engagement: { label: 'Engagement', unit: '%', note: 'Can auto check-in from your Social Inbox\'s real comment/message volume.' },
};
const METRIC_OPTIONS = Object.entries(METRICS).map(([value, m]) => ({ value, label: m.label }));

function formatValue(value, unit, currency) {
  if (unit === 'currency') return `${currency} ${Number(value).toLocaleString()}`;
  if (unit === 'x') return `${value}x`;
  if (unit === '%') return `${value}%`;
  return Number(value).toLocaleString();
}

function GoalCard({ goal, currency }) {
  const meta = METRICS[goal.metric];
  const latest = goal.checkins?.[0];
  const progress = latest ? Math.min(100, Math.round((latest.actualValue / goal.targetValue) * 1000) / 10) : null;

  return (
    <Link href={`/marketing-goals/${goal.id}`} className="rounded-lg border border-gray-200 bg-white p-4 transition hover:border-primary-300">
      <div className="flex items-start justify-between gap-2">
        <p className="font-display text-sm font-semibold text-ink-900">{meta.label}</p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${PHASES[phaseOf(goal)][1]}`}>{PHASES[phaseOf(goal)][0]}</span>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Target: {formatValue(goal.targetValue, meta.unit, currency)}
        {goal.targetDate && ` by ${goal.targetDate}`}
      </p>
      {latest ? (
        <>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-primary-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-gray-500">
            {formatValue(latest.actualValue, meta.unit, currency)} logged · {progress}%
          </p>
        </>
      ) : (
        <p className="mt-3 text-xs text-gray-400">No progress logged yet</p>
      )}
    </Link>
  );
}

function GoalGroup({ title, hint, goals, currency }) {
  if (goals.length === 0) return null;
  return (
    <section className="mt-8">
      {title && <h2 className="font-display text-base font-semibold text-ink-900">{title}</h2>}
      {hint && <p className="mt-1 text-sm text-gray-500">{hint}</p>}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {goals.map((goal) => (
          <GoalCard key={goal.id} goal={goal} currency={currency} />
        ))}
      </div>
    </section>
  );
}

export default function MarketingGoalsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [metric, setMetric] = useState('revenue');
  const [targetValue, setTargetValue] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const { data, isLoading: goalsLoading } = useGetMarketingGoalsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [createGoal, { isLoading: creating, error: createError }] = useCreateMarketingGoalMutation();

  if (authLoading || workspaceLoading || goalsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const goals = data?.goals || [];
  const groups = groupGoals(goals);
  const currency = orgData?.organization?.currency || '';

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await createGoal({
        organizationId: activeOrganizationId,
        metric,
        targetValue: Number(targetValue),
        targetDate: targetDate || null,
      }).unwrap();
      setTargetValue('');
      setTargetDate('');
    } catch {
      // surfaced via createError
    }
  };

  return (
    <AppLayout>
      <PageHeader title="Marketing goals" description="Set targets and log progress. The AI plans around the goals that are current today, so finish or archive the ones you are done with." />

      <div className="mt-6 max-w-4xl rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="mb-4 font-display text-base font-semibold text-ink-900">Add a goal</h2>
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-4">
          <div className="w-48">
            <SelectField
              id="metric"
              label="Metric"
              options={METRIC_OPTIONS.map((m) => m.label)}
              value={METRICS[metric].label}
              onChange={(e) => {
                const match = METRIC_OPTIONS.find((m) => m.label === e.target.value);
                setMetric(match?.value || 'revenue');
              }}
            />
          </div>
          <div className="w-40">
            <TextField
              id="targetValue"
              type="number"
              label={`Target (${METRICS[metric].unit})`}
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              required
            />
          </div>
          <div className="w-44">
            <TextField
              id="targetDate"
              type="date"
              label="Target date (optional)"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
          <Button type="submit" isLoading={creating} className="mb-0.5">
            Add goal
          </Button>
        </form>
        <FormError message={createError?.data?.message} />
        <p className="mt-3 text-xs text-gray-400">{METRICS[metric].note}</p>
      </div>

      {goals.length === 0 && <p className="mt-8 text-sm text-gray-500">No goals yet. Add one above.</p>}
      <GoalGroup title="Current" hint="The AI uses these (up to three, nearest deadline first) when it plans." goals={groups.live} currency={currency} />
      <GoalGroup title="Needs a decision or finished" hint="Ended, paused or completed. The AI no longer uses these." goals={groups.finished} currency={currency} />
      {groups.archived.length > 0 && (
        <div className="mt-8">
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-sm font-medium text-gray-500 hover:text-gray-700">
            {showArchived ? 'Hide' : 'Show'} archived ({groups.archived.length})
          </button>
          {showArchived && <GoalGroup title="" goals={groups.archived} currency={currency} />}
        </div>
      )}
    </AppLayout>
  );
}
