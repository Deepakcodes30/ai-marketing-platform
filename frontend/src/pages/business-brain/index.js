import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetBusinessContextQuery,
  useGetBusinessBrainAnswersQuery,
  useGenerateStandardAnswerMutation,
  useAskBusinessBrainMutation,
  useGetBusinessBrainVersionsQuery,
  useCompareBusinessBrainVersionsQuery,
} from '../../store/api/businessBrainApi';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import AppLayout from '../../components/layout/AppLayout';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

function QuestionCard({ item, organizationId }) {
  const [generate, { isLoading, error }] = useGenerateStandardAnswerMutation();

  const handleGenerate = () => generate({ organizationId, questionKey: item.key });

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="font-display text-sm font-semibold text-ink-900">{item.question}</p>
      {item.answer ? (
        <>
          <p className="mt-2 text-sm text-gray-600">{item.answer}</p>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isLoading}
            className="mt-3 text-xs font-medium text-primary-600 hover:text-primary-700 disabled:opacity-50"
          >
            {isLoading ? 'Regenerating…' : 'Regenerate'}
          </button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-400">Not generated yet.</p>
          <Button type="button" onClick={handleGenerate} isLoading={isLoading} className="mt-3 w-fit text-xs">
            Generate answer
          </Button>
        </>
      )}
      <FormError message={error?.data?.message} />
    </div>
  );
}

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
    <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Version history</h2>
      <p className="mb-4 text-xs text-gray-400">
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
    </div>
  );
}

export default function BusinessBrainPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [showContext, setShowContext] = useState(false);
  const [customQuestion, setCustomQuestion] = useState('');

  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: answersData, isLoading: answersLoading } = useGetBusinessBrainAnswersQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: contextData, isLoading: contextLoading } = useGetBusinessContextQuery(activeOrganizationId, {
    skip: !activeOrganizationId || !showContext,
  });
  const [askQuestion, { data: askResult, isLoading: asking, error: askError }] = useAskBusinessBrainMutation();

  if (authLoading || workspaceLoading || answersLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const answers = answersData?.answers || [];

  const handleAsk = async (e) => {
    e.preventDefault();
    if (!customQuestion.trim()) return;
    await askQuestion({ organizationId: activeOrganizationId, question: customQuestion });
  };

  return (
    <AppLayout workspaceName={orgData?.organization?.name}>
      <h1 className="font-display text-2xl font-bold text-ink-900">Business Brain</h1>
      <p className="mt-1 text-sm text-gray-500">
        Everything collected so far — brand profile, products, and website import — combined into one
        knowledge base every future AI feature will use. Generating an answer uses one AI request; viewing
        this page never does.
      </p>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {answers.map((item) => (
          <QuestionCard key={item.key} item={item} organizationId={activeOrganizationId} />
        ))}
      </div>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Ask something else</h2>
        <p className="mb-4 text-xs text-gray-400">Uses one AI request per question.</p>
        <form onSubmit={handleAsk} className="flex items-end gap-3">
          <div className="flex-1">
            <TextField
              id="customQuestion"
              label="Question"
              placeholder="e.g. What objections might customers have?"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              disabled={asking}
            />
          </div>
          <Button type="submit" isLoading={asking} className="mb-0.5">
            Ask
          </Button>
        </form>
        <FormError message={askError?.data?.message} />
        {askResult?.answer && (
          <div className="mt-4 rounded-lg bg-primary-50 p-3 text-sm text-primary-700">
            {askResult.answer.answer}
          </div>
        )}
      </div>

      <VersionHistory organizationId={activeOrganizationId} />

      <div className="mt-8">
        <button
          type="button"
          onClick={() => setShowContext((v) => !v)}
          className="text-sm font-medium text-gray-500 hover:text-gray-700"
        >
          {showContext ? 'Hide' : 'View'} raw business context (free — no AI request)
        </button>
        {showContext && (
          <div className="mt-3 rounded-2xl bg-white p-4 shadow-sm">
            {contextLoading ? (
              <Spinner />
            ) : (
              <pre className="whitespace-pre-wrap font-sans text-xs text-gray-600">{contextData?.context}</pre>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
