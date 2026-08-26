import { useSelector } from 'react-redux';
import Link from 'next/link';
import { useGetMeQuery } from '../store/api/userApi';
import { useGetOrganizationQuery } from '../store/api/organizationApi';
import { useGetBrandProfileQuery } from '../store/api/brandProfileApi';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

export default function DashboardPage() {
  const { isLoading: authLoading, status } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data: userData } = useGetMeQuery(undefined, { skip: status !== 'authenticated' });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: brandData } = useGetBrandProfileQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const organization = orgData?.organization;
  const brandProfile = brandData?.brandProfile;
  const brandIncomplete = !brandProfile || !brandProfile.name || !brandProfile.description;

  return (
    <AppLayout user={userData?.user} workspaceName={organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">
        Welcome, {userData?.user?.name?.split(' ')[0]}
      </h1>
      {organization && (
        <p className="mt-2 text-gray-500">
          Working on <span className="font-medium text-ink-900">{organization.name}</span> —{' '}
          {organization.industry}, {organization.country}.
        </p>
      )}
      <p className="mt-4 text-gray-500">
        This is where your brand&apos;s content calendar, strategy, and campaigns will live once
        we build the next steps.
      </p>
      {userData?.user && !userData.user.isEmailVerified && (
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Your email isn&apos;t verified yet — check your inbox for the verification link.
        </div>
      )}
      {brandIncomplete && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-primary-100 bg-primary-50 px-4 py-3 text-sm text-primary-700">
          <span>Your brand profile isn&apos;t set up yet — the AI needs this to generate on-brand content later.</span>
          <Link href="/brand" className="font-medium underline">
            Set it up
          </Link>
        </div>
      )}
    </AppLayout>
  );
}
