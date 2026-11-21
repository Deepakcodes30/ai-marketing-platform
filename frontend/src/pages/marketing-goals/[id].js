import { useState } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetMarketingGoalQuery,
  useAddGoalCheckinMutation,
  useAddAutoGoalCheckinMutation,
  useDeleteMarketingGoalMutation,
  useUpdateMarketingGoalMutation,
} from '../../store/api/marketingGoalApi';
import { PHASES, phaseOf, phaseNote, statusActions } from '../../utils/goals';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import TextField from '../../components/common/TextField';
import TextArea from '../../components/common/TextArea';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const METRIC_LABELS = {
  revenue: 'Revenue',
  customers: 'Customers',
  leads: 'Leads',
  roas: 'ROAS',
  cac: 'CAC',
  website_traffic: 'Website traffic',
  social_growth: 'Social growth',
  engagement: 'Engagement',
};
const METRIC_UNITS = {
  revenue: 'currency',
  customers: 'count',
  leads: 'count',
  roas: 'x',
  cac: 'currency',
  website_traffic: 'visits',
  social_growth: 'followers',
  engagement: '%',
};

function formatValue(value, unit, currency) {
  if (unit === 'currency') return `${currency} ${Number(value).toLocaleString()}`;
  if (unit === 'x') return `${value}x`;
  if (unit === '%') return `${value}%`;
  return Number(value).toLocaleString();
}

export default function MarketingGoalDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [actualValue, setActualValue] = useState('');
  const [note, setNote] = useState('');
  const [newDate, setNewDate] = useState('');

  const { data, isLoading: goalLoading } = useGetMarketingGoalQuery(
    { organizationId: activeOrganizationId, goalId: id },
    { skip: !activeOrganizationId || !id }
  );
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [addCheckin, { isLoading: adding, error: addError }] = useAddGoalCheckinMutation();
  const [addAutoCheckin, { isLoading: autoAdding, error: autoAddError }] = useAddAutoGoalCheckinMutation();
  const [deleteGoal, { isLoading: deleting }] = useDeleteMarketingGoalMutation();
  const [updateGoal, { isLoading: updating, error: updateError }] = useUpdateMarketingGoalMutation();

  if (authLoading || workspaceLoading || goalLoading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const goal = data.goal;
  const unit = METRIC_UNITS[goal.metric];
  const currency = orgData?.organization?.currency || '';
  const checkins = goal.checkins || [];
  const latest = checkins[0];
  const progress = latest ? Math.min(100, Math.round((latest.actualValue / goal.targetValue) * 1000) / 10) : null;

  const handleLog = async (e) => {
    e.preventDefault();
    try {
      await addCheckin({
        organizationId: activeOrganizationId,
        goalId: id,
        actualValue: Number(actualValue),
        note: note || undefined,
      }).unwrap();
      setActualValue('');
      setNote('');
    } catch {
      // surfaced via addError
    }
  };

  const phase = phaseOf(goal);
  const actions = statusActions(phase);
  const setStatus = (status) => updateGoal({ organizationId: activeOrganizationId, goalId: id, status });
  const extendDate = async () => {
    if (!newDate) return;
    try {
      await updateGoal({ organizationId: activeOrganizationId, goalId: id, targetDate: newDate }).unwrap();
      setNewDate('');
    } catch {
      // surfaced via updateError
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this goal and all its logged progress? This cannot be undone.')) return;
    await deleteGoal({ organizationId: activeOrganizationId, goalId: id });
    router.push('/marketing-goals');
  };

  return (
    <AppLayout>
      <PageHeader title={METRIC_LABELS[goal.metric]} description={`Target: ${formatValue(goal.targetValue, unit, currency)}${goal.targetDate ? ` by ${goal.targetDate}` : ''}`} primary={{ label: actions.primary.label, onClick: () => setStatus(actions.primary.status), disabled: updating }}
        secondary={[...actions.secondary.map((a) => ({ label: a.label, onClick: () => setStatus(a.status), disabled: updating })), { label: 'Delete goal', onClick: handleDelete, disabled: deleting }]}
      />

      <div className="mt-2 max-w-4xl">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PHASES[phase][1]}`}>{PHASES[phase][0]}</span>
          <p className="text-sm text-gray-500">{phaseNote(phase)}</p>
        </div>
        <FormError message={updateError?.data?.message} />
        {(phase === 'ended' || phase === 'current') && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="w-44">
              <TextField id="newTargetDate" type="date" label={phase === 'ended' ? 'New target date' : 'Change target date'} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            </div>
            <Button type="button" onClick={extendDate} isLoading={updating} disabled={!newDate} className="mb-0.5">
              Save date
            </Button>
          </div>
        )}
      </div>

      {latest && (
        <div className="mt-6 max-w-4xl rounded-lg border border-gray-200 bg-white p-5">
          <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-primary-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-2 text-sm text-gray-600">
            {formatValue(latest.actualValue, unit, currency)} of {formatValue(goal.targetValue, unit, currency)} —{' '}
            {progress}%
          </p>
        </div>
      )}

      <div className="mt-8 grid max-w-4xl grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-4 font-display text-base font-semibold text-ink-900">Log progress</h2>
          <form onSubmit={handleLog} className="flex flex-col gap-4">
            <FormError message={addError?.data?.message} />
            <TextField
              id="actualValue"
              type="number"
              label={`Actual value (${unit})`}
              value={actualValue}
              onChange={(e) => setActualValue(e.target.value)}
              required
            />
            <TextArea id="note" label="Note (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <Button type="submit" isLoading={adding} className="w-fit">
              Log check-in
            </Button>
          </form>

          {['engagement', 'social_growth', 'revenue', 'roas'].includes(goal.metric) && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="mb-2 text-xs text-gray-500">
                {
                  {
                    engagement: 'Or record real numbers straight from your Social Inbox (comments + messages, last 30 days) instead of typing a guess.',
                    social_growth: 'Or record real follower growth from your connected accounts (last 30 days) instead of typing a guess.',
                    revenue: 'Or record real tracked revenue from your Meta Ads Dashboard instead of typing a guess.',
                    roas: 'Or record real ROAS from your Meta Ads Dashboard instead of typing a guess.',
                  }[goal.metric]
                }
              </p>
              <FormError message={autoAddError?.data?.message} />
              <button
                type="button"
                onClick={() => addAutoCheckin({ organizationId: activeOrganizationId, goalId: id, periodDays: 30 })}
                disabled={autoAdding}
                className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
              >
                {
                  {
                    engagement: 'Auto check-in from real Inbox data',
                    social_growth: 'Auto check-in from real follower counts',
                    revenue: 'Auto check-in from Meta Ads Dashboard',
                    roas: 'Auto check-in from Meta Ads Dashboard',
                  }[goal.metric]
                }
              </button>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-4 font-display text-base font-semibold text-ink-900">History</h2>
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {checkins.length === 0 && <p className="text-sm text-gray-400">No check-ins logged yet.</p>}
            {checkins.map((c) => (
              <div key={c.id} className="rounded-lg bg-gray-50 p-2.5">
                <p className="text-sm text-gray-700">
                  {formatValue(c.actualValue, unit, currency)}{' '}
                  <span className="text-xs text-gray-400">— {c.recordedAt}</span>
                </p>
                {c.note && <p className="mt-0.5 text-xs text-gray-500">{c.note}</p>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppLayout>
  );
}
