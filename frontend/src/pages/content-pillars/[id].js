import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetContentPillarQuery,
  useUpdateContentPillarMutation,
  useDeleteContentPillarMutation,
} from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import ContentPillarForm from '../../components/content-pillars/ContentPillarForm';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import CreateForLinks from '../../components/common/CreateForLinks';

export default function ContentPillarDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: pillarLoading } = useGetContentPillarQuery(
    { organizationId: activeOrganizationId, pillarId: id },
    { skip: !activeOrganizationId || !id }
  );
  const [updatePillar, { isLoading: saving, isSuccess: saved, error: saveError }] = useUpdateContentPillarMutation();
  const [deletePillar, { isLoading: deleting }] = useDeleteContentPillarMutation();

  if (authLoading || workspaceLoading || pillarLoading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const pillar = data.pillar;

  const handleSubmit = async (payload) => {
    await updatePillar({ organizationId: activeOrganizationId, pillarId: id, ...payload });
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this content pillar? This cannot be undone.')) return;
    await deletePillar({ organizationId: activeOrganizationId, pillarId: id });
    router.push('/content-pillars');
  };

  return (
    <AppLayout>
      <PageHeader title={pillar.name} description={pillar.source === 'ai_generated' ? 'AI generated' : 'Added manually'} secondary={[{ label: 'Delete pillar', onClick: handleDelete, disabled: deleting }]} />
      <CreateForLinks pillarId={pillar.id} label="Create content for this pillar" className="-mt-4 mb-6" />

      <div className="mt-8">
        {saved && <Notice message="Content pillar updated." />}
        <ContentPillarForm
          initialValues={pillar}
          onSubmit={handleSubmit}
          isSaving={saving}
          error={saveError}
          submitLabel="Save changes"
        />
      </div>
    </AppLayout>
  );
}
