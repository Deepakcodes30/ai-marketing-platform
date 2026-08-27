import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useCreatePersonaMutation } from '../../store/api/personaApi';
import AppLayout from '../../components/layout/AppLayout';
import PersonaForm from '../../components/personas/PersonaForm';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function NewPersonaPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [createPersona, { isLoading: saving, error }] = useCreatePersonaMutation();

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleSubmit = async (payload) => {
    try {
      const data = await createPersona({ organizationId: activeOrganizationId, ...payload }).unwrap();
      router.push(`/personas/${data.persona.id}`);
    } catch {
      // surfaced via error
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Add persona</h1>
      <p className="mt-1 text-sm text-gray-500">Fill in what you know — you can add more later.</p>
      <div className="mt-8">
        <PersonaForm onSubmit={handleSubmit} isSaving={saving} error={error} submitLabel="Create persona" />
      </div>
    </AppLayout>
  );
}
