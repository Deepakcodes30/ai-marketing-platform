import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useGetPersonaQuery, useUpdatePersonaMutation, useDeletePersonaMutation } from '../../store/api/personaApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import PersonaForm from '../../components/personas/PersonaForm';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import CreateForLinks from '../../components/common/CreateForLinks';

export default function PersonaDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: personaLoading } = useGetPersonaQuery(
    { organizationId: activeOrganizationId, personaId: id },
    { skip: !activeOrganizationId || !id }
  );
  const [updatePersona, { isLoading: saving, isSuccess: saved, error: saveError }] = useUpdatePersonaMutation();
  const [deletePersona, { isLoading: deleting }] = useDeletePersonaMutation();

  if (authLoading || workspaceLoading || personaLoading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const persona = data.persona;

  const handleSubmit = async (payload) => {
    await updatePersona({ organizationId: activeOrganizationId, personaId: id, ...payload });
  };

  // The main audience: the AI writes for this persona first. At most one per business; choosing another replaces it.
  const handlePrimary = async () => {
    await updatePersona({ organizationId: activeOrganizationId, personaId: id, isPrimary: !persona.isPrimary });
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this persona? This cannot be undone.')) return;
    await deletePersona({ organizationId: activeOrganizationId, personaId: id });
    router.push('/settings?view=personas');
  };

  return (
    <AppLayout>
      <PageHeader title={persona.name} description={persona.source === 'ai_generated' ? 'AI generated' : 'Added manually'} secondary={[{ label: persona.isPrimary ? 'Stop using as main audience' : 'Make this my main audience', onClick: handlePrimary, disabled: saving }, { label: 'Delete persona', onClick: handleDelete, disabled: deleting }]} />
      <CreateForLinks personaId={persona.id} label="Create content for this audience" className="-mt-4 mb-6" />

      <div className="mt-8">
        {saved && <Notice message="Persona updated." />}
        <PersonaForm
          initialValues={persona}
          onSubmit={handleSubmit}
          isSaving={saving}
          error={saveError}
          submitLabel="Save changes"
        />
      </div>
    </AppLayout>
  );
}
