import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetOptimizationSettingsQuery,
  useGetOptimizationThresholdsQuery,
  useUpdateOptimizationSettingMutation,
  useGetOptimizationActionsQuery,
  useApproveOptimizationActionMutation,
  useRejectOptimizationActionMutation,
  useGetActionOutcomesQuery,
  useMeasureActionOutcomesMutation,
} from '../../store/api/optimizationApi';
import { useGetOptimizationReviewsQuery } from '../../store/api/anomalyDetectionApi';
import RecommendationCard from '../../components/common/RecommendationCard';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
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
      <div className="flex flex-col gap-2 sm:flex-row">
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
              aria-pressed={active}
              className={`flex-1 rounded-lg border p-3 text-left text-sm transition ${
                active ? 'border-primary-500 bg-primary-50 text-primary-700 ring-1 ring-primary-500' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
              } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
            >
              <p className="font-semibold">{level.label}</p>
              <p className={`mt-0.5 text-xs font-normal leading-snug ${active ? 'text-primary-700/80' : 'text-gray-500'}`}>{level.description}</p>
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

const OUTCOME_STYLES = {
  no_action: { badge: 'bg-green-100 text-green-700', label: 'No action needed' },
  action_recommended: { badge: 'bg-amber-100 text-amber-700', label: 'Action recommended' },
  observing: { badge: 'bg-blue-100 text-blue-700', label: 'Observing' },
  insufficient_data: { badge: 'bg-gray-100 text-gray-600', label: 'Not enough data yet' },
};
const CHECK_MARK = { ok: '✓', attention: '!', watch: '•', unknown: '?' };
const CHECK_STYLE = { ok: 'text-green-600', attention: 'text-red-600', watch: 'text-amber-600', unknown: 'text-gray-400' };

// "Do nothing" is a result, not silence: every reviewed campaign shows its outcome and the checks behind it.
function ReviewRow({ review }) {
  const [open, setOpen] = useState(review.outcome !== 'no_action');
  const gate = review.stats?.gate;
  const style = OUTCOME_STYLES[review.outcome] || OUTCOME_STYLES.insufficient_data;
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-ink-900">
            {review.campaignName} <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">{review.platform === 'google' ? 'Google' : 'Meta'}</span>
          </p>
          <p className="text-xs text-gray-500">
            {style.label} since {new Date(review.outcomeSince).toLocaleDateString()} · last checked {new Date(review.reviewedAt).toLocaleString()}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${style.badge}`}>{style.label}</span>
      </div>
      <p className="mt-2 text-sm text-ink-900">{review.headline}</p>
      <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-xs font-medium text-primary-600 hover:text-primary-700">
        {open ? 'Hide details' : 'Show the checks'}
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-3">
          <p className="text-xs text-gray-600">{review.reason}</p>
          {gate && gate.state !== 'allowed' && gate.checks?.length > 0 && (
            <div className="rounded-lg bg-gray-50 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Evidence collected since the last change{gate.stableSince ? ` (${new Date(gate.stableSince).toLocaleDateString()})` : ''}</p>
              <ul className="mt-1 flex flex-col gap-1 text-xs text-gray-700">
                {gate.checks.map((c) => (
                  <li key={c.key}>
                    <span className={`mr-1.5 font-bold ${c.met === false ? 'text-amber-600' : c.met ? 'text-green-600' : 'text-gray-400'}`}>{c.met === false ? '…' : c.met ? '✓' : '?'}</span>
                    {c.label}: {Number(c.have).toLocaleString()}{c.need != null ? ` of ${Number(c.need).toLocaleString()} needed` : ' (budget unknown)'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="flex flex-col gap-1 text-xs text-gray-700">
            {(review.checks || []).map((c) => (
              <li key={c.key}>
                <span className={`mr-1.5 font-bold ${CHECK_STYLE[c.status]}`}>{CHECK_MARK[c.status]}</span>
                {c.detail}
              </li>
            ))}
          </ul>
          {(review.issues || []).map((issue) => (
            <div key={issue.id}>
              <p className="text-xs font-medium text-ink-900">{issue.recommendationText || issue.explanation}</p>
              {issue.recommendationDetail && (
                <div className="mt-1">
                  <RecommendationCard confidence={issue.recommendationDetail.confidence} risk={issue.recommendationDetail.risk} evidence={issue.recommendationDetail.evidence} reason={issue.recommendationDetail.reason} compact />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The rules, as enforced: how long the optimizer waits and how much evidence it needs before it may change anything.
function ThresholdsPanel({ organizationId }) {
  const [open, setOpen] = useState(false);
  const { data } = useGetOptimizationThresholdsQuery(organizationId, { skip: !organizationId || !open });
  return (
    <div className="mt-8">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-sm font-medium text-primary-600 hover:text-primary-700">
        {open ? 'Hide' : 'When is the optimizer allowed to change something?'}
      </button>
      {open && data && (
        <div className="mt-3 rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-700">
            A new campaign is only observed for its first {data.learningPeriodDays} days. After any change the optimizer makes, the campaign is left alone again, and only data collected
            after that change counts. A change made because a number moved must also be statistically real (p &lt; {data.significanceAlpha}), not chance. Budget changes are capped at {data.maxBudgetStepPercent}% a step.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs text-gray-700">
              <thead>
                <tr className="text-gray-400">
                  <th className="py-1 pr-3 font-medium">Change</th>
                  <th className="py-1 pr-3 font-medium">Wait after last change</th>
                  <th className="py-1 pr-3 font-medium">Days of data</th>
                  <th className="py-1 pr-3 font-medium">Impressions</th>
                  <th className="py-1 pr-3 font-medium">Clicks</th>
                  <th className="py-1 pr-3 font-medium">Spend</th>
                  <th className="py-1 pr-3 font-medium">Conversions</th>
                  <th className="py-1 font-medium">Must be significant</th>
                </tr>
              </thead>
              <tbody>
                {data.actions.map((a) => (
                  <tr key={a.key} className="border-t border-gray-100">
                    <td className="py-1.5 pr-3 font-medium text-ink-900">{a.label}</td>
                    <td className="py-1.5 pr-3">{a.cooldownDays} days</td>
                    <td className="py-1.5 pr-3">{a.minDays}</td>
                    <td className="py-1.5 pr-3">{a.minImpressions.toLocaleString()}</td>
                    <td className="py-1.5 pr-3">{a.minClicks}</td>
                    <td className="py-1.5 pr-3">{a.minSpendBudgets}x daily budget</td>
                    <td className="py-1.5 pr-3">{a.minConversions || '-'}</td>
                    <td className="py-1.5">{a.requiresSignificance ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function CampaignReviews({ organizationId }) {
  const { data, isLoading } = useGetOptimizationReviewsQuery(organizationId, { skip: !organizationId });
  if (isLoading) return null;
  const reviews = data?.reviews || [];
  const summary = data?.summary || {};
  return (
    <div className="mt-8">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Campaign reviews</h2>
      <p className="mb-3 text-xs text-gray-500">
        Changing nothing is a valid result. Each campaign is checked and shows its outcome with the numbers behind it
        {reviews.length > 0 && <> · {summary.no_action || 0} need no action, {summary.action_recommended || 0} need a decision, {summary.observing || 0} being observed, {summary.insufficient_data || 0} have too little data</>}.
      </p>
      {reviews.length === 0 ? (
        <p className="text-sm text-gray-400">No campaign has been reviewed yet. Reviews appear after the next detection run.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {reviews.map((r) => (
            <ReviewRow key={r.id} review={r} />
          ))}
        </div>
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
      <PageHeader title="Automated Optimization" description="Choose how much autonomy AI has for each action, action by action." />
      <Notice message="Every action type defaults to manual. Turning on 'AI executes' is a deliberate opt-in, per action - launching replacement ads can never be fully automatic, it always needs your review, the same as building any new campaign." />

      <div className="mt-6">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Settings</h2>
        <div className="flex flex-col gap-2">
          {settings.map((s) => (
            <SettingRow key={s.actionType} setting={s} organizationId={activeOrganizationId} />
          ))}
        </div>
      </div>

      <CampaignReviews organizationId={activeOrganizationId} />
      <ThresholdsPanel organizationId={activeOrganizationId} />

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
