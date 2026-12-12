// Moved here from its own page (/health-score): the Health history view of Analytics > Overview. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import { useSelector } from 'react-redux';
import { useGetHealthScoresQuery, useCalculateHealthScoreMutation } from '../../../store/api/marketingHealthScoreApi';
import PanelHeader from '../../common/PanelHeader';
import Notice from '../../common/Notice';
import Spinner from '../../common/Spinner';
import { changeSince, changeText, triggerLabel, nextAutoText, trendPoints, sparklinePoints } from '../../../utils/healthTrend';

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

export default function HealthScorePanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading } = useGetHealthScoresQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [calculate, { isLoading: calculating }] = useCalculateHealthScoreMutation();

  if (isLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const scores = data?.scores || [];
  const latest = scores[0];
  const includedCount = latest?.supportingData?.dimensionsIncludedInOverall;
  const change = changeSince(scores);
  const trend = trendPoints(scores);
  const line = sparklinePoints(trend);

  return (
    <>
      <PanelHeader title="Marketing Health Score" description="A real, data-driven score across 6 dimensions of your marketing." primary={{ label: 'Recalculate now', onClick: () => calculate(activeOrganizationId), loading: calculating }} />

      <Notice message="Each dimension is scored only from real, measurable data — a dimension shows '—' rather than a fake number when there isn't enough data yet, and is excluded from the overall average rather than dragging it down." />

      <p id="health-auto" className="mt-3 text-xs text-gray-500">Your score is recorded automatically about once a week, so the history builds up on its own. {nextAutoText(latest)} “Recalculate now” adds one right away.</p>

      {!latest ? (
        <p className="mt-8 text-sm text-gray-400">No score yet. The first one is recorded automatically within a day, or click &ldquo;Recalculate now&rdquo; above to see it now.</p>
      ) : (
        <div className="mt-6">
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Overall Score</p>
            <p className={`mt-2 text-6xl font-bold ${scoreColor(latest.overallScore)}`}>{latest.overallScore}</p>
            <p className="mt-1 text-sm text-gray-400">out of 100</p>
            {change && <p id="health-change" data-direction={change.direction} className={`mt-2 text-sm font-medium ${change.direction === 'up' ? 'text-emerald-600' : change.direction === 'down' ? 'text-danger-500' : 'text-gray-500'}`}>{change.direction === 'up' ? '▲ ' : change.direction === 'down' ? '▼ ' : ''}{changeText(change)}</p>}
            {line && trend.length >= 3 && (
              <svg id="health-trend" role="img" aria-label={`Overall score over your last ${trend.length} scores, from ${trend[0].score} to ${trend[trend.length - 1].score}`} viewBox="0 0 240 48" className="mx-auto mt-4 h-12 w-60 text-primary-500">
                <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            )}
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
                    <span className="text-xs text-gray-400">{new Date(s.createdAt).toLocaleDateString()}{triggerLabel(s) && <span data-trigger className="ml-2 text-gray-300">{triggerLabel(s)}</span>}</span>
                    <span className={`text-sm font-semibold ${scoreColor(s.overallScore)}`}>{s.overallScore}/100</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
