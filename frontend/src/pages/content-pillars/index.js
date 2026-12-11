import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import ContentPillarGenerationPanel from '../../components/content-pillars/ContentPillarGenerationPanel';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';
import CreateForLinks from '../../components/common/CreateForLinks';

export default function ContentPillarsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: pillarsLoading } = useGetContentPillarsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  if (authLoading || workspaceLoading || pillarsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const pillars = data?.pillars || [];

  return (
    <AppLayout>
      <PageHeader title="Content pillars" description={`${pillars.length} pillar(s) so far.`} primary={{ label: '+ Add pillar', href: '/content-pillars/new' }} />

      <div className="mt-8">
        <ContentPillarGenerationPanel organizationId={activeOrganizationId} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pillars.length === 0 && (
          <p className="col-span-full text-sm text-gray-400">
            No pillars yet — add one manually or generate a batch above.
          </p>
        )}
        {pillars.map((pillar) => (
          <div key={pillar.id} data-pillar={pillar.id} className="rounded-2xl bg-white p-5 shadow-sm transition hover:border-primary-300">
          <Link href={`/content-pillars/${pillar.id}`} className="block">
            <div className="flex items-center justify-between">
              <p className="font-display text-sm font-semibold text-ink-900">{pillar.name}</p>
              {pillar.source === 'ai_generated' && (
                <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
                  AI generated
                </span>
              )}
            </div>
            {pillar.objective && <p className="mt-1 text-xs text-gray-500">{pillar.objective}</p>}
            {pillar.exampleTopics?.length > 0 && (
              <p className="mt-2 text-xs text-gray-500">e.g. {pillar.exampleTopics.slice(0, 2).join(', ')}</p>
            )}
          </Link>
          <CreateForLinks pillarId={pillar.id} className="mt-3 border-t border-gray-100 pt-2" />
          </div>
        ))}
      </div>
    </AppLayout>
  );
}
