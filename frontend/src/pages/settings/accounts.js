import Link from 'next/link';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import SettingsPage from '../../components/settings/SettingsPage';
import Section from '../../components/home/Section';
import ViewChips from '../../components/common/ViewChips';
import Spinner from '../../components/common/Spinner';
import SocialAccountsPanel from '../../components/settings/panels/SocialAccountsPanel';
import StoresPanel from '../../components/settings/panels/StoresPanel';
import { ACCOUNT_VIEWS, ACCOUNTS_BASE, settingsView, viewHref } from '../../utils/settingsViews';
import { useGetSocialAccountsQuery } from '../../store/api/socialAccountApi';
import { useGetMetaAdAccountsQuery } from '../../store/api/metaAdsApi';
import { useGetGoogleAdAccountsQuery } from '../../store/api/googleAdsApi';
import { useGetStoresQuery } from '../../store/api/storesApi';
import { accountsOverview, needsReconnect } from '../../utils/settingsHub';

const DOT = { connected: 'bg-emerald-500', partial: 'bg-amber-500', reconnect: 'bg-danger-500', paused: 'bg-gray-300', none: 'bg-gray-300', unknown: 'bg-gray-200' };

function Rows({ rows }) {
  return (
    <ul className="divide-y divide-gray-100">
      {rows.map((r) => (
        <li key={r.key} data-account={r.key} data-state={r.state}>
          <Link href={r.href} className="flex items-center gap-3 py-3 hover:text-primary-700">
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[r.state]}`} />
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-ink-900">{r.label}</span><span className="block truncate text-xs text-gray-500">{r.detail}</span></span>
            <span className="shrink-0 text-xs font-medium text-primary-600">{r.action}{r.manageIn ? ` in ${r.manageIn}` : ''} →</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Every connection in one place: Meta ads, Google ads and the social accounts. Connecting, reconnecting and disconnecting still happen on the existing pages these rows open.
function ConnectedAccountsOverview() {
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const skip = { skip: !organizationId };
  const social = useGetSocialAccountsQuery(organizationId, skip);
  const meta = useGetMetaAdAccountsQuery(organizationId, skip);
  const google = useGetGoogleAdAccountsQuery(organizationId, skip);
  const stores = useGetStoresQuery(organizationId, skip);
  const rows = accountsOverview({ stores: stores.data ? stores.data.connections || [] : null, social: social.data ? social.data.accounts || [] : null, meta: meta.data ? meta.data.adAccounts || [] : null, google: google.data ? google.data.adAccounts || [] : null });
  const ads = rows.filter((r) => r.group === 'ads'); const soc = rows.filter((r) => r.group === 'social'); const shops = rows.filter((r) => r.group === 'store'); const bad = needsReconnect(rows);
  const adsState = { isLoading: meta.isLoading || google.isLoading, isError: (meta.isError || google.isError) && !(meta.isLoading || google.isLoading), refetch: () => { meta.refetch(); google.refetch(); } };
  return (
    <>
      <div className="flex flex-col gap-8">
        {bad > 0 && <p id="reconnect-note" className="text-sm text-danger-600">{bad === 1 ? '1 connection needs reconnecting.' : `${bad} connections need reconnecting.`}</p>}
        <Section id="ads-accounts" title="Ad accounts" state={adsState} lines={2}><Rows rows={ads} /></Section>
        <Section id="social-accounts" title="Social accounts" state={social} lines={2}><Rows rows={soc} /></Section>
        <Section id="store-accounts" title="Online store" state={stores} lines={2}><Rows rows={shops} /></Section>
      </div>
    </>
  );
}

export default function ConnectedAccountsPage() {
  const router = useRouter();
  const view = settingsView(ACCOUNT_VIEWS, router.query.view);
  const body = !router.isReady ? <div className="flex justify-center py-12"><Spinner /></div> : { overview: <ConnectedAccountsOverview />, social: <SocialAccountsPanel />, stores: <StoresPanel /> }[view.key];
  return (
    <SettingsPage title="Connected accounts" intro="The Meta, Google, social and store accounts your marketing runs on.">
      <ViewChips label="Account views" items={ACCOUNT_VIEWS} current={view.key} hrefFor={(v) => viewHref(ACCOUNTS_BASE, v.key)} />
      <div id="accounts-view" data-view={view.key}>{body}</div>
    </SettingsPage>
  );
}
