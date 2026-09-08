import { useState } from 'react';
import { useSelector } from 'react-redux';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { useGetMarketingDashboardQuery } from '../../store/api/marketingDashboardApi';
import AppLayout from '../../components/layout/AppLayout';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const PLATFORM_TABS = [
  { value: null, label: 'All platforms' },
  { value: 'meta', label: 'Meta Ads' },
  { value: 'google', label: 'Google Ads' },
];

function MetricCard({ label, value, formatted, source, note }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-5">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink-900">{value == null ? '—' : formatted}</p>
      {source && <p className="mt-2 text-xs text-gray-400">{source}</p>}
      {note && <p className="mt-1 text-xs text-gray-400">{note}</p>}
      {value == null && !note && <p className="mt-2 text-xs text-gray-400">Not enough connected data yet.</p>}
    </div>
  );
}

// A simple, real CSV of exactly what's on screen for the selected
// platform - the metric values already computed by the same backend
// call, not a separate export pipeline that could drift out of sync
// with what the person is actually looking at.
function downloadCsv(dashboard, platformLabel) {
  const rows = [
    ['Metric', 'Value', 'Source'],
    ['Revenue', dashboard.revenue.value ?? '', dashboard.revenue.source],
    ['Spend', dashboard.spend.value ?? '', dashboard.spend.source],
    ['ROAS', dashboard.roas.value ?? '', dashboard.roas.source],
    ['CAC', dashboard.cac.value ?? '', dashboard.cac.source],
    ['Leads', dashboard.leads.value ?? '', dashboard.leads.source],
    ['Customers', dashboard.customers.value ?? 'Not tracked', dashboard.customers.note],
    ['Conversion rate (%)', dashboard.conversionRate.value ?? '', dashboard.conversionRate.source],
    ['Organic growth', dashboard.organicGrowth.value ?? '', dashboard.organicGrowth.source],
  ];
  const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `marketing-dashboard-${platformLabel.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export default function MarketingDashboardPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [platform, setPlatform] = useState(null);

  const { data, isLoading } = useGetMarketingDashboardQuery(
    { organizationId: activeOrganizationId, days: 30, platform },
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
  const activeTabLabel = PLATFORM_TABS.find((t) => t.value === platform)?.label || 'All platforms';

  return (
    <AppLayout>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Marketing Dashboard</h1>
          <p className="mt-1 text-base text-gray-500">
            Every marketing metric that matters, in one place — last {d?.daysCovered || 30} days.
          </p>
        </div>
        <button
          type="button"
          onClick={() => d && downloadCsv(d, activeTabLabel)}
          disabled={!d}
          className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-600 transition hover:border-gray-300 hover:text-ink-900"
        >
          <Download size={15} /> Download {activeTabLabel} report
        </button>
      </div>

      <div className="mt-4 flex gap-1 border-b border-gray-100">
        {PLATFORM_TABS.map((tab) => (
          <button
            key={tab.label}
            type="button"
            onClick={() => setPlatform(tab.value)}
            className={`border-b-2 px-3 py-2 text-sm font-medium transition ${
              platform === tab.value ? 'border-primary-500 text-primary-700' : 'border-transparent text-gray-400 hover:text-ink-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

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

      {d?.byPlatform && (d.byPlatform.meta || d.byPlatform.google) && (
        <div className="mt-6 rounded-xl border border-gray-100 bg-white p-5">
          <p className="mb-3 text-sm font-medium text-ink-900">Meta vs Google</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {['meta', 'google'].map((platform) => {
              const p = d.byPlatform[platform];
              return (
                <div key={platform} className="rounded-lg bg-gray-50 p-3">
                  <p className="text-xs font-medium capitalize text-gray-500">{platform}</p>
                  {p ? (
                    <div className="mt-1 flex gap-4">
                      <div>
                        <p className="text-xs text-gray-400">Spend</p>
                        <p className="text-sm font-semibold text-ink-900">{fmt(p.spend)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">ROAS</p>
                        <p className="text-sm font-semibold text-ink-900">{p.roas != null ? `${p.roas.toFixed(2)}x` : '—'}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-gray-400">No connected data yet.</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {d?.health && (
        <div className="mt-6 rounded-xl border border-gray-100 bg-white p-5">
          <p className="mb-3 text-sm font-medium text-ink-900">Right now</p>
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
