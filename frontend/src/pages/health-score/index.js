import { useSelector } from 'react-redux';
import { useGetHealthScoresQuery, useCalculateHealthScoreMutation } from '../../store/api/marketingHealthScoreApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const DIMENSIONS = [
  { key: 'contentScore', label: 'Content' },
  { key: 'adsScore', label: 'Ads' },
  { key: 'conversionScore', label: 'Conversion' },
  { key: 'retentionScore', label: 'Retention' },
  { key: 'brandScore', label: 'Brand' },
  { key: 'customerAcquisitionScore', label: 'Customer Acquisition' },
];

function scoreColor(score) {
  if (score >= 70) return 'text-emerald-600';
  if (score >= 40) return 'text-amber-600';
  return 'text-danger-500';
}

function DimensionCard({ label, score }) {
  return (
    <div className="rounded-xl bg-white p-4 text-center shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      {score == null ? (
        <>
          <p className="mt-1 text-lg font-semibold text-gray-300">—</p>
          <p className="mt-1 text-[11px] text-gray-400">Not enough data yet</p>
        </>
      ) : (
        <p className={`mt-1 text-2xl font-semibold ${scoreColor(score)}`}>{score}</p>
      )}
    </div>
  );
}

export default function HealthScorePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading } = useGetHealthScoresQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [calculate, { isLoading: calculating }] = useCalculateHealthScoreMutation();

  if (authLoading || workspaceLoading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const scores = data?.scores || [];
  const latest = scores[0];
  const includedCount = latest?.supportingData?.dimensionsIncludedInOverall;

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Marketing Health Score</h1>
          <p className="mt-1 text-base text-gray-500">A real, data-driven score across 6 dimensions of your marketing.</p>
        </div>
        <Button type="button" onClick={() => calculate(activeOrganizationId)} isLoading={calculating} className="text-sm">
          Recalculate now
        </Button>
      </div>

      <Notice message="Each dimension is scored only from real, measurable data — a dimension shows '—' rather than a fake number when there isn't enough data yet, and is excluded from the overall average rather than dragging it down." />

      {!latest ? (
        <p className="mt-8 text-sm text-gray-400">No score calculated yet — click &ldquo;Recalculate now&rdquo; above.</p>
      ) : (
        <div className="mt-6">
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Overall Score</p>
            <p className={`mt-2 text-6xl font-bold ${scoreColor(latest.overallScore)}`}>{latest.overallScore}</p>
            <p className="mt-1 text-sm text-gray-400">out of 100</p>
            {includedCount != null && includedCount < 6 && (
              <p className="mt-3 text-xs text-gray-400">
                Based on {includedCount} of 6 dimensions with enough data — the rest will factor in once more data exists.
              </p>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {DIMENSIONS.map((d) => (
              <DimensionCard key={d.key} label={d.label} score={latest[d.key]} />
            ))}
          </div>

          {scores.length > 1 && (
            <div className="mt-8">
              <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">History</h2>
              <div className="flex flex-col gap-2">
                {scores.slice(1).map((s) => (
                  <div key={s.id} className="flex items-center justify-between rounded-xl bg-white p-3 shadow-sm">
                    <span className="text-xs text-gray-400">{new Date(s.createdAt).toLocaleDateString()}</span>
                    <span className={`text-sm font-semibold ${scoreColor(s.overallScore)}`}>{s.overallScore}/100</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </AppLayout>
  );
}
