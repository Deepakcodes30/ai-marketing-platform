import { useSelector } from 'react-redux';
import { useGetMeQuery } from '../store/api/userApi';
import { useGetOrganizationQuery } from '../store/api/organizationApi';
import PageHeader from '../components/common/PageHeader';
import AppLayout from '../components/layout/AppLayout';
import Spinner from '../components/common/Spinner';
import { useAuthGuard } from '../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../hooks/useWorkspaceGuard';
import { greeting } from '../utils/home';
import SetupChecklist from '../components/home/SetupChecklist';
import NeedsAttention from '../components/home/NeedsAttention';
import KpiStrip from '../components/home/KpiStrip';
import Recommendations from '../components/home/Recommendations';
import NextActions from '../components/home/NextActions';
import Learned from '../components/home/Learned';
import Health from '../components/home/Health';
import Report from '../components/home/Report';
import AuditFindings from '../components/home/AuditFindings';
import RecentActivity from '../components/home/RecentActivity';
import ThisWeek from '../components/home/ThisWeek';

// Home: the old Dashboard and the AI CMO brought together to answer five questions - what is happening, what is going well, what needs me, what should I do next, what has
// the AI learned. Every block reads data the app already has (no new endpoints) and loads, fails and empties on its own. The /cmo, /health-score, /weekly-reports and
// /marketing-audit pages are unchanged and are one click away from the block that summarises them.
export default function HomePage() {
  const { isLoading: authLoading, status } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const organizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const { data: userData } = useGetMeQuery(undefined, { skip: status !== 'authenticated' });
  const { currentData: orgData } = useGetOrganizationQuery(organizationId, { skip: !organizationId });

  if (authLoading || workspaceLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-gray-50"><Spinner /></div>;
  }

  const user = userData?.user;
  const organization = orgData?.organization;
  return (
    <AppLayout user={user} workspaceName={organization?.name}>
      <PageHeader title={greeting(new Date().getHours(), user?.name)} description={`Here's what ${organization?.name ? `${organization.name} needs` : 'your marketing needs'} today.`} />

      <div className="flex flex-col gap-8">
        <SetupChecklist organizationId={organizationId} />
        <NeedsAttention organizationId={organizationId} />
        <KpiStrip organizationId={organizationId} />

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="flex flex-col gap-8 lg:col-span-2">
            <Recommendations organizationId={organizationId} />
            <Learned organizationId={organizationId} />
          </div>
          <div className="flex flex-col gap-8">
            <NextActions organizationId={organizationId} />
            <Health organizationId={organizationId} />
            <Report organizationId={organizationId} />
          </div>
        </div>

        <ThisWeek organizationId={organizationId} />
        <RecentActivity organizationId={organizationId} />
        <AuditFindings organizationId={organizationId} />
      </div>
    </AppLayout>
  );
}
