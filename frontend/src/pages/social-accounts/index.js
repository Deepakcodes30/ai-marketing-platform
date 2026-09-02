import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetSocialAccountsQuery,
  useCaptureFollowerSnapshotsMutation,
  useGetConnectUrlMutation,
  usePauseSocialAccountMutation,
  useResumeSocialAccountMutation,
  useDisconnectSocialAccountMutation,
} from '../../store/api/socialAccountApi';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Notice from '../../components/common/Notice';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

// Only platforms with a real, working connection today. X and LinkedIn are
// intentionally not here yet - each needs its own Developer App prerequisite,
// same as Meta did, and that hasn't been set up.
const PLATFORMS = [
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
];

function PlatformRow({ platform, account, organizationId, onConnect, connecting }) {
  const [pause, { isLoading: pausing }] = usePauseSocialAccountMutation();
  const [resume, { isLoading: resuming }] = useResumeSocialAccountMutation();
  const [disconnect, { isLoading: disconnecting }] = useDisconnectSocialAccountMutation();

  return (
    <div className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        {account?.profilePictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={account.profilePictureUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-50 text-sm font-semibold text-primary-600">
            {platform.label[0]}
          </div>
        )}
        <div>
          <p className="text-sm font-medium text-ink-900">{platform.label}</p>
          <p className="text-xs text-gray-400">
            {account
              ? `${account.accountName || 'Connected'}${account.status !== 'connected' ? ` · ${account.status}` : ''}`
              : 'Not connected'}
          </p>
          {account?.followerCount != null && (
            <p className="text-xs font-medium text-primary-600">{account.followerCount.toLocaleString()} followers</p>
          )}
        </div>
      </div>

      {!account && (
        <Button type="button" onClick={onConnect} isLoading={connecting} className="text-xs">
          Connect
        </Button>
      )}

      {account?.status === 'connected' && (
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

      {account?.status === 'paused' && (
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

      {account && account.status !== 'connected' && account.status !== 'paused' && (
        <div className="flex gap-2">
          <Button type="button" onClick={onConnect} isLoading={connecting} className="text-xs">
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

export default function SocialAccountsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const router = useRouter();
  const [bannerMessage, setBannerMessage] = useState(null);
  const [bannerIsError, setBannerIsError] = useState(false);

  const { data, isLoading: accountsLoading } = useGetSocialAccountsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [getConnectUrl, { isLoading: connecting, error: connectError }] = useGetConnectUrlMutation();
  const [captureSnapshots, { isLoading: capturing }] = useCaptureFollowerSnapshotsMutation();
  const [snapshotMessage, setSnapshotMessage] = useState(null);

  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error } = router.query;
    if (connected) {
      setBannerMessage('Account connected successfully.');
      setBannerIsError(false);
      router.replace('/social-accounts', undefined, { shallow: true });
    } else if (error) {
      setBannerMessage(decodeURIComponent(error));
      setBannerIsError(true);
      router.replace('/social-accounts', undefined, { shallow: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  if (authLoading || workspaceLoading || accountsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const accounts = data?.accounts || [];

  const handleConnect = async () => {
    const result = await getConnectUrl(activeOrganizationId);
    if (result.data?.url) {
      window.location.href = result.data.url;
    }
  };

  const handleCaptureSnapshots = async () => {
    const result = await captureSnapshots(activeOrganizationId);
    if (result.data) {
      setSnapshotMessage(
        result.data.capturedCount > 0
          ? `Captured current follower counts for ${result.data.capturedCount} of ${result.data.accountsChecked} account(s).`
          : `Couldn't reach ${result.data.accountsChecked} account(s) right now — check back shortly.`
      );
    }
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Social account connections</h1>
          <p className="mt-1 text-base text-gray-500">Facebook and Instagram, where Meta's APIs permit.</p>
        </div>
        {accounts.some((a) => a.status === 'connected') && (
          <button
            type="button"
            onClick={handleCaptureSnapshots}
            disabled={capturing}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
          >
            Capture follower counts now
          </button>
        )}
      </div>
      <Notice message="Facebook and Instagram connect through the same step — an Instagram account can only be reached via its linked Facebook Page, so clicking Connect on either one goes through the same Facebook login." />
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
      <FormError message={connectError?.data?.message} />

      <div className="mt-6 flex flex-col gap-3">
        {PLATFORMS.map((platform) => (
          <PlatformRow
            key={platform.key}
            platform={platform}
            account={accounts.find((a) => a.platform === platform.key)}
            organizationId={activeOrganizationId}
            onConnect={handleConnect}
            connecting={connecting}
          />
        ))}
      </div>
    </AppLayout>
  );
}
