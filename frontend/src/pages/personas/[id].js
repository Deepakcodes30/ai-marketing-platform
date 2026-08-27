import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useGetPersonaQuery, useUpdatePersonaMutation, useDeletePersonaMutation } from '../../store/api/personaApi';
import AppLayout from '../../components/layout/AppLayout';
import PersonaForm from '../../components/personas/PersonaForm';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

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

  const handleDelete = async () => {
    if (!window.confirm('Delete this persona? This cannot be undone.')) return;
    await deletePersona({ organizationId: activeOrganizationId, personaId: id });
    router.push('/personas');
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">{persona.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {persona.source === 'ai_generated' ? 'AI generated' : 'Added manually'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="rounded-lg border border-danger-500 px-4 py-2 text-sm font-medium text-danger-500 transition hover:bg-danger-50"
        >
          Delete persona
        </button>
      </div>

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
