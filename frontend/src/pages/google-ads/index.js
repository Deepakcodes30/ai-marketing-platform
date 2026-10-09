import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/router';
import {
  useGetGoogleAdsConnectUrlMutation,
  useGetGoogleAdAccountsQuery,
  useDisconnectGoogleAdAccountMutation,
  useSyncGoogleAdsNowMutation,
  useGetGoogleCampaignsQuery,
} from '../../store/api/googleAdsApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function formatCurrency(value, currency) {
  if (value == null) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(value);
}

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
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-ink-900">{group.name}</p>
        {group.adStrength && group.adStrength !== 'UNSPECIFIED' && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STRENGTH_STYLES[group.adStrength] || 'bg-gray-100 text-gray-600'}`}>
            Ad strength: {group.adStrength.toLowerCase()}
          </span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-500 sm:grid-cols-5">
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

function CampaignRow({ campaign }) {
  const insight = campaign.insights?.[0];
  const currency = campaign.adAccount?.currencyCode;
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-ink-900">{campaign.name}</p>
          <p className="text-xs text-gray-400">
            {campaign.advertisingChannelType} · {campaign.status}
          </p>
        </div>
        <span className="text-xs text-gray-400">Daily budget: {formatCurrency(campaign.dailyBudget, currency)}</span>
      </div>
      {insight ? (
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-4">
          <div>
            <p className="text-xs text-gray-400">Spend (30d)</p>
            <p className="text-sm font-semibold text-ink-900">{formatCurrency(insight.spend, currency)}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Clicks</p>
            <p className="text-sm font-semibold text-ink-900">{insight.clicks?.toLocaleString()}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">CTR</p>
            <p className="text-sm font-semibold text-ink-900">{insight.ctr != null ? `${Number(insight.ctr).toFixed(2)}%` : '—'}</p>
          </div>
          <div>
            <p className="text-xs text-gray-400">Conversions</p>
            <p className="text-sm font-semibold text-ink-900">{insight.conversions?.toLocaleString()}</p>
          </div>
        </div>
      ) : (
        <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-400">No performance data yet.</p>
      )}
      {campaign.assetGroups?.length > 0 && (
        <div className="mt-3 flex flex-col gap-2 border-t border-gray-100 pt-3">
          <p className="text-xs font-medium text-gray-500">Asset groups</p>
          {campaign.assetGroups.map((g) => (
            <AssetGroupRow key={g.id} group={g} currency={currency} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function GoogleAdsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();

  const [bannerMessage, setBannerMessage] = useState(null);
  const [bannerIsError, setBannerIsError] = useState(false);

  const { data: accountsData, isLoading: accountsLoading } = useGetGoogleAdAccountsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: campaignsData, isLoading: campaignsLoading } = useGetGoogleCampaignsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [getConnectUrl, { isLoading: connecting, error: connectError }] = useGetGoogleAdsConnectUrlMutation();
  const [syncNow, { isLoading: syncing, data: syncResult }] = useSyncGoogleAdsNowMutation();
  const [disconnect] = useDisconnectGoogleAdAccountMutation();

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error } = router.query;
    if (connected) {
      setBannerMessage('Google Ads account connected. Click "Sync now" to import campaigns.');
      setBannerIsError(false);
      router.replace('/google-ads', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(decodeURIComponent(error));
      setBannerIsError(true);
      router.replace('/google-ads', undefined, { shallow: true });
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
  const campaigns = campaignsData?.campaigns || [];
  const connectedAccounts = accounts.filter((a) => a.status === 'connected');
  const revokedAccounts = accounts.filter((a) => a.status === 'revoked');

  return (
    <AppLayout>
      <PageHeader title="Google Ads" /><Notice message="This imports your existing Google Ads campaigns, ad groups, and ads read-only — nothing here can create, edit, or spend on your behalf yet." />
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

      <div className="mt-6 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-ink-900">Connected accounts</h2>
        <div className="flex gap-3">
          {connectedAccounts.length > 0 && (
            <Button type="button" onClick={() => syncNow(activeOrganizationId)} isLoading={syncing} className="text-sm">
              Sync now
            </Button>
          )}
          <Button type="button" onClick={handleConnect} isLoading={connecting} className="text-sm">
            Connect Google Ads account
          </Button>
        </div>
      </div>

      {connectedAccounts.length === 0 ? (
        <p className="mt-3 text-sm text-gray-400">No Google Ads account connected yet.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {connectedAccounts.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-xl bg-white p-4 shadow-sm">
              <div>
                <p className="text-sm font-medium text-ink-900">{a.name || a.googleCustomerId}</p>
                <p className="text-xs text-gray-400">
                  {a.googleCustomerId} · {a.currencyCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => disconnect({ organizationId: activeOrganizationId, adAccountId: a.id })}
                className="text-xs text-gray-400 hover:text-danger-600"
              >
                Disconnect
              </button>
            </div>
          ))}
        </div>
      )}

      {revokedAccounts.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          <Notice message="Google access for the account(s) below has been revoked or expired - this usually happens outside the app (e.g. removed from your Google Account's security settings). Reconnect to resume syncing." />
          {revokedAccounts.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div>
                <p className="text-sm font-medium text-ink-900">{a.name || a.googleCustomerId}</p>
                <p className="text-xs text-amber-700">Needs reconnection - real syncing has stopped for this account.</p>
              </div>
              <Button type="button" onClick={handleConnect} isLoading={connecting} className="text-xs">
                Reconnect
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Campaigns</h2>
        {campaigns.length === 0 ? (
          <p className="text-sm text-gray-400">No campaigns synced yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {campaigns.map((c) => (
              <CampaignRow key={c.id} campaign={c} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
