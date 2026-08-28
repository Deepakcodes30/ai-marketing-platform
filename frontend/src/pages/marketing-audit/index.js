import { useSelector } from 'react-redux';
import { useGenerateMarketingAuditMutation, useGetMarketingAuditsQuery } from '../../store/api/marketingAuditApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const DIMENSION_LABELS = {
  brand: 'Brand audit',
  website: 'Website audit',
  competitor: 'Competitor audit',
  content: 'Content audit',
  social: 'Social audit',
  advertising: 'Advertising audit',
  conversion: 'Conversion audit',
};
const DIMENSION_ORDER = ['brand', 'website', 'competitor', 'content', 'social', 'advertising', 'conversion'];

function ScoreRing({ score }) {
  const color = score >= 70 ? 'text-emerald-600' : score >= 40 ? 'text-amber-600' : 'text-danger-500';
  return (
    <div className="flex flex-col items-center">
      <span className={`font-display text-4xl font-bold ${color}`}>{score}</span>
      <span className="text-xs text-gray-400">/ 100</span>
    </div>
  );
}

function DimensionCard({ dimensionKey, data }) {
  if (!data.available) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-5">
        <p className="font-display text-sm font-semibold text-gray-500">{DIMENSION_LABELS[dimensionKey]}</p>
        <p className="mt-2 text-xs text-gray-400">Not available yet</p>
        <p className="mt-1 text-xs text-gray-400">{data.reason}</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <p className="font-display text-sm font-semibold text-ink-900">{DIMENSION_LABELS[dimensionKey]}</p>
        <span className="font-display text-lg font-bold text-primary-600">{data.score}</span>
      </div>
      <p className="mt-2 text-sm text-gray-600">{data.summary}</p>
      {data.strengths?.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-emerald-600">Strengths</p>
          <ul className="mt-1 list-disc pl-4 text-xs text-gray-500">
            {data.strengths.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {data.weaknesses?.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-amber-600">Weaknesses</p>
          <ul className="mt-1 list-disc pl-4 text-xs text-gray-500">
            {data.weaknesses.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {data.recommendations?.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-primary-600">Recommendations</p>
          <ul className="mt-1 list-disc pl-4 text-xs text-gray-500">
            {data.recommendations.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AuditView({ audit }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6">
      <div className="flex items-center gap-6">
        {audit.overallScore != null ? (
          <ScoreRing score={audit.overallScore} />
        ) : (
          <p className="text-sm text-gray-400">No score available yet</p>
        )}
        <div>
          <p className="font-display text-lg font-semibold text-ink-900">Marketing Health Score</p>
          <p className="text-xs text-gray-400">
            Based on {audit.categoriesScored} of 7 categories · {new Date(audit.createdAt).toLocaleString()}
          </p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {DIMENSION_ORDER.map((key) => (
          <DimensionCard key={key} dimensionKey={key} data={audit.dimensions[key]} />
        ))}
      </div>
    </div>
  );
}

export default function MarketingAuditPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: auditsLoading } = useGetMarketingAuditsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateMarketingAuditMutation();

  if (authLoading || workspaceLoading || auditsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const audits = data?.audits || [];
  const latest = audits[0];
  const older = audits.slice(1);

  const handleGenerate = async () => {
    await generate(activeOrganizationId);
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Marketing audit</h1>
          <p className="mt-1 text-sm text-gray-500">
            Only categories with real data get scored — the rest show honestly as not available yet.
          </p>
        </div>
        <Button type="button" onClick={handleGenerate} isLoading={generating}>
          {latest ? 'Re-run audit' : 'Run audit'}
        </Button>
      </div>
      <FormError message={generateError?.data?.message} />

      <div className="mt-8">
        {latest ? (
          <AuditView audit={latest} />
        ) : (
          <p className="text-sm text-gray-400">No audit yet — click Run audit above.</p>
        )}
      </div>

      {older.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Previous audits</h2>
          <div className="flex flex-col gap-4">
            {older.map((audit) => (
              <AuditView key={audit.id} audit={audit} />
            ))}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
