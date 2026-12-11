// Moved here from its own page (/personas): the Personas view of Settings > Brand & Business. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetPersonasQuery } from '../../../store/api/personaApi';
import PanelHeader from '../../common/PanelHeader';
import PersonaGenerationPanel from '../../personas/PersonaGenerationPanel';
import Spinner from '../../common/Spinner';
import CreateForLinks from '../../common/CreateForLinks';

export default function PersonasPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: personasLoading } = useGetPersonasQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  if (personasLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const personas = data?.personas || [];

  return (
    <>
      <PanelHeader title="Customer personas" description={`${personas.length} persona(s) so far.`} primary={{ label: '+ Add persona', href: '/personas/new' }} />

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
          <div key={persona.id} data-persona={persona.id} className="rounded-2xl bg-white p-5 shadow-sm transition hover:border-primary-300">
          <Link href={`/personas/${persona.id}`} className="block">
            <div className="flex items-center justify-between">
              <p className="font-display text-sm font-semibold text-ink-900">{persona.name}</p>
              {persona.isPrimary && (
                <span data-primary-persona className="rounded-full bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700">
                  Main audience
                </span>
              )}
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
          <CreateForLinks personaId={persona.id} label="Write for them" className="mt-3 border-t border-gray-100 pt-2" />
          </div>
        ))}
      </div>
    </>
  );
}
