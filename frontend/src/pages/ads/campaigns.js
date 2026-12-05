import Link from 'next/link';
import { useSelector } from 'react-redux';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useRouter } from 'next/router';
import AdsPage from '../../components/ads/AdsPage';
import { usePlatform } from '../../components/ads/PlatformSwitch';
import CampaignScopeTabs from '../../components/ads/CampaignScopeTabs';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import MetaAdsPanel from '../../components/ads/panels/MetaAdsPanel';
import GoogleAdsPanel from '../../components/ads/panels/GoogleAdsPanel';
import CampaignPlannerPanel from '../../components/ads/panels/CampaignPlannerPanel';
import CampaignBuilderPanel from '../../components/ads/panels/CampaignBuilderPanel';
import OptimizationPanel from '../../components/ads/panels/OptimizationPanel';
import { CAMPAIGN_VIEWS, adsView, viewHref, platformViews, generalViews } from '../../utils/adsViews';
import { useGetMetaAdAccountsQuery, useGetMetaCampaignsQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery, useGetGoogleCampaignsQuery } from '../../store/api/googleAdsApi';
import { MANAGE_HREF, platformLabel, connection, connectionText, campaignRows, campaignSummary } from '../../utils/ads';

const STATUS = { true: 'bg-emerald-50 text-emerald-700', false: 'bg-gray-100 text-gray-500' };

// What is running for the chosen platform. Both platforms' data is requested, but only the chosen one is shown.
function RunningCampaigns({ platform }) {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const metaAccounts = useGetMetaAdAccountsQuery(organizationId, skip);
  const googleAccounts = useGetGoogleAdAccountsQuery(organizationId, skip);
  const metaCampaigns = useGetMetaCampaignsQuery(organizationId, skip);
  const googleCampaigns = useGetGoogleCampaignsQuery(organizationId, skip);
  const accounts = platform === 'google' ? googleAccounts : metaAccounts;
  const campaigns = platform === 'google' ? googleCampaigns : metaCampaigns;
  const label = platformLabel(platform);
  const conn = connection(accounts.data ? accounts.data.adAccounts || [] : null);
  const rows = campaigns.data ? campaignRows(platform, campaigns.data.campaigns) : null;
  const failed = (accounts.isError || campaigns.isError) && !accounts.isLoading && !campaigns.isLoading;
  const loading = accounts.isLoading || campaigns.isLoading;

  return (
    <>
      <div id="campaign-list" className="max-w-4xl">
        {loading ? <Skeleton lines={3} />
          : failed ? <ErrorState error={accounts.error || campaigns.error} onRetry={() => { accounts.refetch(); campaigns.refetch(); }} />
            : conn.state === 'none' ? (
              <div className="rounded-2xl bg-white p-6 shadow-sm"><p className="font-display text-base font-semibold text-ink-900">{label} is not connected</p><p className="mt-1 text-sm text-gray-500">Connect an ad account to see and manage your {label} campaigns here.</p><Link href={MANAGE_HREF[platform]} className="mt-4 inline-block rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600">Connect {label}</Link></div>
            ) : (
              <>
                {conn.state === 'reconnect' && <p className="mb-3 text-sm text-danger-600">{connectionText(conn, label)}. <Link href={MANAGE_HREF[platform]} className="font-medium underline">Reconnect</Link></p>}
                <div className="mb-3 flex items-center justify-between gap-3"><p id="campaign-summary" className="text-sm text-gray-500">{rows ? campaignSummary(rows) : ''}</p><Link href={MANAGE_HREF[platform]} className="text-xs font-medium text-primary-600 hover:underline">Sync and manage in {label}</Link></div>
                {rows && rows.length === 0 ? <p className="text-sm text-gray-400">No {label} campaigns yet. Create one to get started.</p> : (
                  <ul className="flex flex-col gap-2">
                    {(rows || []).map((r) => (
                      <li key={r.id} data-campaign={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
                        <div className="min-w-0"><p className="truncate text-sm font-medium text-ink-900">{r.name}</p><p className="text-xs text-gray-400">{[r.detail, r.budget && `Daily budget ${r.budget}`].filter(Boolean).join(' · ')}</p></div>
                        <div className="flex items-center gap-4 text-xs text-gray-500">
                          {r.spend && <span>{r.spend} spent</span>}{r.conversions && <span>{r.conversions} conversions</span>}
                          <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS[r.active]}`}>{r.status}</span>
                          <Link href={MANAGE_HREF[platform]} className="font-medium text-primary-600 hover:underline">Manage</Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
      </div>
    </>
  );
}

// Campaigns, organised by platform. The top row is Meta | Google | Optimization: Meta and Google each have Running, Manage, Plans and Drafts for that platform
// only, and Optimization (how much the AI may change on its own) sits beside them because it is not about one platform. The address keeps both choices
// (?platform= and ?view=). Each view is the page it used to be.
export default function AdsCampaignsPage() {
  const router = useRouter();
  const platform = usePlatform();
  const view = adsView(CAMPAIGN_VIEWS, router.query.view, platform);
  const general = !!view.general;
  // moving between Meta and Google keeps the view you are on (Plans stays Plans); coming from Optimization lands on Running
  const platformView = general ? 'running' : view.key;
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : {
    running: <RunningCampaigns platform={platform} />,
    manage: platform === 'google' ? <GoogleAdsPanel /> : <MetaAdsPanel />,
    plans: <CampaignPlannerPanel platform={platform} />,
    drafts: <CampaignBuilderPanel platform={platform} />,
    optimization: <OptimizationPanel />,
  }[view.key];
  return (
    <AdsPage title="Campaigns" intro="Everything that is running, and what you have drafted." platform={platform}>
      <CampaignScopeTabs scope={general ? view.key : platform} general={generalViews()} hrefForPlatform={(p) => viewHref('campaigns', platformView, p)} hrefForGeneral={(g) => viewHref('campaigns', g.key, null)} />
      {!general && <ViewChips label="Campaign views" items={platformViews()} current={view.key} hrefFor={(v) => viewHref('campaigns', v.key, platform)} />}
      <div id="campaign-view" data-view={view.key} data-platform={general ? undefined : platform}>{body}</div>
    </AdsPage>
  );
}
