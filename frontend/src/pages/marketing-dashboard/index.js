import { useSelector } from 'react-redux';
import Link from 'next/link';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function MetricCard({ label, value, formatted, source, note }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink-900">{value == null ? '—' : formatted}</p>
      {source && <p className="mt-2 text-xs text-gray-400">{source}</p>}
      {note && <p className="mt-1 text-xs text-gray-400">{note}</p>}
      {value == null && !note && <p className="mt-2 text-xs text-gray-400">Not enough connected data yet.</p>}
    </div>
  );
}

export default function MarketingDashboardPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading } = useGetMarketingDashboardQuery(
    { organizationId: activeOrganizationId, days: 30 },
    { skip: !activeOrganizationId }
  );

  if (authLoading || workspaceLoading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const d = data?.dashboard;
  const fmt = (n, opts = {}) => new Intl.NumberFormat(undefined, opts).format(n);

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Marketing Dashboard</h1>
      <p className="mt-1 text-base text-gray-500">
        Every marketing metric that matters, in one place — last {d?.daysCovered || 30} days.
      </p>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Revenue" value={d?.revenue.value} formatted={fmt(d?.revenue.value)} source={d?.revenue.source} note={d?.revenue.note} />
        <MetricCard label="Spend" value={d?.spend.value} formatted={fmt(d?.spend.value)} source={d?.spend.source} />
        <MetricCard label="ROAS" value={d?.roas.value} formatted={`${d?.roas.value?.toFixed(2)}x`} source={d?.roas.source} />
        <MetricCard label="CAC" value={d?.cac.value} formatted={fmt(d?.cac.value)} source={d?.cac.source} note={d?.cac.note} />
        <MetricCard label="Leads" value={d?.leads.value} formatted={fmt(d?.leads.value)} source={d?.leads.source} />
        <MetricCard label="Customers" value={d?.customers.value} formatted="—" source={d?.customers.source} note={d?.customers.note} />
        <MetricCard
          label="Conversion rate"
          value={d?.conversionRate.value}
          formatted={`${d?.conversionRate.value?.toFixed(2)}%`}
          source={d?.conversionRate.source}
        />
        <MetricCard
          label="Organic growth"
          value={d?.organicGrowth.value}
          formatted={`${d?.organicGrowth.value >= 0 ? '+' : ''}${fmt(d?.organicGrowth.value)} followers`}
          source={d?.organicGrowth.source}
        />
      </div>

      {d?.health && (
        <div className="mt-6 rounded-2xl bg-white p-5 shadow-sm">
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-gray-400">Right now</p>
          <div className="flex flex-wrap gap-6">
            {d.health.latestHealthScore != null && (
              <Link href="/health-score" className="hover:underline">
                <span className="text-sm text-gray-500">Health score: </span>
                <span className="text-sm font-semibold text-ink-900">{d.health.latestHealthScore}/100</span>
              </Link>
            )}
            {d.health.activeAnomalyCount > 0 && (
              <Link href="/meta-ads" className="hover:underline">
                <span className="text-sm text-gray-500">Active anomalies: </span>
                <span className="text-sm font-semibold text-danger-500">{d.health.activeAnomalyCount}</span>
              </Link>
            )}
            {d.health.pendingOptimizationCount > 0 && (
              <Link href="/optimization" className="hover:underline">
                <span className="text-sm text-gray-500">Awaiting review: </span>
                <span className="text-sm font-semibold text-amber-600">{d.health.pendingOptimizationCount}</span>
              </Link>
            )}
            {!d.health.activeAnomalyCount && !d.health.pendingOptimizationCount && (
              <span className="text-sm text-gray-400">Nothing needs your attention right now.</span>
            )}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
