import { useSelector } from 'react-redux';
import {
  useGetCreativeDnaReportsQuery,
  useGenerateCreativeDnaReportMutation,
} from '../../store/api/creativeDnaApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const DNA_FIELDS = [
  { key: 'winningHook', label: 'Hook' },
  { key: 'winningFormat', label: 'Format' },
  { key: 'winningAudience', label: 'Audience' },
  { key: 'winningCtaCategory', label: 'CTA' },
  { key: 'winningLengthCategory', label: 'Length' },
  { key: 'winningEmotion', label: 'Emotion' },
  { key: 'winningFunnelStage', label: 'Funnel stage' },
  // No dedicated columns for these - their winners live in supportingStats.
  { statsKey: 'angle', label: 'Message angle' },
  { statsKey: 'offer', label: 'Offer' },
  { statsKey: 'placement', label: 'Placement' },
];

function DnaCard({ field, value }) {
  return (
    <div className="rounded-xl bg-white p-4 text-center shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{field}</p>
      <p className="mt-1 text-sm font-semibold text-ink-900">{value || 'No clear pattern yet'}</p>
    </div>
  );
}

function StatsDetail({ stats }) {
  return (
    <div className="mt-4 flex flex-col gap-2">
      {Object.entries(stats).map(([attr, data]) => (
        <div key={attr} className="rounded-lg bg-gray-50 p-3 text-xs">
          <p className="font-medium text-gray-600">{attr}</p>
          {data.groups.length === 0 ? (
            <p className="text-gray-400">Not enough data for any value of this attribute yet.</p>
          ) : (
            <ul className="mt-1 text-gray-500">
              {data.groups.map((g) => (
                <li key={g.value}>
                  {g.value === data.winner && <span className="font-semibold text-primary-600">★ </span>}
                  {g.value} — n={g.count}, avg ROAS {g.avgRoas != null ? `${g.avgRoas.toFixed(2)}x` : '—'}, avg CTR{' '}
                  {g.avgCtr != null ? `${g.avgCtr.toFixed(2)}%` : '—'}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export default function CreativeDnaPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: reportsLoading } = useGetCreativeDnaReportsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateCreativeDnaReportMutation();

  if (authLoading || workspaceLoading || reportsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const reports = data?.reports || [];
  const latest = reports[0];

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Creative DNA</h1>
          <p className="mt-1 text-base text-gray-500">What makes your winning creatives actually win — from real computed numbers, not guesses.</p>
        </div>
        <Button type="button" onClick={() => generate(activeOrganizationId)} isLoading={generating} className="text-sm">
          Regenerate report
        </Button>
      </div>

      <Notice message="Every value here is derived from your real, analyzed ads and their actual Meta performance — the AI only explains the numbers, it never invents the pattern. An attribute shows 'No clear pattern yet' when the data genuinely doesn't support a confident answer, rather than guessing." />
      <FormError message={generateError?.data?.message} />

      {!latest ? (
        <p className="mt-8 text-sm text-gray-400">
          No report yet — analyze some ads in Creative Intelligence first, then generate your first Creative DNA report here.
        </p>
      ) : (
        <div className="mt-6">
          <p className="mb-3 text-xs text-gray-400">
            Based on {latest.adsAnalyzedCount} analyzed ad(s) with real performance data · generated{' '}
            {new Date(latest.createdAt).toLocaleDateString()}
          </p>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {DNA_FIELDS.map((f) => (
              <DnaCard key={f.key || f.statsKey} field={f.label} value={f.key ? latest[f.key] : latest.supportingStats?.[f.statsKey]?.winner} />
            ))}
          </div>

          {latest.narrative && (
            <div className="mt-4 rounded-2xl bg-primary-50/50 p-5">
              <p className="text-sm text-ink-900">{latest.narrative}</p>
            </div>
          )}

          {latest.supportingStats && (
            <details className="mt-4">
              <summary className="cursor-pointer text-xs font-medium text-primary-600 hover:underline">
                Show the real numbers behind this
              </summary>
              <StatsDetail stats={latest.supportingStats} />
            </details>
          )}
        </div>
      )}
    </AppLayout>
  );
}
