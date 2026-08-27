import { useSelector } from 'react-redux';
import Link from 'next/link';
import { useGetMeQuery } from '../store/api/userApi';
import { useGetOrganizationQuery } from '../store/api/organizationApi';
import { useGetBrandProfileQuery } from '../store/api/brandProfileApi';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';

function StatusCard({ eyebrow, title, description, ctaLabel, ctaHref, tone = 'neutral' }) {
  const toneStyles = {
    neutral: 'border-gray-200',
    warning: 'border-amber-200 bg-amber-50',
    action: 'border-primary-200 bg-primary-50',
  };

  return (
    <div className={`rounded-2xl border bg-white p-5 ${toneStyles[tone]}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{eyebrow}</p>
      <p className="mt-2 font-display text-lg font-semibold text-ink-900">{title}</p>
      <p className="mt-1 text-sm text-gray-500">{description}</p>
      <Link href={ctaHref} className="mt-4 inline-block text-sm font-medium text-primary-600 hover:text-primary-700">
        {ctaLabel} →
      </Link>
    </div>
  );
}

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

  const user = userData?.user;
  const organization = orgData?.organization;
  const brandProfile = brandData?.brandProfile;
  const brandComplete = !!(brandProfile?.name && brandProfile?.description);

  return (
    <AppLayout user={user} workspaceName={organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">
        Welcome, {user?.name?.split(' ')[0]}
      </h1>
      <p className="mt-1 text-gray-500">
        Your content calendar, strategy, and campaigns will show up here as we build the next
        steps.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {organization && (
          <StatusCard
            eyebrow="Business"
            title={organization.name}
            description={`${organization.industry} · ${organization.country}`}
            ctaLabel="Switch or manage"
            ctaHref="/workspace"
          />
        )}

        <StatusCard
          eyebrow="Brand profile"
          title={brandComplete ? 'Set up' : 'Not set up yet'}
          description={
            brandComplete
              ? 'Your brand identity is ready for AI features to use.'
              : 'Add your brand details so AI can generate on-brand content.'
          }
          ctaLabel={brandComplete ? 'View or edit' : 'Set it up'}
          ctaHref="/brand"
          tone={brandComplete ? 'neutral' : 'action'}
        />

        {user && (
          <StatusCard
            eyebrow="Account"
            title={user.isEmailVerified ? 'Verified' : 'Email not verified'}
            description={
              user.isEmailVerified
                ? 'Your email is confirmed.'
                : 'Check your inbox for the verification link.'
            }
            ctaLabel="Manage profile"
            ctaHref="/profile"
            tone={user.isEmailVerified ? 'neutral' : 'warning'}
          />
        )}
      </div>
    </AppLayout>
  );
}
