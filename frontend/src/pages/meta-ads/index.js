import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import {
  useGetMetaAdsConnectUrlMutation,
  useGetMetaAdAccountsQuery,
  useDisconnectMetaAdAccountMutation,
  useSyncMetaAdsNowMutation,
  useGetMetaCampaignsQuery,
  useGetMetaAdsDashboardQuery,
  useGetMetaAdsSpendTrendQuery,
} from '../../store/api/metaAdsApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function formatCurrency(value, currency) {
  if (value == null) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 0 }).format(value);
}
function formatNumber(value) {
  if (value == null) return '—';
  return new Intl.NumberFormat().format(Math.round(value));
}

// Lightweight, dependency-free bar chart - avoids pulling in a full
// charting library for one spend trend view, especially while the daily
// insight history is still short for a newly-connected account.
function SpendTrendChart({ trend, currency }) {
  if (!trend || trend.length === 0) {
    return <p className="text-sm text-gray-400">No spend history yet — check back after a day of syncing.</p>;
  }
  const max = Math.max(...trend.map((t) => t.spend), 1);
  return (
    <div className="flex h-40 items-end gap-1">
      {trend.map((point) => (
        <div key={point.date} className="group relative flex-1">
          <div
            className="rounded-t bg-primary-400 transition hover:bg-primary-500"
            style={{ height: `${Math.max((point.spend / max) * 140, 2)}px` }}
          />
          <div className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ink-900 px-2 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100">
            {point.date}: {formatCurrency(point.spend, currency)}
          </div>
        </div>
      ))}
    </div>
  );
}

function KpiCard({ label, value }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink-900">{value}</p>
    </div>
  );
}

function AdAccountRow({ account, organizationId }) {
  const [disconnect, { isLoading }] = useDisconnectMetaAdAccountMutation();
  return (
    <div className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-medium text-ink-900">{account.name || account.metaAdAccountId}</p>
        <p className="text-xs text-gray-400">
          {account.metaAdAccountId} · {account.currency} · {account.status}
          {account.lastSyncedAt && ` · last synced ${new Date(account.lastSyncedAt).toLocaleString()}`}
        </p>
      </div>
      {account.status === 'connected' && (
        <button
          type="button"
          onClick={() => disconnect({ organizationId, adAccountId: account.id })}
          disabled={isLoading}
          className="text-xs font-medium text-gray-400 hover:text-danger-500"
        >
          Disconnect
        </button>
      )}
    </div>
  );
}

function CampaignRow({ campaign }) {
  const insight = campaign.insights?.[0];
  const currency = campaign.adAccount?.currency;
  const roas = insight?.spend > 0 && insight?.revenue != null ? Number(insight.revenue) / Number(insight.spend) : null;
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium text-ink-900">{campaign.name || campaign.metaCampaignId}</p>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">{campaign.status}</span>
      </div>
      <p className="text-xs text-gray-400">{campaign.objective}</p>
      {insight ? (
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-gray-100 pt-3 text-center">
          <div>
            <p className="text-xs text-gray-400">Spend</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(insight.spend, currency)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">ROAS</p>
            <p className="text-sm font-semibold text-ink-900">{roas != null ? `${roas.toFixed(2)}x` : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Conversions</p>
            <p className="text-sm font-semibold text-ink-900">{formatNumber(insight.conversions)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CTR</p>
            <p className="text-sm font-semibold text-ink-900">{insight.ctr ? `${Number(insight.ctr).toFixed(2)}%` : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CPC</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(insight.cpc, currency)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CPM</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(insight.cpm, currency)}</p>
          </div>
        </div>
      ) : (
        <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-400">No performance data yet.</p>
      )}
    </div>
  );
}

export default function MetaAdsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();

  const [bannerMessage, setBannerMessage] = useState(null);
  const [bannerIsError, setBannerIsError] = useState(false);

  const { data: accountsData, isLoading: accountsLoading } = useGetMetaAdAccountsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: campaignsData, isLoading: campaignsLoading } = useGetMetaCampaignsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: dashboardData } = useGetMetaAdsDashboardQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: trendData } = useGetMetaAdsSpendTrendQuery(
    { organizationId: activeOrganizationId, days: 30 },
    { skip: !activeOrganizationId }
  );
  const [getConnectUrl, { isLoading: connecting, error: connectError }] = useGetMetaAdsConnectUrlMutation();
  const [syncNow, { isLoading: syncing, data: syncResult }] = useSyncMetaAdsNowMutation();

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error } = router.query;
    if (connected) {
      setBannerMessage('Ad account connected. Click "Sync now" to import campaigns.');
      setBannerIsError(false);
      router.replace('/meta-ads', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(decodeURIComponent(error));
      setBannerIsError(true);
      router.replace('/meta-ads', undefined, { shallow: true });
    }
  }, [router.isReady, router.query]);

  const handleConnect = async () => {
    const result = await getConnectUrl(activeOrganizationId);
    if (result.data?.url) {
      window.location.href = result.data.url;
    }
  };

  if (authLoading || workspaceLoading || accountsLoading || campaignsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const accounts = accountsData?.adAccounts || [];
  const connectedAccounts = accounts.filter((a) => a.status === 'connected');
  const campaigns = campaignsData?.campaigns || [];
  const summary = dashboardData?.summary;
  const primaryCurrency = accounts[0]?.currency;

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Meta Ads</h1>
          <p className="mt-1 text-base text-gray-500">Connect your Meta ad accounts and track performance.</p>
        </div>
        <div className="flex gap-2">
          {connectedAccounts.length > 0 && (
            <Button type="button" onClick={() => syncNow(activeOrganizationId)} isLoading={syncing} className="text-sm">
              Sync now
            </Button>
          )}
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
          >
            + Connect ad account
          </button>
        </div>
      </div>

      <Notice message="This imports your existing campaigns, ad sets, ads, creatives, and audiences read-only — nothing here can create, edit, or spend on your behalf yet." />
      {bannerMessage && (
        <div className="mt-4">
          {bannerIsError ? <FormError message={bannerMessage} /> : <Notice message={bannerMessage} />}
        </div>
      )}
      <FormError message={connectError?.data?.message} />
      {syncResult && (
        <div className="mt-3">
          <Notice message={`Synced ${syncResult.accountsSynced} account(s), found ${syncResult.campaignsFound} campaign(s).`} />
        </div>
      )}

      {summary && summary.campaignsWithData > 0 && (
        <div className="mt-6">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Overview</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <KpiCard label="Spend" value={formatCurrency(summary.spend, primaryCurrency)} />
            <KpiCard label="Revenue" value={formatCurrency(summary.revenue, primaryCurrency)} />
            <KpiCard label="ROAS" value={summary.roas != null ? `${summary.roas.toFixed(2)}x` : '—'} />
            <KpiCard label="CPA" value={formatCurrency(summary.cpa, primaryCurrency)} />
            <KpiCard label="Conversions" value={formatNumber(summary.conversions)} />
            <KpiCard label="CTR" value={summary.ctr != null ? `${summary.ctr.toFixed(2)}%` : '—'} />
            <KpiCard label="CPC" value={formatCurrency(summary.cpc, primaryCurrency)} />
            <KpiCard label="CPM" value={formatCurrency(summary.cpm, primaryCurrency)} />
            <KpiCard label="Frequency" value={summary.frequency != null ? summary.frequency.toFixed(2) : '—'} />
          </div>

          <div className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
            <p className="mb-3 text-sm font-medium text-gray-700">Spend, last 30 days</p>
            <SpendTrendChart trend={trendData?.trend} currency={primaryCurrency} />
          </div>
        </div>
      )}

      {accounts.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Connected ad accounts</h2>
          <div className="flex flex-col gap-2">
            {accounts.map((account) => (
              <AdAccountRow key={account.id} account={account} organizationId={activeOrganizationId} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Campaigns</h2>
        {campaigns.length === 0 ? (
          <p className="text-sm text-gray-400">
            {accounts.length === 0 ? 'Connect an ad account to get started.' : 'No campaigns imported yet — click "Sync now" above.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((campaign) => (
              <CampaignRow key={campaign.id} campaign={campaign} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
