import { useState } from 'react';
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetCompetitorsQuery, useCreateCompetitorMutation } from '../../store/api/competitorApi';
import AppLayout from '../../components/layout/AppLayout';
import CompetitorSuggestionPanel from '../../components/competitors/CompetitorSuggestionPanel';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function CompetitorsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');

  const { data, isLoading: competitorsLoading } = useGetCompetitorsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [createCompetitor, { isLoading: creating, error: createError }] = useCreateCompetitorMutation();

  if (authLoading || workspaceLoading || competitorsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const competitors = data?.competitors || [];

  const handleAdd = async (e) => {
    e.preventDefault();
    try {
      await createCompetitor({ organizationId: activeOrganizationId, name, website: website || undefined }).unwrap();
      setName('');
      setWebsite('');
    } catch {
      // surfaced via createError
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Competitors</h1>
      <p className="mt-1 text-sm text-gray-500">
        Track competitors and analyze their websites — {competitors.length} tracked so far.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-gray-200 bg-white p-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Add manually</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            <FormError message={createError?.data?.message} />
            <TextField id="name" label="Competitor name" value={name} onChange={(e) => setName(e.target.value)} required />
            <TextField
              id="website"
              label="Website (optional)"
              placeholder="example.com"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
            <Button type="submit" isLoading={creating} className="w-fit">
              Add competitor
            </Button>
          </form>
        </section>

        <CompetitorSuggestionPanel organizationId={activeOrganizationId} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {competitors.length === 0 && (
          <p className="col-span-full text-sm text-gray-400">
            No competitors tracked yet — add one manually or try the AI suggestions above.
          </p>
        )}
        {competitors.map((competitor) => {
          const latestReport = competitor.reports?.[0];
          return (
            <Link
              key={competitor.id}
              href={`/competitors/${competitor.id}`}
              className="rounded-2xl border border-gray-200 bg-white p-5 transition hover:border-primary-300"
            >
              <div className="flex items-center justify-between">
                <p className="font-display text-sm font-semibold text-ink-900">{competitor.name}</p>
                {competitor.source === 'ai_suggested' && (
                  <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
                    AI suggested
                  </span>
                )}
              </div>
              {competitor.website && <p className="mt-1 text-xs text-gray-500">{competitor.website}</p>}
              <p className="mt-3 text-xs text-gray-400">
                {latestReport ? `Last analyzed ${new Date(latestReport.createdAt).toLocaleDateString()}` : 'Not analyzed yet'}
              </p>
            </Link>
          );
        })}
      </div>
    </AppLayout>
  );
}
