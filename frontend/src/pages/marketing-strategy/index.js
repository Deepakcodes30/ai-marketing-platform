import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGenerateMarketingStrategyMutation,
  useGetMarketingStrategiesQuery,
  useDeleteMarketingStrategyMutation,
} from '../../store/api/marketingStrategyApi';
import AppLayout from '../../components/layout/AppLayout';
import TextArea from '../../components/common/TextArea';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function StrategyView({ record, onDelete, deleting }) {
  const s = record.strategy;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6">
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
          <ul className="mt-1 list-disc pl-4 text-sm text-gray-600">
            {(s.kpis || []).map((k, i) => (
              <li key={i}>{k}</li>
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

      <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-6">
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
          <StrategyView record={latest} onDelete={handleDelete} deleting={deleting} />
        ) : (
          <p className="text-sm text-gray-400">No strategy yet — enter a goal above and generate one.</p>
        )}
      </div>

      {older.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Previous strategies</h2>
          <div className="flex flex-col gap-4">
            {older.map((record) => (
              <StrategyView key={record.id} record={record} onDelete={handleDelete} deleting={deleting} />
            ))}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
