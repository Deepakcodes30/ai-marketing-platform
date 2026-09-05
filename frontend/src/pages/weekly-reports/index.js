import { useSelector } from 'react-redux';
import { useGetWeeklyReportsQuery, useGenerateWeeklyReportMutation } from '../../store/api/weeklyReportApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const SECTIONS = [
  { key: 'whatHappened', label: "Here's what happened" },
  { key: 'why', label: "Here's why" },
  { key: 'whatWeLearned', label: "Here's what we learned" },
  { key: 'whatToDoNext', label: "Here's what you should do next" },
];

function ReportCard({ report }) {
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <p className="mb-4 text-xs font-medium text-gray-400">
        {new Date(report.periodStart).toLocaleDateString()} – {new Date(report.periodEnd).toLocaleDateString()}
      </p>
      <div className="flex flex-col gap-4">
        {SECTIONS.map((s) => (
          <div key={s.key}>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary-600">{s.label}</p>
            <p className="mt-1 text-sm text-ink-900">{report[s.key] || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function WeeklyReportsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading } = useGetWeeklyReportsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { isLoading: generating, error: generateError }] = useGenerateWeeklyReportMutation();

  if (authLoading || workspaceLoading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const reports = data?.reports || [];

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">AI Weekly Report</h1>
          <p className="mt-1 text-base text-gray-500">A new report generates automatically each week — or generate one now.</p>
        </div>
        <Button type="button" onClick={() => generate(activeOrganizationId)} isLoading={generating} className="text-sm">
          Generate report now
        </Button>
      </div>

      <Notice message="Built from your real week-over-week numbers and real events across the platform — anomalies detected, recommendations made, and Creative DNA updates — not invented commentary." />
      <FormError message={generateError?.data?.message} />

      <div className="mt-6 flex flex-col gap-4">
        {reports.length === 0 ? (
          <p className="text-sm text-gray-400">No reports yet — generate your first one above.</p>
        ) : (
          reports.map((r) => <ReportCard key={r.id} report={r} />)
        )}
      </div>
    </AppLayout>
  );
}
