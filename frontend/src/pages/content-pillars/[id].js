import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetContentPillarQuery,
  useUpdateContentPillarMutation,
  useDeleteContentPillarMutation,
} from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import ContentPillarForm from '../../components/content-pillars/ContentPillarForm';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">{pillar.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {pillar.source === 'ai_generated' ? 'AI generated' : 'Added manually'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="rounded-lg border border-danger-500 px-4 py-2 text-sm font-medium text-danger-500 transition hover:bg-danger-50"
        >
          Delete pillar
        </button>
      </div>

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
