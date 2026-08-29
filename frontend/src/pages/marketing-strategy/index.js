import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGenerateMarketingStrategyMutation,
  useGetMarketingStrategiesQuery,
  useDeleteMarketingStrategyMutation,
} from '../../store/api/marketingStrategyApi';
import { useCreateMarketingGoalMutation } from '../../store/api/marketingGoalApi';
import AppLayout from '../../components/layout/AppLayout';
import Modal from '../../components/common/Modal';
import TextField from '../../components/common/TextField';
import SelectField from '../../components/common/SelectField';
import TextArea from '../../components/common/TextArea';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const METRIC_OPTIONS = [
  { value: 'revenue', label: 'Revenue', keywords: ['revenue', 'sales', 'income'] },
  { value: 'customers', label: 'Customers', keywords: ['customer', 'buyer'] },
  { value: 'leads', label: 'Leads', keywords: ['lead', 'signup', 'sign-up'] },
  { value: 'roas', label: 'ROAS', keywords: ['roas', 'return on ad spend'] },
  { value: 'cac', label: 'CAC', keywords: ['cac', 'acquisition cost'] },
  { value: 'website_traffic', label: 'Website traffic', keywords: ['traffic', 'visit', 'session'] },
  { value: 'social_growth', label: 'Social growth', keywords: ['follower', 'social', 'subscriber'] },
  { value: 'engagement', label: 'Engagement', keywords: ['engagement', 'like', 'comment', 'share'] },
];

// Best-effort mapping from a free-text KPI metric name to one of the fixed
// goal-tracking metrics - the two systems don't share a schema, so this is
// a starting guess for the user to confirm or correct, not a guarantee.
function guessMetric(kpiMetricText) {
  const lower = (kpiMetricText || '').toLowerCase();
  const match = METRIC_OPTIONS.find((m) => m.keywords.some((k) => lower.includes(k)));
  return match?.value || 'revenue';
}

// Best-effort numeric extraction from a free-text target (e.g. "₹50 lakh by
// month 6" -> 5000000, "3.5x" -> 3.5) - handles the common "lakh"/"crore"
// Indian numbering shorthand since example goals in this app use it.
function guessTargetValue(targetText) {
  if (!targetText) return '';
  const lower = targetText.toLowerCase();
  const numberMatch = lower.match(/[\d,]+\.?\d*/);
  if (!numberMatch) return '';
  let value = parseFloat(numberMatch[0].replace(/,/g, ''));
  if (lower.includes('crore')) value *= 10000000;
  else if (lower.includes('lakh')) value *= 100000;
  else if (lower.includes('k') && !lower.includes('lakh')) value *= 1000;
  return value;
}

function TrackGoalModal({ kpi, onClose, organizationId }) {
  const [metric, setMetric] = useState(() => (kpi ? guessMetric(kpi.metric) : 'revenue'));
  const [targetValue, setTargetValue] = useState(() => (kpi ? guessTargetValue(kpi.target) : ''));
  const [targetDate, setTargetDate] = useState('');
  const [createGoal, { isLoading, isSuccess, error }] = useCreateMarketingGoalMutation();

  if (!kpi) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await createGoal({
        organizationId,
        metric,
        targetValue: Number(targetValue),
        targetDate: targetDate || null,
      }).unwrap();
    } catch {
      // surfaced via error
    }
  };

  return (
    <Modal isOpen={!!kpi} onClose={onClose} title="Track this as a goal">
      <p className="mb-4 text-sm text-gray-400">
        From KPI: <span className="font-medium text-ink-900">{kpi.metric}</span> — {kpi.target}. The
        metric and target below are a best guess — adjust before saving, since KPI text and tracked
        goals don&apos;t share an exact format.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormError message={error?.data?.message} />
        <SelectField
          id="metric"
          label="Metric"
          options={METRIC_OPTIONS.map((m) => m.label)}
          value={METRIC_OPTIONS.find((m) => m.value === metric)?.label}
          onChange={(e) => {
            const match = METRIC_OPTIONS.find((m) => m.label === e.target.value);
            setMetric(match?.value || 'revenue');
          }}
        />
        <TextField
          id="targetValue"
          type="number"
          label="Target value"
          value={targetValue}
          onChange={(e) => setTargetValue(e.target.value)}
          required
        />
        <TextField
          id="targetDate"
          type="date"
          label="Target date (optional)"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
        />
        {isSuccess ? (
          <Notice message="Goal created — find it under Marketing Goals." />
        ) : (
          <Button type="submit" isLoading={isLoading} className="w-fit">
            Create tracked goal
          </Button>
        )}
      </form>
    </Modal>
  );
}

function StrategyView({ record, onDelete, deleting, organizationId }) {
  const [trackingKpi, setTrackingKpi] = useState(null);
  const s = record.strategy;
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400">Goal</p>
          <p className="mt-1 font-display text-base font-semibold text-ink-900">{record.goal}</p>
          <p className="mt-1 text-xs text-gray-400">{new Date(record.createdAt).toLocaleString()}</p>
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(record.id)}
            disabled={deleting}
            className="shrink-0 text-xs font-medium text-gray-400 hover:text-danger-500"
          >
            Delete
          </button>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <p className="text-sm font-medium text-ink-900">Marketing objectives</p>
          <ul className="mt-1 list-disc pl-4 text-sm text-gray-600">
            {(s.marketingObjectives || []).map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Target audience</p>
          <p className="mt-1 text-sm text-gray-600">{s.targetAudience}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Positioning</p>
          <p className="mt-1 text-sm text-gray-600">{s.positioning}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Channels</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(s.channels || []).map((c, i) => (
              <span key={i} className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">
                {c}
              </span>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Content strategy</p>
          <p className="mt-1 text-sm text-gray-600">{s.contentStrategy}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Advertising strategy</p>
          <p className="mt-1 text-sm text-gray-600">{s.advertisingStrategy}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Budget allocation</p>
          <p className="mt-1 text-sm text-gray-600">{s.budgetAllocation}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Customer acquisition</p>
          <p className="mt-1 text-sm text-gray-600">{s.customerAcquisitionStrategy}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">Retention strategy</p>
          <p className="mt-1 text-sm text-gray-600">{s.retentionStrategy}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-ink-900">KPIs</p>
          <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
            {(s.kpis || []).map((k, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span>
                  <span className="font-medium text-ink-900">{k.metric}:</span> {k.target}
                </span>
                <button
                  type="button"
                  onClick={() => setTrackingKpi(k)}
                  className="shrink-0 text-xs font-medium text-primary-600 hover:underline"
                >
                  Track this goal
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="sm:col-span-2">
          <p className="text-sm font-medium text-ink-900">Testing strategy</p>
          <p className="mt-1 text-sm text-gray-600">{s.testingStrategy}</p>
        </div>
      </div>

      <p className="mt-5 text-xs text-gray-400">
        Advertising and budget sections are a reasoned starting plan — no ad account or campaign history
        is connected yet to base them on.
      </p>

      <TrackGoalModal kpi={trackingKpi} onClose={() => setTrackingKpi(null)} organizationId={organizationId} />
    </div>
  );
}

export default function MarketingStrategyPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [goal, setGoal] = useState('');

  const { data, isLoading: strategiesLoading } = useGetMarketingStrategiesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateMarketingStrategyMutation();
  const [deleteStrategy, { isLoading: deleting }] = useDeleteMarketingStrategyMutation();

  if (authLoading || workspaceLoading || strategiesLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const strategies = data?.strategies || [];
  const latest = strategies[0];
  const older = strategies.slice(1);

  const handleGenerate = async (e) => {
    e.preventDefault();
    try {
      await generate({ organizationId: activeOrganizationId, goal }).unwrap();
      setGoal('');
    } catch {
      // surfaced via generateError
    }
  };

  const handleDelete = async (strategyId) => {
    if (!window.confirm('Delete this strategy? This cannot be undone.')) return;
    await deleteStrategy({ organizationId: activeOrganizationId, strategyId });
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">AI marketing strategist</h1>
      <p className="mt-1 text-sm text-gray-500">
        Enter a goal and get a full marketing strategy, grounded in your brand, products, personas,
        competitor insights, and customer feedback — wherever those exist.
      </p>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <FormError message={generateError?.data?.message} />
          <TextArea
            id="goal"
            label="Your goal"
            rows={2}
            placeholder="e.g. Generate ₹50 lakh revenue in six months."
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            required
          />
          <Button type="submit" isLoading={generating} className="w-fit">
            Generate strategy
          </Button>
        </form>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Current strategy</h2>
        {latest ? (
          <StrategyView record={latest} onDelete={handleDelete} deleting={deleting} organizationId={activeOrganizationId} />
        ) : (
          <p className="text-sm text-gray-400">No strategy yet — enter a goal above and generate one.</p>
        )}
      </div>

      {older.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Previous strategies</h2>
          <div className="flex flex-col gap-4">
            {older.map((record) => (
              <StrategyView key={record.id} record={record} onDelete={handleDelete} deleting={deleting} organizationId={activeOrganizationId} />
            ))}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
