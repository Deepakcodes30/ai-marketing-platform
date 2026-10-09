import { useSelector } from 'react-redux';
import {
  useAnalyzeAllGoogleAdsMutation,
  useGetGoogleAdReportQuery,
  useGetGoogleAdDnaReportsQuery,
  useGenerateGoogleAdDnaMutation,
} from '../../store/api/googleCreativeIntelligenceApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const THEME_LABELS = {
  price_discount: 'Price / discount',
  urgency_scarcity: 'Urgency / scarcity',
  social_proof: 'Social proof',
  feature_benefit: 'Feature / benefit',
  question_curiosity: 'Question / curiosity',
  brand_authority: 'Brand / authority',
  direct_cta: 'Direct CTA',
};

export default function GoogleCreativeIntelligencePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data: reportData, isLoading: reportLoading } = useGetGoogleAdReportQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: dnaData, isLoading: dnaLoading } = useGetGoogleAdDnaReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [analyzeAll, { isLoading: analyzing, data: analyzeResult }] = useAnalyzeAllGoogleAdsMutation();
  const [generateDna, { isLoading: generating, error: generateError }] = useGenerateGoogleAdDnaMutation();

  if (authLoading || workspaceLoading || reportLoading || dnaLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const rows = reportData?.rows || [];
  const latestDna = dnaData?.reports?.[0];

  return (
    <AppLayout>
      <PageHeader title="Google Ad Copy Intelligence" /><Notice message="A different lens from Meta's Creative Intelligence, on purpose — Google Search ads are headlines and descriptions, not visual creative, so this tracks headline themes, CTA angles, and real text attributes instead of hooks and visuals." />

      <div className="mt-6 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-ink-900">Analyzed ads</h2>
        <Button type="button" onClick={() => analyzeAll(activeOrganizationId)} isLoading={analyzing} className="text-sm">
          Analyze new ads
        </Button>
      </div>
      {analyzeResult && (
        <p className="mt-2 text-xs text-gray-400">
          Analyzed {analyzeResult.analyzed} of {analyzeResult.totalUnanalyzed} unanalyzed ad(s).
        </p>
      )}

      <div className="mt-3 flex flex-col gap-2">
        {rows.length === 0 ? (
          <p className="text-sm text-gray-400">No ads analyzed yet.</p>
        ) : (
          rows.map((r, i) => (
            <div key={i} className="rounded-xl bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-ink-900">{r.adName}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-gray-500">
                {r.attributes.headlineTheme && <span className="rounded-full bg-gray-100 px-2 py-0.5">{THEME_LABELS[r.attributes.headlineTheme]}</span>}
                {r.attributes.hasPrice && <span className="rounded-full bg-gray-100 px-2 py-0.5">Has price</span>}
                {r.attributes.hasNumbers && <span className="rounded-full bg-gray-100 px-2 py-0.5">Has numbers</span>}
                {r.attributes.lengthCategory && <span className="rounded-full bg-gray-100 px-2 py-0.5">{r.attributes.lengthCategory} headlines</span>}
              </div>
              {r.performance && (
                <p className="mt-2 text-xs text-gray-400">
                  Campaign ROAS: {r.performance.roas != null ? `${r.performance.roas.toFixed(2)}x` : '—'} · CTR: {r.performance.ctr != null ? `${r.performance.ctr.toFixed(2)}%` : '—'}
                </p>
              )}
            </div>
          ))
        )}
      </div>

      <div className="mt-8 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-ink-900">Ad Copy DNA</h2>
        <Button type="button" onClick={() => generateDna(activeOrganizationId)} isLoading={generating} className="text-sm">
          Generate report
        </Button>
      </div>
      <FormError message={generateError?.data?.message} />

      {latestDna ? (
        <div className="mt-3 rounded-xl bg-white p-5 shadow-sm">
          <p className="text-sm text-ink-900">{latestDna.narrative}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
            {latestDna.winningHeadlineTheme && (
              <span className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">
                Winning theme: {THEME_LABELS[latestDna.winningHeadlineTheme]}
              </span>
            )}
            {latestDna.winningLengthCategory && (
              <span className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">Winning length: {latestDna.winningLengthCategory}</span>
            )}
          </div>
          <p className="mt-2 text-xs text-gray-400">Based on {latestDna.adsAnalyzedCount} analyzed ads.</p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-gray-400">No report yet — analyze at least 3 ads with real performance data, then generate one.</p>
      )}
    </AppLayout>
  );
}
