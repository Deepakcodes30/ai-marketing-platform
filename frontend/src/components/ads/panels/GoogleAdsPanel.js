// The Google panel of Ads > Campaigns > Manage. It is laid out exactly like the Meta panel (same header buttons, notices, Overview numbers and spend chart, Connected ad accounts,
// Anomalies and a grid of campaign cards), so the two platforms read the same. What is Google-only (asset groups, ad strength) sits inside the campaign card.
import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import {
  useGetGoogleAdsConnectUrlMutation,
  useGetGoogleAdAccountsQuery,
  useDisconnectGoogleAdAccountMutation,
  useSyncGoogleAdsNowMutation,
  useGetGoogleCampaignsQuery,
  useGetGoogleAdsDashboardQuery,
  useGetGoogleAdsSpendTrendQuery,
} from '../../../store/api/googleAdsApi';
import PanelHeader from '../../common/PanelHeader';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import { formatCurrency, formatNumber, SpendTrendChart, KpiCard, AnomaliesPanel } from './MetaAdsPanel';

const STRENGTH_STYLES = {
  POOR: 'bg-danger-50 text-danger-600',
  AVERAGE: 'bg-amber-50 text-amber-700',
  GOOD: 'bg-emerald-50 text-emerald-700',
  EXCELLENT: 'bg-emerald-50 text-emerald-700',
};

// Performance Max has no ad groups or ads - the asset group is its reporting unit.
function AssetGroupRow({ group, currency }) {
  const assets = group.assetPerformance || [];
  return (
    <div className="rounded-lg bg-gray-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink-900">{group.name}</p>
        {group.adStrength && group.adStrength !== 'UNSPECIFIED' && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STRENGTH_STYLES[group.adStrength] || 'bg-gray-100 text-gray-600'}`}>
            Ad strength: {group.adStrength.toLowerCase()}
          </span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-500">
        <span>Spend: <b className="text-ink-900">{formatCurrency(group.spend, currency)}</b></span>
        <span>Impressions: <b className="text-ink-900">{Number(group.impressions).toLocaleString()}</b></span>
        <span>Clicks: <b className="text-ink-900">{Number(group.clicks).toLocaleString()}</b></span>
        <span>Conversions: <b className="text-ink-900">{Number(group.conversions).toLocaleString()}</b></span>
        <span>Value: <b className="text-ink-900">{formatCurrency(group.conversionsValue, currency)}</b></span>
      </div>
      {assets.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-primary-600">Asset performance ({assets.length})</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {assets.slice(0, 30).map((a, i) => (
              <li key={i} className="flex justify-between gap-2 text-xs text-gray-500">
                <span className="truncate">{a.fieldType.replace(/_/g, ' ').toLowerCase()}: {a.label || '(unnamed)'}</span>
                <span className="shrink-0">{Number(a.impressions).toLocaleString()} impr · {Number(a.conversions).toLocaleString()} conv</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-1 text-[11px] text-gray-400">Last 30 days. Google rates ad strength itself; a new asset group shows zeros until it gets traffic.</p>
    </div>
  );
}

function AdAccountRow({ account, organizationId }) {
  const [disconnect, { isLoading }] = useDisconnectGoogleAdAccountMutation();
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{account.name || account.googleCustomerId}</p>
          <p className="text-xs text-gray-400">
            {account.googleCustomerId} · {account.currencyCode} · {account.status}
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
    </div>
  );
}

function CampaignRow({ campaign }) {
  const insight = campaign.insights?.[0];
  const currency = campaign.adAccount?.currencyCode;
  const spend = Number(insight?.spend);
  const roas = insight && spend > 0 && insight.conversionsValue != null ? Number(insight.conversionsValue) / spend : null;
  const cpc = insight && Number(insight.clicks) > 0 ? spend / Number(insight.clicks) : null;
  const cpm = insight && Number(insight.impressions) > 0 ? (spend / Number(insight.impressions)) * 1000 : null;
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-medium text-ink-900">{campaign.name || campaign.googleCampaignId}</p>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">{campaign.status}</span>
      </div>
      <p className="text-xs text-gray-400">
        {campaign.advertisingChannelType}
        {campaign.dailyBudget != null && ` · Daily budget ${formatCurrency(campaign.dailyBudget, currency)}`}
      </p>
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
            <p className="text-sm font-semibold text-ink-900">{insight.ctr != null ? `${Number(insight.ctr).toFixed(2)}%` : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CPC</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(cpc, currency)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CPM</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(cpm, currency)}</p>
          </div>
        </div>
      ) : (
        <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-400">No performance data yet.</p>
      )}
      {campaign.assetGroups?.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-primary-600">Asset groups ({campaign.assetGroups.length})</summary>
          <div className="mt-2 flex flex-col gap-2">
            {campaign.assetGroups.map((g) => (
              <AssetGroupRow key={g.id} group={g} currency={currency} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export default function GoogleAdsPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();

  const [bannerMessage, setBannerMessage] = useState(null);
  const [bannerIsError, setBannerIsError] = useState(false);

  const { data: accountsData, isLoading: accountsLoading } = useGetGoogleAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: campaignsData, isLoading: campaignsLoading } = useGetGoogleCampaignsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: dashboardData } = useGetGoogleAdsDashboardQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: trendData } = useGetGoogleAdsSpendTrendQuery({ organizationId: activeOrganizationId, days: 30 }, { skip: !activeOrganizationId });
  const [getConnectUrl, { isLoading: connecting, error: connectError }] = useGetGoogleAdsConnectUrlMutation();
  const [syncNow, { isLoading: syncing, data: syncResult }] = useSyncGoogleAdsNowMutation();

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error, notice } = router.query;
    if (connected) {
      setBannerMessage(`Google Ads account connected. Click "Sync now" to import campaigns.${notice ? ` ${String(notice)}` : ''}`);
      setBannerIsError(false);
      router.replace('/ads/campaigns?view=manage&platform=google', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(decodeURIComponent(error));
      setBannerIsError(true);
      router.replace('/ads/campaigns?view=manage&platform=google', undefined, { shallow: true });
    }
  }, [router.isReady, router.query]);

  const handleConnect = async () => {
    const result = await getConnectUrl(activeOrganizationId);
    if (result.data?.url) {
      window.location.href = result.data.url;
    }
  };

  if (accountsLoading || campaignsLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const accounts = accountsData?.adAccounts || [];
  const connectedAccounts = accounts.filter((a) => a.status === 'connected');
  const revokedAccounts = accounts.filter((a) => a.status === 'revoked');
  const campaigns = campaignsData?.campaigns || [];
  const summary = dashboardData?.summary;
  const primaryCurrency = accounts[0]?.currencyCode;

  return (
    <>
      <PanelHeader title="Google Ads" description="Connect your Google Ads accounts and track performance." primary={{ label: '+ Connect ad account', onClick: handleConnect, disabled: connecting }} secondary={connectedAccounts.length > 0 ? [{ label: 'Sync now', onClick: () => syncNow(activeOrganizationId), disabled: syncing }] : []} />

      <Notice message="This imports your existing campaigns, ad groups, and ads read-only — nothing here can create, edit, or spend on your behalf yet." />
      {revokedAccounts.length > 0 && (
        <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div>
            <p className="text-sm font-medium text-ink-900">
              {revokedAccounts.length} account(s) need reconnecting: {revokedAccounts.map((a) => a.name || a.googleCustomerId).join(', ')}
            </p>
            <p className="text-xs text-amber-700">Access was revoked or expired outside the app - real syncing has stopped until you reconnect.</p>
          </div>
          <button
            type="button"
            onClick={handleConnect}
            disabled={connecting}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
          >
            Reconnect
          </button>
        </div>
      )}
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
            <KpiCard label="Clicks" value={formatNumber(summary.clicks)} />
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
        <AnomaliesPanel organizationId={activeOrganizationId} />
      </div>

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
    </>
  );
}
