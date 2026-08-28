import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetContentPillarsQuery } from '../../store/api/contentPillarApi';
import AppLayout from '../../components/layout/AppLayout';
import ContentPillarGenerationPanel from '../../components/content-pillars/ContentPillarGenerationPanel';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Content pillars</h1>
          <p className="mt-1 text-sm text-gray-500">{pillars.length} pillar(s) so far.</p>
        </div>
        <Link
          href="/content-pillars/new"
          className="shrink-0 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-600"
        >
          + Add pillar
        </Link>
      </div>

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
          <Link
            key={pillar.id}
            href={`/content-pillars/${pillar.id}`}
            className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-primary-300"
          >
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
        ))}
      </div>
    </AppLayout>
  );
}
