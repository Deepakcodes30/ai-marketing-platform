import { useSelector } from 'react-redux';
import {
  useGenerateContentStrategyMutation,
  useGetContentStrategiesQuery,
  useDeleteContentStrategyMutation,
} from '../../store/api/contentStrategyApi';
import AppLayout from '../../components/layout/AppLayout';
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
        <p className="text-xs text-gray-400">{new Date(record.createdAt).toLocaleString()}</p>
        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(record.id)}
            disabled={deleting}
            className="text-xs font-medium text-gray-400 hover:text-danger-500"
          >
            Delete
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <p className="text-sm font-medium text-ink-900">Content mix</p>
          <div className="mt-2 flex flex-col gap-1.5">
            {(s.contentMix || []).map((m, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-primary-500" style={{ width: `${m.percentage}%` }} />
                </div>
                <span className="w-32 shrink-0 text-xs text-gray-600">
                  {m.pillar} ({m.percentage}%)
                </span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-medium text-ink-900">Frequency</p>
          <p className="mt-1 text-sm text-gray-600">{s.frequency}</p>
        </div>

        <div>
          <p className="text-sm font-medium text-ink-900">Platform plans</p>
          <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
            {(s.platformPlans || []).map((p, i) => (
              <li key={i}>
                <span className="font-medium text-ink-900">{p.platform}:</span> {p.plan}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-sm font-medium text-ink-900">Best times to post</p>
          <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
            {(s.bestTimesToPost || []).map((t, i) => (
              <li key={i}>
                <span className="font-medium text-ink-900">{t.platform}:</span> {t.times}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-xs text-gray-400">
            General best-practice, not based on your actual audience — no social accounts are connected yet.
          </p>
        </div>

        <div className="sm:col-span-2">
          <p className="text-sm font-medium text-ink-900">Format types by pillar</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {(s.formatTypes || []).map((f, i) => (
              <span key={i} className="rounded-lg bg-gray-50 px-3 py-1.5 text-xs text-gray-600">
                <span className="font-medium text-ink-900">{f.pillar}:</span> {(f.formats || []).join(', ')}
              </span>
            ))}
          </div>
        </div>

        <div className="sm:col-span-2">
          <p className="text-sm font-medium text-ink-900">Repurposing plan</p>
          <p className="mt-1 text-sm text-gray-600">{s.repurposingPlan}</p>
        </div>
      </div>
    </div>
  );
}

export default function ContentStrategyPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: strategiesLoading } = useGetContentStrategiesQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateContentStrategyMutation();
  const [deleteStrategy, { isLoading: deleting }] = useDeleteContentStrategyMutation();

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

  const handleGenerate = async () => {
    await generate(activeOrganizationId);
  };

  const handleDelete = async (strategyId) => {
    if (!window.confirm('Delete this content strategy? This cannot be undone.')) return;
    await deleteStrategy({ organizationId: activeOrganizationId, strategyId });
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Content strategy</h1>
          <p className="mt-1 text-sm text-gray-500">
            Built from your content pillars, personas, and active marketing goals.
          </p>
        </div>
        <Button type="button" onClick={handleGenerate} isLoading={generating}>
          {latest ? 'Re-generate' : 'Generate strategy'}
        </Button>
      </div>
      <FormError message={generateError?.data?.message} />

      <div className="mt-8">
        {latest ? (
          <StrategyView record={latest} onDelete={handleDelete} deleting={deleting} />
        ) : (
          <p className="text-sm text-gray-400">No strategy yet — click Generate strategy above.</p>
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
