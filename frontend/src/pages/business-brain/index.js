import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetBusinessContextQuery,
  useGetBusinessBrainAnswersQuery,
  useGenerateStandardAnswerMutation,
  useAskBusinessBrainMutation,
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
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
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

      <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-6">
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

      <div className="mt-8">
        <button
          type="button"
          onClick={() => setShowContext((v) => !v)}
          className="text-sm font-medium text-gray-500 hover:text-gray-700"
        >
          {showContext ? 'Hide' : 'View'} raw business context (free — no AI request)
        </button>
        {showContext && (
          <div className="mt-3 rounded-2xl border border-gray-200 bg-gray-50 p-4">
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
