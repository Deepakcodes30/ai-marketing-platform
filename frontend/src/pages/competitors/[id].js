import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetCompetitorQuery,
  useAnalyzeCompetitorMutation,
  useDeleteCompetitorMutation,
} from '../../store/api/competitorApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function ReportView({ report }) {
  const d = report.analyzedData;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6">
      <p className="mb-4 text-xs text-gray-400">
        Analyzed {new Date(report.createdAt).toLocaleString()}
      </p>

      <div className="flex flex-col gap-4 text-sm">
        {d.products?.length > 0 && (
          <div>
            <p className="font-medium text-ink-900">Products</p>
            <p className="text-gray-600">{d.products.join(', ')}</p>
          </div>
        )}
        {d.pricingSummary && (
          <div>
            <p className="font-medium text-ink-900">Pricing</p>
            <p className="text-gray-600">{d.pricingSummary}</p>
          </div>
        )}
        {d.positioningSummary && (
          <div>
            <p className="font-medium text-ink-900">Positioning</p>
            <p className="text-gray-600">{d.positioningSummary}</p>
          </div>
        )}
        {d.offers?.length > 0 && (
          <div>
            <p className="font-medium text-ink-900">Offers</p>
            <p className="text-gray-600">{d.offers.join(', ')}</p>
          </div>
        )}
        {d.contentStyleNotes && (
          <div>
            <p className="font-medium text-ink-900">Content style</p>
            <p className="text-gray-600">{d.contentStyleNotes}</p>
          </div>
        )}
        {d.testimonialsOrReviewsNote && (
          <div>
            <p className="font-medium text-ink-900">Testimonials / reviews (on-site only)</p>
            <p className="text-gray-600">{d.testimonialsOrReviewsNote}</p>
          </div>
        )}
        {d.socialLinks && Object.keys(d.socialLinks).length > 0 && (
          <div>
            <p className="font-medium text-ink-900">Social links found</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {Object.entries(d.socialLinks).map(([platform, url]) => (
                <a
                  key={platform}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200"
                >
                  {platform}
                </a>
              ))}
            </div>
          </div>
        )}
        {d.detectedColors?.length > 0 && (
          <div>
            <p className="font-medium text-ink-900">Detected brand colours</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {d.detectedColors.map((hex) => (
                <span
                  key={hex}
                  className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-1.5 py-0.5 text-xs text-gray-600"
                >
                  <span className="h-3 w-3 rounded-full border border-gray-300" style={{ backgroundColor: hex }} />
                  {hex}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <p className="mt-5 text-xs text-gray-400">
        Advertising activity and third-party review aggregator data aren&apos;t covered by this analysis —
        only what&apos;s visible on their own website.
      </p>
    </div>
  );
}

export default function CompetitorDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: competitorLoading } = useGetCompetitorQuery(
    { organizationId: activeOrganizationId, competitorId: id },
    { skip: !activeOrganizationId || !id }
  );
  const [analyze, { isLoading: analyzing, error: analyzeError }] = useAnalyzeCompetitorMutation();
  const [deleteCompetitor, { isLoading: deleting }] = useDeleteCompetitorMutation();

  if (authLoading || workspaceLoading || competitorLoading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const competitor = data.competitor;
  const reports = competitor.reports || [];
  const latestReport = reports[0];
  const olderReports = reports.slice(1);

  const handleAnalyze = async () => {
    await analyze({ organizationId: activeOrganizationId, competitorId: id });
  };

  const handleDelete = async () => {
    if (!window.confirm('Remove this competitor and all its reports? This cannot be undone.')) return;
    await deleteCompetitor({ organizationId: activeOrganizationId, competitorId: id });
    router.push('/competitors');
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">{competitor.name}</h1>
          {competitor.website && <p className="mt-1 text-sm text-gray-500">{competitor.website}</p>}
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" onClick={handleAnalyze} isLoading={analyzing} disabled={!competitor.website}>
            {latestReport ? 'Re-analyze' : 'Analyze'}
          </Button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="rounded-lg border border-danger-500 px-4 py-2 text-sm font-medium text-danger-500 transition hover:bg-danger-50"
          >
            Remove
          </button>
        </div>
      </div>
      {!competitor.website && (
        <p className="mt-2 text-xs text-amber-600">Add a website to this competitor before analyzing.</p>
      )}
      <FormError message={analyzeError?.data?.message} />

      <div className="mt-8">
        {latestReport ? (
          <ReportView report={latestReport} />
        ) : (
          <p className="text-sm text-gray-400">No analysis yet — click Analyze above.</p>
        )}
      </div>

      {olderReports.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Previous reports</h2>
          <div className="flex flex-col gap-4">
            {olderReports.map((report) => (
              <ReportView key={report.id} report={report} />
            ))}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
