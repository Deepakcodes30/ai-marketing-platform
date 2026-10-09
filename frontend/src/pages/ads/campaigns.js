import Link from 'next/link';
import { useSelector } from 'react-redux';
import AdsPage from '../../components/ads/AdsPage';
import PlatformSwitch, { usePlatform } from '../../components/ads/PlatformSwitch';
import { useGetMetaAdAccountsQuery, useGetMetaCampaignsQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery, useGetGoogleCampaignsQuery } from '../../store/api/googleAdsApi';
import { MANAGE_HREF, platformLabel, connection, connectionText, campaignRows, campaignSummary } from '../../utils/ads';

const STATUS = { true: 'bg-emerald-50 text-emerald-700', false: 'bg-gray-100 text-gray-500' };

// Campaigns for the chosen platform. Both platforms' data is requested on the page, but only the chosen one is shown; managing a campaign opens the platform page.
export default function AdsCampaignsPage() {
  const platform = usePlatform();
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
    <AdsPage title="Campaigns" intro="Everything that is running, and what you have drafted." platform={platform} switcher={<PlatformSwitch />}>
      <div id="campaign-list" className="max-w-4xl">
        {loading ? <div className="animate-pulse space-y-2.5" role="status" aria-label="Loading">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-gray-100" />)}</div>
          : failed ? <p className="text-sm text-gray-500">This could not be loaded. <button type="button" onClick={() => { accounts.refetch(); campaigns.refetch(); }} className="font-medium text-primary-600 hover:underline">Try again</button></p>
            : conn.state === 'none' ? (
              <div className="rounded-2xl bg-white p-6 shadow-sm"><p className="font-display text-base font-semibold text-ink-900">{label} is not connected</p><p className="mt-1 text-sm text-gray-500">Connect an ad account to see and manage your {label} campaigns here.</p><Link href={MANAGE_HREF[platform]} className="mt-4 inline-block rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600">Connect {label}</Link></div>
            ) : (
              <>
                {conn.state === 'reconnect' && <p className="mb-3 text-sm text-danger-600">{connectionText(conn, label)}. <Link href={MANAGE_HREF[platform]} className="font-medium underline">Reconnect</Link></p>}
                <div className="mb-3 flex items-center justify-between gap-3"><p id="campaign-summary" className="text-sm text-gray-500">{rows ? campaignSummary(rows) : ''}</p><Link href={MANAGE_HREF[platform]} className="text-xs font-medium text-primary-600 hover:underline">Sync and manage in {label}</Link></div>
                {rows && rows.length === 0 ? <p className="text-sm text-gray-400">No {label} campaigns yet. Create one to get started.</p> : (
                  <ul className="flex flex-col gap-2">
                    {(rows || []).map((r) => (
                      <li key={r.id} data-campaign={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white px-4 py-3">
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
    </AdsPage>
  );
}
