import { useSelector } from 'react-redux';
import {
  useGetOptimizationSettingsQuery,
  useUpdateOptimizationSettingMutation,
  useGetOptimizationActionsQuery,
  useApproveOptimizationActionMutation,
  useRejectOptimizationActionMutation,
  useGetActionOutcomesQuery,
  useMeasureActionOutcomesMutation,
} from '../../store/api/optimizationApi';
import AppLayout from '../../components/layout/AppLayout';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const ACTION_LABELS = {
  pause_ad: 'Pause underperforming ads',
  increase_budget: 'Increase winning budgets',
  decrease_budget: 'Decrease losing budgets',
  shift_budget: 'Shift budget to winners',
  refresh_creative: 'Flag creatives for refresh',
  launch_replacement: 'Launch replacement ads',
};
const APPROVAL_LEVELS = [
  { value: 'manual', label: 'Manual', description: 'Review and approve every action yourself' },
  { value: 'ai_recommends', label: 'AI recommends', description: 'AI proposes it, you decide' },
  { value: 'ai_executes', label: 'AI executes', description: 'AI acts automatically, within safety limits' },
];

const STATUS_STYLES = {
  proposed: 'bg-amber-50 text-amber-700',
  approved: 'bg-blue-50 text-blue-700',
  executed: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-gray-100 text-gray-400',
  failed: 'bg-danger-50 text-danger-600',
};

function SettingRow({ setting, organizationId }) {
  const [update, { isLoading, error }] = useUpdateOptimizationSettingMutation();

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium text-ink-900">{ACTION_LABELS[setting.actionType]}</p>
        {!setting.canAutoExecute && (
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">Always requires manual review</span>
        )}
      </div>
      <div className="flex gap-2">
        {APPROVAL_LEVELS.map((level) => {
          const disabled = level.value === 'ai_executes' && !setting.canAutoExecute;
          const active = setting.approvalLevel === level.value;
          return (
            <button
              key={level.value}
              type="button"
              disabled={disabled || isLoading}
              onClick={() => update({ organizationId, actionType: setting.actionType, approvalLevel: level.value })}
              title={disabled ? 'This action can never be fully automatic - it always requires manual review.' : level.description}
              className={`flex-1 rounded-lg border p-2 text-left text-xs transition ${
                active ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-500 hover:border-gray-300'
              } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
            >
              <p className="font-medium">{level.label}</p>
            </button>
          );
        })}
      </div>
      <FormError message={error?.data?.message} />
    </div>
  );
}

function ActionRow({ action, organizationId }) {
  const [approve, { isLoading: approving }] = useApproveOptimizationActionMutation();
  const [reject, { isLoading: rejecting }] = useRejectOptimizationActionMutation();

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="mb-1 flex items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[action.status]}`}>{action.status}</span>
        <span className="text-sm font-medium text-ink-900">{ACTION_LABELS[action.actionType] || action.actionType}</span>
        {action.executedAutonomously && <span className="text-xs text-gray-400">· automatic</span>}
        <span className="text-xs text-gray-400">· {action.anomaly?.campaign?.name || action.anomaly?.googleCampaign?.name}</span>
        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
          {action.platform === 'google' ? 'Google' : 'Meta'}
        </span>
      </div>
      <p className="text-sm text-gray-600">{action.description}</p>
      {action.errorMessage && <p className="mt-1 text-xs text-danger-500">{action.errorMessage}</p>}
      {action.status === 'proposed' && (
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={() => reject({ organizationId, actionId: action.id })}
            disabled={rejecting}
            className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-200"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={() => approve({ organizationId, actionId: action.id })}
            disabled={approving}
            className="rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-600"
          >
            {approving ? 'Running…' : 'Approve & run'}
          </button>
        </div>
      )}
    </div>
  );
}

const VERDICT_STYLE = {
  IMPROVED: 'bg-green-50 text-green-700',
  WORSENED: 'bg-red-50 text-red-700',
  NO_CLEAR_CHANGE: 'bg-gray-100 text-gray-600',
  INCONCLUSIVE: 'bg-amber-50 text-amber-700',
  PENDING: 'bg-blue-50 text-blue-700',
};
const VERDICT_LABEL = { IMPROVED: 'Improved afterwards', WORSENED: 'Got worse afterwards', NO_CLEAR_CHANGE: 'No clear change', INCONCLUSIVE: 'Could not be judged', PENDING: 'Waiting for 7 days of data' };

function OutcomesSection({ organizationId }) {
  const { data, isLoading } = useGetActionOutcomesQuery(organizationId, { skip: !organizationId });
  const [measure, { isLoading: measuring }] = useMeasureActionOutcomesMutation();
  return (
    <div className="mt-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-ink-900">What happened after each action</h2>
        <button type="button" disabled={measuring} onClick={() => measure(organizationId)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {measuring ? 'Measuring...' : 'Measure now'}
        </button>
      </div>
      {isLoading ? <Spinner /> : (
        <>
          <p className="mb-3 text-sm text-gray-500">{data?.summary}</p>
          {(data?.outcomes || []).length === 0 ? (
            <p className="text-sm text-gray-400">Nothing measured yet. An action is measured once 7 full days have passed after it ran.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.outcomes.map((o) => (
                <div key={o.id} className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${VERDICT_STYLE[o.verdict] || VERDICT_STYLE.INCONCLUSIVE}`}>{VERDICT_LABEL[o.verdict] || o.verdict}</span>
                    <span className="text-sm text-ink-900">{o.action?.description}</span>
                  </div>
                  {o.reasons.map((r) => <p key={r} className="mt-1 text-sm text-gray-600">{r}</p>)}
                  {o.caveats.length > 0 && <p className="mt-1 text-xs text-gray-400">{o.caveats.join(' ')}</p>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function OptimizationPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data: settingsData, isLoading: settingsLoading } = useGetOptimizationSettingsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: actionsData, isLoading: actionsLoading } = useGetOptimizationActionsQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (authLoading || workspaceLoading || settingsLoading || actionsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const settings = settingsData?.settings || [];
  const actions = actionsData?.actions || [];
  const proposedActions = actions.filter((a) => a.status === 'proposed');
  const historyActions = actions.filter((a) => a.status !== 'proposed');

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Automated Optimization</h1>
      <p className="mt-1 text-base text-gray-500">Choose how much autonomy AI has for each action, action by action.</p>
      <Notice message="Every action type defaults to manual. Turning on 'AI executes' is a deliberate opt-in, per action - launching replacement ads can never be fully automatic, it always needs your review, the same as building any new campaign." />

      <div className="mt-6">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Settings</h2>
        <div className="flex flex-col gap-2">
          {settings.map((s) => (
            <SettingRow key={s.actionType} setting={s} organizationId={activeOrganizationId} />
          ))}
        </div>
      </div>

      {proposedActions.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Awaiting your review</h2>
          <div className="flex flex-col gap-2">
            {proposedActions.map((a) => (
              <ActionRow key={a.id} action={a} organizationId={activeOrganizationId} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">History</h2>
        {historyActions.length === 0 ? (
          <p className="text-sm text-gray-400">No optimization actions yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {historyActions.map((a) => (
              <ActionRow key={a.id} action={a} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
      <OutcomesSection organizationId={activeOrganizationId} />
    </AppLayout>
  );
}
