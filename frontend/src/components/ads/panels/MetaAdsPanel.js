// Moved here from its own page (/meta-ads): the Meta panel of Ads > Campaigns > Manage. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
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
  useGetCampaignMonitoringQuery,
  useGetMetaPixelsQuery,
  useGetMetaAudiencesQuery,
  useSetPrimaryMetaPixelMutation,
} from '../../../store/api/metaAdsApi';
import { useGetAnomaliesQuery, useDetectAnomaliesMutation, useDismissAnomalyMutation, useGenerateAnomalyRecommendationMutation, useGenerateMissingRecommendationsMutation } from '../../../store/api/anomalyDetectionApi';
import PanelHeader from '../../common/PanelHeader';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';
import RecommendationCard from '../../common/RecommendationCard';
import SelectField from '../../common/SelectField';
import CreditCost from '../../common/CreditCost';
import { forAccount, kindLabel, sizeLabel, isAutoManaged, countLabel } from '../../../utils/metaAudiences';

export function formatCurrency(value, currency) {
  if (value == null) return '—';
  // No known currency: the plain number, never a guessed dollar sign.
  return new Intl.NumberFormat(undefined, currency ? { style: 'currency', currency, maximumFractionDigits: 0 } : { maximumFractionDigits: 0 }).format(value);
}
export function formatNumber(value) {
  if (value == null) return '—';
  return new Intl.NumberFormat().format(Math.round(value));
}

// Lightweight, dependency-free bar chart - avoids pulling in a full
// charting library for one spend trend view, especially while the daily
// insight history is still short for a newly-connected account.
export function SpendTrendChart({ trend, currency }) {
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

export function KpiCard({ label, value }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink-900">{value}</p>
    </div>
  );
}

// The saved audiences Meta holds for one ad account (read-only; closed until asked for).
function AudiencesList({ organizationId, account }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useGetMetaAudiencesQuery(organizationId, { skip: !organizationId });
  const list = forAccount(data?.audiences, account.id);
  return (
    <div data-audiences={account.id}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-primary-600 hover:underline">
        {open ? 'Hide audiences' : `Audiences${isLoading || isError ? '' : ` (${list.length})`}`}
      </button>
      {open && (
        <div className="mt-2">
          {isLoading ? <p className="text-xs text-gray-400">Loading…</p> : isError ? (
            <p className="text-xs text-danger-500">The audiences could not be loaded. <button type="button" onClick={() => refetch()} className="font-medium underline">Try again</button></p>
          ) : list.length === 0 ? (
            <p data-audiences-empty className="text-xs text-gray-400">No saved audiences found for this ad account yet. They appear here after a sync, once they exist in Meta.</p>
          ) : (
            <>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
                {list.map((a) => (
                  <li key={a.id} data-audience={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="min-w-0 truncate text-sm text-ink-900">{a.name || a.metaAudienceId}{isAutoManaged(a) && <span className="ml-2 rounded bg-gray-100 px-1.5 text-[11px] text-gray-600">made by the campaign builder</span>}</span>
                    <span className="shrink-0 text-gray-500">{kindLabel(a.subtype)} · {sizeLabel(a.approximateCount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-gray-400">{countLabel(list.length)}. These are read from Meta at each sync; make or change them in Meta or with the campaign builder.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AdAccountRow({ account, organizationId }) {
  const [disconnect, { isLoading }] = useDisconnectMetaAdAccountMutation();
  // Only loaded for a connected account - no point asking Meta for
  // pixels on an account that can't use them anyway.
  const { data: pixelsData, isFetching: pixelsLoading } = useGetMetaPixelsQuery(
    { organizationId, adAccountId: account.id },
    { skip: account.status !== 'connected' }
  );
  const [setPrimaryPixel, { isLoading: settingPixel, error: setPixelError }] = useSetPrimaryMetaPixelMutation();
  const pixels = pixelsData?.pixels || [];
  const primaryPixel = pixels.find((p) => p.isPrimary);

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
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
      {account.status === 'connected' && !pixelsLoading && pixels.length > 0 && (
        <div className="w-72">
          <SelectField
            id={`primary-pixel-${account.id}`}
            label="Primary Pixel (used for conversion tracking and retargeting)"
            // An explicit placeholder, not a cosmetic default to the
            // first real pixel, when nothing has been chosen yet - the
            // whole point of this fix is never silently assuming one.
            options={primaryPixel ? pixels.map((p) => p.name || p.id) : ['Select a Pixel', ...pixels.map((p) => p.name || p.id)]}
            value={primaryPixel?.name || primaryPixel?.id || 'Select a Pixel'}
            onChange={(e) => {
              const match = pixels.find((p) => (p.name || p.id) === e.target.value);
              if (match) setPrimaryPixel({ organizationId, adAccountId: account.id, pixelId: match.id });
            }}
            disabled={settingPixel}
          />
          <FormError message={setPixelError?.data?.message} />
        </div>
      )}
      {account.status === 'connected' && !pixelsLoading && pixels.length === 0 && (
        <p className="text-xs text-gray-400">No Meta Pixel found for this ad account yet. Set one up in Meta Events Manager to enable conversion tracking and retargeting.</p>
      )}
      {account.status === 'connected' && <AudiencesList organizationId={organizationId} account={account} />}
    </div>
  );
}

const METRIC_LABELS = { spend: 'Spend', cpa: 'CPA', roas: 'ROAS', ctr: 'CTR', cpm: 'CPM', frequency: 'Frequency', conversionRate: 'Conversion rate' };

function ChangeBadge({ percentChange }) {
  if (percentChange == null) return <span className="text-gray-400">—</span>;
  const isUp = percentChange > 0;
  const color = isUp ? 'text-danger-500' : 'text-emerald-600'; // for cost-side metrics going up is usually bad; kept neutral color-wise since not every metric here is "up = bad" (ROAS up is good)
  return (
    <span className="font-medium text-ink-900">
      {isUp ? '+' : ''}
      {percentChange.toFixed(1)}%
    </span>
  );
}

// Continuous monitoring for one campaign - real historical data already
// collected by the daily sync, shown as a trend rather than only the
// latest snapshot. The period-over-period comparison here is deliberately
// the same before/after framing Step 39 (Anomaly Detection) will need.
function CampaignMonitoringPanel({ organizationId, campaignId }) {
  const { data, isLoading } = useGetCampaignMonitoringQuery({ organizationId, campaignId, days: 30 });
  if (isLoading) return <p className="mt-3 text-xs text-gray-400">Loading monitoring data…</p>;
  const monitoring = data?.monitoring;
  if (!monitoring || monitoring.series.length === 0) {
    return <p className="mt-3 text-xs text-gray-400">Not enough history yet — check back after a few days of syncing.</p>;
  }

  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <p className="mb-2 text-xs font-medium text-gray-500">Last {monitoring.daysCovered} days, recent half vs. earlier half</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries(METRIC_LABELS).map(([key, label]) => (
          <div key={key} className="rounded-lg bg-gray-50 p-2 text-center">
            <p className="text-[10px] text-gray-400">{label}</p>
            <ChangeBadge percentChange={monitoring.comparison[key]?.percentChange} />
          </div>
        ))}
      </div>
    </div>
  );
}

function CampaignRow({ campaign, organizationId }) {
  const [showMonitoring, setShowMonitoring] = useState(false);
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
      {insight && (
        <button
          type="button"
          onClick={() => setShowMonitoring((v) => !v)}
          className="mt-3 text-xs font-medium text-primary-600 hover:underline"
        >
          {showMonitoring ? 'Hide monitoring' : 'View monitoring'}
        </button>
      )}
      {showMonitoring && <CampaignMonitoringPanel organizationId={organizationId} campaignId={campaign.id} />}
    </div>
  );
}

const SEVERITY_STYLES = { high: 'bg-danger-50 text-danger-600', medium: 'bg-amber-50 text-amber-700', low: 'bg-gray-100 text-gray-500' };
const ANOMALY_LABELS = {
  cpa_spike: 'CPA spike',
  ctr_drop: 'CTR drop',
  creative_fatigue: 'Creative fatigue',
  budget_underspend: 'Budget underspend',
  budget_capped: 'Budget capped',
  tracking_problem: 'Possible tracking problem',
  conversion_drop: 'Conversion drop',
};

// Detected anomalies across every campaign, using research-backed
// thresholds (not arbitrary guesses) applied to the real monitoring data
// already being collected. Detection also runs automatically every 30
// minutes alongside the regular sync - this panel is for reviewing and
// dismissing, not the only way detection happens.
const ACTION_LABELS = {
  replace_creative: 'Replace creative',
  pause_ad: 'Pause ad',
  increase_budget: 'Increase budget',
  decrease_budget: 'Decrease budget',
  shift_budget: 'Shift budget',
  refresh_creative: 'Refresh creative',
  investigate_tracking: 'Investigate tracking',
  no_action_needed: 'No action needed',
};
// "Holding off" is a no-action decision made by the evidence gate, not by the AI's judgement of the numbers.

export function AnomaliesPanel({ organizationId }) {
  const { data, isLoading } = useGetAnomaliesQuery(organizationId, { skip: !organizationId });
  const [detect, { isLoading: detecting, data: detectResult }] = useDetectAnomaliesMutation();
  const [dismiss] = useDismissAnomalyMutation();
  const [generateOne, { isLoading: generatingOne }] = useGenerateAnomalyRecommendationMutation();
  const [generateMissing, { isLoading: generatingMissing }] = useGenerateMissingRecommendationsMutation();

  if (isLoading) return null;
  const anomalies = data?.anomalies || [];
  const missingCount = anomalies.filter((a) => !a.recommendationText).length;

  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold text-ink-900">Anomalies</h2>
        <div className="flex gap-3">
          {missingCount > 0 && (
            <button
              type="button"
              onClick={() => generateMissing(organizationId)}
              disabled={generatingMissing}
              className="text-xs font-medium text-primary-600 hover:underline"
            >
              {generatingMissing ? 'Generating…' : `Get recommendations (${missingCount})`}
            </button>
          )}
          {missingCount > 0 && (
            <CreditCost action="anomaly_recommend_all" />
          )}
          <button
            type="button"
            onClick={() => detect(organizationId)}
            disabled={detecting}
            className="text-xs font-medium text-primary-600 hover:underline"
          >
            {detecting ? 'Checking…' : 'Run detection now'}
          </button>
        </div>
      </div>
      {detectResult && (
        <p className="mb-2 text-xs text-gray-400">
          Checked {detectResult.campaignsChecked} campaign(s), found {detectResult.newAnomaliesFound} new.
        </p>
      )}
      {anomalies.length === 0 ? (
        <p className="text-sm text-gray-400">No active anomalies right now.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {anomalies.map((a) => (
            <div key={a.id} className="rounded-xl bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="mb-1 flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY_STYLES[a.severity]}`}>{a.severity}</span>
                    <span className="text-sm font-medium text-ink-900">{ANOMALY_LABELS[a.type] || a.type}</span>
                    <span className="text-xs text-gray-400">· {a.campaign?.name || a.googleCampaign?.name}</span>
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
                      {a.platform === 'google' ? 'Google' : 'Meta'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600">{a.explanation}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss({ organizationId, anomalyId: a.id })}
                  className="shrink-0 text-xs text-gray-400 hover:text-gray-600"
                >
                  Dismiss
                </button>
              </div>

              {a.recommendationText ? (
                <div className="mt-3 rounded-lg bg-primary-50/50 p-3">
                  <span className="mb-1 inline-block rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-medium text-primary-700">
                    {ACTION_LABELS[a.recommendedAction] || a.recommendedAction}
                  </span>
                  <p className="text-sm text-ink-900">{a.recommendationText}</p>
                  {a.recommendationDetail && (
                    <div className="mt-2">
                      <RecommendationCard
                        confidence={a.recommendationDetail.confidence}
                        risk={a.recommendationDetail.risk}
                        evidence={a.recommendationDetail.evidence}
                        reason={a.recommendationDetail.reason}
                        compact
                      />
                    </div>
                  )}
                </div>
              ) : a.recommendationDetail?.held ? (
                <div className="mt-3 rounded-lg bg-blue-50 p-3">
                  <span className="mb-1 inline-block rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">Observing - no change yet</span>
                  <p className="text-sm text-ink-900">{a.recommendationDetail.held.gate?.summary}</p>
                  <p className="mt-1 text-xs text-gray-500">The signal is kept. It is looked at again automatically, and a recommendation is made then if it still holds.</p>
                </div>
              ) : (
                <>
                <button
                  type="button"
                  onClick={() => generateOne({ organizationId, anomalyId: a.id })}
                  disabled={generatingOne}
                  className="mt-2 text-xs font-medium text-primary-600 hover:underline"
                >
                  Get AI recommendation
                </button>
                <CreditCost action="anomaly_recommend_one" className="ml-2" />
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MetaAdsPanel() {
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
    const { connected, error, notice } = router.query;
    if (connected) {
      setBannerMessage(`Ad account connected. Click "Sync now" to import campaigns.${notice ? ` ${String(notice)}` : ''}`);
      setBannerIsError(false);
      router.replace('/ads/campaigns?view=manage&platform=meta', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(decodeURIComponent(error));
      setBannerIsError(true);
      router.replace('/ads/campaigns?view=manage&platform=meta', undefined, { shallow: true });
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
  const primaryCurrency = accounts[0]?.currency;

  return (
    <>
      <PanelHeader title="Meta Ads" description="Connect your Meta ad accounts and track performance." primary={{ label: '+ Connect ad account', onClick: handleConnect, disabled: connecting }} secondary={connectedAccounts.length > 0 ? [{ label: 'Sync now', onClick: () => syncNow(activeOrganizationId), disabled: syncing }] : []} />

      <Notice message="This imports your existing campaigns, ad sets, ads, creatives, and audiences read-only — nothing here can create, edit, or spend on your behalf yet." />
      {revokedAccounts.length > 0 && (
        <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div>
            <p className="text-sm font-medium text-ink-900">
              {revokedAccounts.length} account(s) need reconnecting: {revokedAccounts.map((a) => a.name || a.metaAdAccountId).join(', ')}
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
              <CampaignRow key={campaign.id} campaign={campaign} organizationId={activeOrganizationId} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
