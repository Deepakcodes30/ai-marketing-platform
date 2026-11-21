import { useState } from 'react';
import { useCreateMarketingGoalMutation } from '../../store/api/marketingGoalApi';
import Modal from '../common/Modal';
import TextField from '../common/TextField';
import SelectField from '../common/SelectField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import { METRIC_OPTIONS, guessMetric, guessTargetValue } from '../../utils/strategy';

function TrackGoalModal({ kpi, onClose, organizationId }) {
  const [metric, setMetric] = useState(() => (kpi ? guessMetric(kpi.metric) : 'revenue'));
  const [targetValue, setTargetValue] = useState(() => (kpi ? guessTargetValue(kpi.target) : ''));
  const [targetDate, setTargetDate] = useState('');
  const [createGoal, { isLoading, isSuccess, error }] = useCreateMarketingGoalMutation();

  if (!kpi) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await createGoal({ organizationId, metric, targetValue: Number(targetValue), targetDate: targetDate || null }).unwrap();
    } catch {
      // surfaced via error
    }
  };

  return (
    <Modal isOpen={!!kpi} onClose={onClose} title="Track this as a goal">
      <p className="mb-4 text-sm text-gray-400">
        From KPI: <span className="font-medium text-ink-900">{kpi.metric}</span> — {kpi.target}. The metric and target below are a best guess — adjust before saving, since KPI text and tracked goals don&apos;t share an exact format.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormError message={error?.data?.message} />
        <SelectField
          id="metric"
          label="Metric"
          options={METRIC_OPTIONS.map((m) => m.label)}
          value={METRIC_OPTIONS.find((m) => m.value === metric)?.label}
          onChange={(e) => setMetric(METRIC_OPTIONS.find((m) => m.label === e.target.value)?.value || 'revenue')}
        />
        <TextField id="targetValue" type="number" label="Target value" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} required />
        <TextField id="targetDate" type="date" label="Target date (optional)" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        {isSuccess ? <Notice message="Goal created — find it under Marketing Goals." /> : <Button type="submit" isLoading={isLoading} className="w-fit">Create tracked goal</Button>}
      </form>
    </Modal>
  );
}

const Block = ({ title, children, wide }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <p className="text-sm font-medium text-ink-900">{title}</p>
    {children}
  </div>
);
const Text = ({ children }) => <p className="mt-1 text-sm text-gray-600">{children}</p>;

// The marketing section of a Strategy version. `trackable` turns on "Track this goal" next to each KPI (not for old versions shown read-only).
export default function MarketingStrategyView({ strategy: s, goal, organizationId, trackable = true }) {
  const [trackingKpi, setTrackingKpi] = useState(null);
  if (!s) return null;
  return (
    <div>
      {goal && (
        <div className="mb-4">
          <p className="text-xs uppercase tracking-wide text-gray-400">Goal this was made for</p>
          <p className="mt-1 font-display text-base font-semibold text-ink-900">{goal}</p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Block title="Marketing objectives">
          <ul className="mt-1 list-disc pl-4 text-sm text-gray-600">{(s.marketingObjectives || []).map((o, i) => <li key={i}>{o}</li>)}</ul>
        </Block>
        <Block title="Target audience"><Text>{s.targetAudience}</Text></Block>
        <Block title="Positioning"><Text>{s.positioning}</Text></Block>
        <Block title="Channels">
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(s.channels || []).map((c, i) => <span key={i} className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">{c}</span>)}
          </div>
        </Block>
        <Block title="Content approach"><Text>{s.contentStrategy}</Text></Block>
        <Block title="Advertising strategy"><Text>{s.advertisingStrategy}</Text></Block>
        <Block title="Budget allocation"><Text>{s.budgetAllocation}</Text></Block>
        <Block title="Customer acquisition"><Text>{s.customerAcquisitionStrategy}</Text></Block>
        <Block title="Retention strategy"><Text>{s.retentionStrategy}</Text></Block>
        <Block title="KPIs">
          <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
            {(s.kpis || []).map((k, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span><span className="font-medium text-ink-900">{k.metric}:</span> {k.target}</span>
                {trackable && <button type="button" onClick={() => setTrackingKpi(k)} className="shrink-0 text-xs font-medium text-primary-600 hover:underline">Track this goal</button>}
              </li>
            ))}
          </ul>
        </Block>
        <Block title="Testing strategy" wide><Text>{s.testingStrategy}</Text></Block>
      </div>
      <p className="mt-5 text-xs text-gray-400">The advertising and budget parts are a reasoned plan to test and refine. Check them against your real results as they build up.</p>
      {trackable && <TrackGoalModal kpi={trackingKpi} onClose={() => setTrackingKpi(null)} organizationId={organizationId} />}
    </div>
  );
}
