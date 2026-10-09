import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useCreateContentPillarMutation } from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import ContentPillarForm from '../../components/content-pillars/ContentPillarForm';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function NewContentPillarPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [createPillar, { isLoading: saving, error }] = useCreateContentPillarMutation();

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleSubmit = async (payload) => {
    try {
      const data = await createPillar({ organizationId: activeOrganizationId, ...payload }).unwrap();
      router.push(`/content-pillars/${data.pillar.id}`);
    } catch {
      // surfaced via error
    }
  };

  return (
    <AppLayout>
      <PageHeader title="Add content pillar" description="Give it a name — you can add more detail anytime." />
      <div className="mt-8">
        <ContentPillarForm onSubmit={handleSubmit} isSaving={saving} error={error} submitLabel="Create pillar" />
      </div>
    </AppLayout>
  );
}
