// Moved here from its own page (/social-accounts): the Social accounts view of Settings > Connected accounts. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetSocialAccountsQuery,
  useGetSocialProvidersQuery,
  useCaptureFollowerSnapshotsMutation,
  useGetConnectUrlMutation,
  usePauseSocialAccountMutation,
  useResumeSocialAccountMutation,
  useDisconnectSocialAccountMutation,
} from '../../../store/api/socialAccountApi';
import PanelHeader from '../../common/PanelHeader';
import Button from '../../common/Button';
import Notice from '../../common/Notice';
import FormError from '../../common/FormError';
import Spinner from '../../common/Spinner';

// Next has already decoded the query; decoding again can throw on a message that contains a literal "%" (for example "100% of ...").
const safeDecode = (v) => { const s = Array.isArray(v) ? v[0] : v; try { return decodeURIComponent(s); } catch { return String(s); } };

// If the list of connect options cannot be loaded (the server is mid-update, or briefly unreachable), the screen must not lose the
// ability to connect: it falls back to the original Facebook Pages option, which every server has.
const FALLBACK_PROVIDERS = [
  {
    id: 'meta',
    label: 'Facebook Pages',
    description: 'Connect your Facebook Pages. An Instagram account linked to a Page comes along automatically.',
    requirements: 'You need to manage a Facebook Page.',
    platforms: [{ id: 'facebook', label: 'Facebook' }, { id: 'instagram', label: 'Instagram' }],
    configured: true,
  },
];

const STATUS_LABEL = { paused: 'paused', expired: 'login expired', revoked: 'access removed' };
const CONNECTION_NOTE = { facebook_login: 'Connected through Facebook', instagram_login: 'Connected directly with Instagram' };

// A provider card: one way of connecting accounts. Which ones exist comes from the server (GET .../social-accounts/providers),
// so a platform added there (TikTok, LinkedIn ...) appears here with no change to this screen.
function ProviderCard({ provider, onConnect, connecting, busy }) {
  return (
    <div className="flex flex-col justify-between rounded-2xl bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-medium text-ink-900">{provider.label}</p>
        <p className="mt-1 text-xs text-gray-500">{provider.description}</p>
        <p className="mt-2 text-xs text-gray-400">{provider.requirements}</p>
      </div>
      <div className="mt-4">
        {provider.configured ? (
          <Button type="button" onClick={() => onConnect(provider.id)} isLoading={connecting && busy === provider.id} className="text-xs">
            Connect {provider.label}
          </Button>
        ) : (
          <p className="text-xs text-gray-400">Not set up on this server yet.</p>
        )}
      </div>
    </div>
  );
}

function AccountRow({ platform, account, organizationId, onReconnect, connecting }) {
  const [pause, { isLoading: pausing }] = usePauseSocialAccountMutation();
  const [resume, { isLoading: resuming }] = useResumeSocialAccountMutation();
  const [disconnect, { isLoading: disconnecting }] = useDisconnectSocialAccountMutation();

  return (
    <div className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        {account.profilePictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={account.profilePictureUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-600">
            {(platform.label || '?')[0]}
          </div>
        )}
        <div>
          <p className="text-sm font-medium text-ink-900">{platform.label}</p>
          <p className="text-xs text-gray-400">
            {`${account.accountName || 'Connected'}${account.status !== 'connected' ? ` · ${STATUS_LABEL[account.status] || account.status}` : ''}`}
          </p>
          <p className="text-xs text-gray-400">{CONNECTION_NOTE[account.connectionMethod] || ''}</p>
          {account.followerCount != null && (
            <p className="text-xs font-medium text-primary-600">{account.followerCount.toLocaleString()} followers</p>
          )}
        </div>
      </div>

      {account.status === 'connected' && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => pause({ organizationId, accountId: account.id })}
            disabled={pausing}
            className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
          >
            Pause connection
          </button>
          <button
            type="button"
            onClick={() => disconnect({ organizationId, accountId: account.id })}
            disabled={disconnecting}
            className="rounded-lg border border-danger-500 px-3 py-1.5 text-xs font-medium text-danger-500 hover:bg-danger-50 disabled:opacity-50"
          >
            Permanently delete
          </button>
        </div>
      )}

      {account.status === 'paused' && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => resume({ organizationId, accountId: account.id })}
            disabled={resuming}
            className="rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-600 disabled:opacity-50"
          >
            Resume connection
          </button>
          <button
            type="button"
            onClick={() => disconnect({ organizationId, accountId: account.id })}
            disabled={disconnecting}
            className="rounded-lg border border-danger-500 px-3 py-1.5 text-xs font-medium text-danger-500 hover:bg-danger-50 disabled:opacity-50"
          >
            Permanently delete
          </button>
        </div>
      )}

      {account.status !== 'connected' && account.status !== 'paused' && (
        <div className="flex gap-2">
          <Button type="button" onClick={onReconnect} isLoading={connecting} className="text-xs">
            Reconnect
          </Button>
          <button
            type="button"
            onClick={() => disconnect({ organizationId, accountId: account.id })}
            disabled={disconnecting}
            className="rounded-lg border border-danger-500 px-3 py-1.5 text-xs font-medium text-danger-500 hover:bg-danger-50 disabled:opacity-50"
          >
            Permanently delete
          </button>
        </div>
      )}
    </div>
  );
}

// What the capture said, with the numbers: "Facebook (Acme): 1,204 followers. Instagram (acme): could not be read."
const PLATFORM_NAME = { facebook: 'Facebook', instagram: 'Instagram' };
export const followerMessage = (data) => {
  const rows = Array.isArray(data.accounts) ? data.accounts : [];
  const line = (a) => `${PLATFORM_NAME[a.platform] || a.platform}${a.accountName ? ` (${a.accountName})` : ''}: ${a.followerCount == null ? 'could not be read' : `${Number(a.followerCount).toLocaleString()} followers`}`;
  if (rows.length) return `${data.capturedCount > 0 ? 'Follower counts saved. ' : 'No follower count could be read right now. '}${rows.map(line).join('. ')}.`;
  return data.capturedCount > 0 ? `Captured current follower counts for ${data.capturedCount} of ${data.accountsChecked} account(s).` : `Couldn't reach ${data.accountsChecked} account(s) right now — check back shortly.`;
};

export default function SocialAccountsPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const [bannerMessage, setBannerMessage] = useState(null);
  const [bannerIsError, setBannerIsError] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState(null);
  const [busyProvider, setBusyProvider] = useState(null);

  const { data, isLoading: accountsLoading } = useGetSocialAccountsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: providersData, isError: providersFailed } = useGetSocialProvidersQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [getConnectUrl, { isLoading: connecting, error: connectError }] = useGetConnectUrlMutation();
  const [captureSnapshots, { isLoading: capturing }] = useCaptureFollowerSnapshotsMutation();
  const [snapshotMessage, setSnapshotMessage] = useState(null);

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error, notice } = router.query;
    if (connected) {
      setBannerMessage('Account connected successfully.');
      setBannerIsError(false);
      // e.g. "Facebook connected, but no Instagram account is linked to it ..." - explained on screen, not left to a server log
      if (notice) setNoticeMessage(safeDecode(notice));
      router.replace('/settings/accounts?view=social', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(safeDecode(error));
      setBannerIsError(true);
      router.replace('/settings/accounts?view=social', undefined, { shallow: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  if (accountsLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const accounts = data?.accounts || [];

  const providers = providersData?.providers || (providersFailed ? FALLBACK_PROVIDERS : []);
  const labelOf = (platformId) => {
    for (const p of providers) {
      const hit = p.platforms.find((x) => x.id === platformId);
      if (hit) return hit.label;
    }
    return platformId ? platformId[0].toUpperCase() + platformId.slice(1) : '';
  };

  const handleConnect = async (providerId = 'meta') => {
    setBusyProvider(providerId);
    const result = await getConnectUrl({ organizationId: activeOrganizationId, provider: providerId });
    if (result.data?.url) {
      window.location.href = result.data.url;
    }
  };

  const handleCaptureSnapshots = async () => {
    const result = await captureSnapshots(activeOrganizationId);
    if (result.data) setSnapshotMessage(followerMessage(result.data));
  };

  return (
    <>
      <PanelHeader title="Social account connections" description="Connect the accounts you want to post to. Each one is optional - connect only what you use." secondary={accounts.some((a) => a.status === 'connected') ? [{ label: 'Capture follower counts now', onClick: handleCaptureSnapshots, disabled: capturing }] : []} />
      <Notice message="Facebook Pages connect with a Facebook login (an Instagram account linked to a Page comes along). An Instagram Business or Creator account with no Facebook Page can be connected directly instead." />
      {snapshotMessage && (
        <div className="mt-3">
          <Notice message={snapshotMessage} />
        </div>
      )}

      {bannerMessage && (
        <div className="mt-4">
          {bannerIsError ? <FormError message={bannerMessage} /> : <Notice message={bannerMessage} />}
        </div>
      )}
      {noticeMessage && (
        <div className="mt-3">
          <Notice message={noticeMessage} />
        </div>
      )}
      <FormError message={connectError?.data?.message} />

      <h3 className="mt-6 text-sm font-semibold text-ink-900">Add an account</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {providers.map((provider) => (
          <ProviderCard key={provider.id} provider={provider} onConnect={handleConnect} connecting={connecting} busy={busyProvider} />
        ))}
      </div>

      <h3 className="mt-8 text-sm font-semibold text-ink-900">Connected accounts</h3>
      {accounts.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">No accounts connected yet.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {accounts.map((account) => (
            <AccountRow
              key={account.id}
              platform={{ key: account.platform, label: labelOf(account.platform) }}
              account={account}
              organizationId={activeOrganizationId}
              onReconnect={() => handleConnect(account.providerId || 'meta')}
              connecting={connecting && busyProvider === (account.providerId || 'meta')}
            />
          ))}
        </div>
      )}
    </>
  );
}
