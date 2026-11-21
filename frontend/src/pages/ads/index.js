import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import Spinner from '../../components/common/Spinner';
import { createIntentTarget } from '../../utils/legacyRoutes';
import AdsPage from '../../components/ads/AdsPage';
import Section from '../../components/home/Section';
import { useGetMetaAdAccountsQuery, useGetMetaAdsDashboardQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery, useGetGoogleCampaignsQuery } from '../../store/api/googleAdsApi';
import { useGetHomeSummaryQuery } from '../../store/api/homeDashboardApi';
import { MANAGE_HREF, connection, connectionText, platformTiles, accountCurrency, adsAttention } from '../../utils/ads';
import { attentionHeadline } from '../../utils/home';

const DOT = { connected: 'bg-emerald-500', partial: 'bg-amber-500', reconnect: 'bg-danger-500', none: 'bg-gray-300', unknown: 'bg-gray-200' };

function PlatformCard({ platform, label, conn, tiles, state }) {
  const failed = state.isError && !state.isLoading;
  return (
    <section id={`platform-${platform}`} aria-label={`${label} overview`} className="border-t border-gray-200 pt-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink-900">{label}</h2>
        <Link href={conn.state === 'none' || conn.state === 'reconnect' ? MANAGE_HREF[platform] : `/ads/campaigns?platform=${platform}`} className={conn.state === 'none' || conn.state === 'reconnect' ? 'rounded-lg border border-primary-200 bg-primary-50 px-3 py-1 text-sm font-medium text-primary-700 transition hover:bg-primary-100' : 'text-sm font-medium text-primary-600 hover:underline'}>
          {conn.state === 'none' ? 'Connect' : conn.state === 'reconnect' ? 'Reconnect' : 'Campaigns'}
        </Link>
      </div>
      <p className="mt-1 flex items-center gap-2 text-sm text-gray-600"><span aria-hidden className={`h-2 w-2 rounded-full ${DOT[conn.state]}`} />{state.isLoading ? 'Loading…' : failed ? 'This could not be loaded.' : connectionText(conn, label)}{failed && <button type="button" onClick={() => state.refetch()} className="font-medium text-primary-600 hover:underline">Try again</button>}</p>
      {conn.state !== 'none' && conn.state !== 'unknown' && (tiles
        ? <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{tiles.filter((t) => t.value).map((t) => <div key={t.key}><dt className="text-sm text-gray-500">{t.label}</dt><dd className="tabular mt-1 font-display text-2xl font-bold text-ink-900">{t.value}</dd></div>)}</dl>
        : <p className="mt-4 text-sm text-gray-400">No results yet. Numbers appear once your campaigns have run.</p>)}
      {tiles && conn.state !== 'none' && <p className="mt-3 text-xs text-gray-500">Last 30 days</p>}
    </section>
  );
}

// The front page of Ads: are the accounts connected, how are they doing, and what needs a decision. Both platforms side by side; the other tabs go deeper.
export default function AdsOverviewPage() {
  const router = useRouter();
  const createTarget = router.isReady ? createIntentTarget(router.query) : null;
  useEffect(() => { if (createTarget) router.replace(createTarget); }, [createTarget]); // eslint-disable-line react-hooks/exhaustive-deps
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const metaAccounts = useGetMetaAdAccountsQuery(organizationId, skip);
  const googleAccounts = useGetGoogleAdAccountsQuery(organizationId, skip);
  const metaDash = useGetMetaAdsDashboardQuery(organizationId, skip);
  const googleCampaigns = useGetGoogleCampaignsQuery(organizationId, skip);
  const home = useGetHomeSummaryQuery(organizationId, skip);

  const metaList = metaAccounts.data ? metaAccounts.data.adAccounts || [] : null;
  const googleList = googleAccounts.data ? googleAccounts.data.adAccounts || [] : null;
  const conn = { meta: connection(metaList), google: connection(googleList) };
  const attn = adsAttention(home.data?.summary?.needsAttention, conn);

  if (createTarget) return <div data-create-forward className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  return (
    <AdsPage title="Ads" intro="Your Meta and Google advertising in one place." platform="meta">
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <PlatformCard platform="meta" label="Meta" conn={conn.meta} state={metaAccounts} tiles={platformTiles('meta', { summary: metaDash.data?.summary, currency: accountCurrency(metaList) })} />
        <PlatformCard platform="google" label="Google" conn={conn.google} state={googleAccounts} tiles={platformTiles('google', { campaigns: googleCampaigns.data?.campaigns, currency: accountCurrency(googleList) })} />
      </div>
      <div className="mt-8 max-w-3xl">
        <Section id="ads-attention" title="Needs your attention" state={home} lines={3} empty={attn.length === 0 && !home.isLoading ? 'Nothing needs your attention right now.' : undefined}>
          <p className="mb-2 text-sm text-gray-500">{attentionHeadline(attn)}</p>
          <ul className="divide-y divide-amber-100 overflow-hidden rounded-xl border border-amber-200 bg-amber-50/40">
            {attn.map((i) => (
              <li key={i.key}><Link href={i.href} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-900 hover:bg-amber-50">
                <span>{i.label}</span>
                {i.kind === 'count' ? <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-semibold text-white">{i.count}</span> : <span className="text-xs font-medium text-primary-600">{i.cta} →</span>}
              </Link></li>
            ))}
          </ul>
        </Section>
      </div>
      <p className="mt-8 text-sm text-gray-500">Looking for the planner, builder or optimization? They are under <span className="font-medium text-ink-900">More</span> above.</p>
    </AdsPage>
  );
}
