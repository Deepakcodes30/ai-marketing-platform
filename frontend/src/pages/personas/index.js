import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetPersonasQuery } from '../../store/api/personaApi';
import AppLayout from '../../components/layout/AppLayout';
import PersonaGenerationPanel from '../../components/personas/PersonaGenerationPanel';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function PersonasPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: personasLoading } = useGetPersonasQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  if (authLoading || workspaceLoading || personasLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const personas = data?.personas || [];

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Customer personas</h1>
          <p className="mt-1 text-sm text-gray-500">{personas.length} persona(s) so far.</p>
        </div>
        <Link
          href="/personas/new"
          className="shrink-0 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-600"
        >
          + Add persona
        </Link>
      </div>

      <div className="mt-8">
        <PersonaGenerationPanel organizationId={activeOrganizationId} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {personas.length === 0 && (
          <p className="col-span-full text-sm text-gray-400">
            No personas yet — add one manually or generate a batch above.
          </p>
        )}
        {personas.map((persona) => (
          <Link
            key={persona.id}
            href={`/personas/${persona.id}`}
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-primary-300"
          >
            <div className="flex items-center justify-between">
              <p className="font-display text-sm font-semibold text-ink-900">{persona.name}</p>
              {persona.source === 'ai_generated' && (
                <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
                  AI generated
                </span>
              )}
            </div>
            {persona.demographics && (
              <p className="mt-1 text-xs text-gray-500">
                {[persona.demographics.ageRange, persona.demographics.occupation, persona.demographics.location]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {persona.goals?.length > 0 && (
              <p className="mt-2 text-xs text-gray-500">Goals: {persona.goals.slice(0, 2).join(', ')}</p>
            )}
          </Link>
        ))}
      </div>
    </AppLayout>
  );
}
