import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetBusinessContextQuery,
  useGetBusinessBrainVersionsQuery,
  useCompareBusinessBrainVersionsQuery,
} from '../../store/api/businessBrainApi';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

// Business Brain v1/v2/v3: every campaign records which version it was built from, so "why did the AI do this?" can be answered by looking at what it knew then.
function VersionHistory({ organizationId }) {
  const { data, isLoading } = useGetBusinessBrainVersionsQuery(organizationId, { skip: !organizationId });
  const [pair, setPair] = useState(null);
  const { data: diff, isFetching: diffing, error: diffError } = useCompareBusinessBrainVersionsQuery(
    { organizationId, from: pair?.from, to: pair?.to },
    { skip: !pair }
  );
  if (isLoading) return null;
  const versions = data?.versions || [];

  return (
    <section>
      <h2 className="font-display text-base font-semibold text-ink-900">Version history</h2>
      <p className="mb-3 mt-1 text-sm text-gray-500">
        A new version is saved the first time a campaign is built after what the AI knows about your business has changed. Each campaign shows
        which version it was built from.
      </p>
      {versions.length === 0 ? (
        <p className="text-sm text-gray-400">No version yet. Version 1 is saved when you build your first campaign.</p>
      ) : (
        <>
          {data?.hasUnsavedChanges && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
              Your business knowledge has changed since v{data.latestVersion}. The next campaign you build will be saved as v{data.latestVersion + 1}.
            </p>
          )}
          <ul className="flex flex-col divide-y divide-gray-100">
            {versions.map((v, i) => {
              const previous = versions[i + 1];
              return (
                <li key={v.version} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="text-sm font-medium text-ink-900">Business Brain v{v.version}{i === 0 ? ' (latest)' : ''}</p>
                    <p className="text-xs text-gray-500">
                      {new Date(v.createdAt).toLocaleDateString()} · {v.summary?.products ?? 0} products · {v.summary?.personas ?? 0} personas · {v.summary?.competitors ?? 0} competitors ·{' '}
                      {v.campaignsBuiltOnIt} campaign{v.campaignsBuiltOnIt === 1 ? '' : 's'} built on it
                    </p>
                  </div>
                  {previous && (
                    <button
                      type="button"
                      onClick={() => setPair(pair?.to === v.version ? null : { from: previous.version, to: v.version })}
                      className="text-xs font-medium text-primary-600 hover:text-primary-700"
                    >
                      {pair?.to === v.version ? 'Hide' : `What changed since v${previous.version}`}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {pair && (
            <div className="mt-3 rounded-xl bg-gray-50 p-4">
              {diffing ? (
                <Spinner />
              ) : diffError ? (
                <FormError message={diffError?.data?.message} />
              ) : (
                <>
                  <p className="mb-2 text-xs font-medium text-gray-500">
                    v{pair.from} to v{pair.to}: {diff?.comparison?.changes?.length || 0} line(s) changed, {diff?.comparison?.unchangedLines ?? 0} unchanged
                  </p>
                  <div className="flex flex-col gap-1 font-mono text-xs">
                    {(diff?.comparison?.changes || []).map((c, i) => (
                      <p key={i} className={c.type === 'added' ? 'rounded bg-green-50 px-2 py-0.5 text-green-800' : 'rounded bg-red-50 px-2 py-0.5 text-red-800 line-through'}>
                        {c.type === 'added' ? '+ ' : '- '}{c.text}
                      </p>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function BusinessBrainPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: contextData, isLoading: contextLoading } = useGetBusinessContextQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  return (
    <AppLayout workspaceName={orgData?.organization?.name}>
      <PageHeader
        title="Business Brain"
        description="Exactly what the AI is told about your business, built from your brand profile, products, audience, goals and strategy. To change it, edit those; viewing it is always free."
      />

      <div className="mt-6 flex max-w-4xl flex-col gap-8">
        <section>
          <h2 className="font-display text-base font-semibold text-ink-900">What the AI knows today</h2>
          <div className="mt-3 rounded-lg bg-gray-100/70 p-4">
            {contextLoading ? (
              <Spinner />
            ) : (
              <pre className="whitespace-pre-wrap font-sans text-sm text-gray-700">{contextData?.context}</pre>
            )}
          </div>
        </section>

        <VersionHistory organizationId={activeOrganizationId} />
      </div>
    </AppLayout>
  );
}
