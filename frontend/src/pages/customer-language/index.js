import { useState } from 'react';
import { useSelector } from 'react-redux';
import NextLink from 'next/link';
import {
  useGetCustomerLanguageEntriesQuery,
  useCreateCustomerLanguageEntryMutation,
  useBulkCreateCustomerLanguageEntriesMutation,
  useDeleteCustomerLanguageEntryMutation,
  useAnalyzeCustomerLanguageMutation,
  useGetCustomerLanguageReportsQuery,
} from '../../store/api/customerLanguageApi';
import AppLayout from '../../components/layout/AppLayout';
import SelectField from '../../components/common/SelectField';
import TextArea from '../../components/common/TextArea';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const SOURCE_TYPES = [
  { value: 'review', label: 'Review' },
  { value: 'comment', label: 'Comment' },
  { value: 'support_conversation', label: 'Support conversation' },
  { value: 'survey_response', label: 'Survey response' },
  { value: 'testimonial', label: 'Testimonial' },
];
const SOURCE_LABELS = Object.fromEntries(SOURCE_TYPES.map((s) => [s.value, s.label]));
const MIN_ENTRIES_TO_ANALYZE = 3;

const REPORT_SECTIONS = [
  { key: 'commonProblems', label: 'Common problems' },
  { key: 'commonPhrases', label: 'Common phrases customers use' },
  { key: 'objections', label: 'Objections' },
  { key: 'desiredOutcomes', label: 'Desired outcomes' },
  { key: 'positiveThemes', label: 'Positive themes' },
  { key: 'negativeThemes', label: 'Negative themes' },
];

function ReportView({ report }) {
  return (
    <div className="rounded-2xl bg-white p-6 shadow-sm">
      <p className="mb-4 text-xs text-gray-400">
        Analyzed {report.entryCount} entries · {new Date(report.createdAt).toLocaleString()}
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {REPORT_SECTIONS.map(({ key, label }) => (
          <div key={key}>
            <p className="text-sm font-medium text-ink-900">{label}</p>
            {report.analyzedData[key]?.length > 0 ? (
              <ul className="mt-1 list-disc pl-4 text-sm text-gray-600">
                {report.analyzedData[key].map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-gray-400">None found.</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CustomerLanguagePage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [sourceType, setSourceType] = useState('review');
  const [bulkText, setBulkText] = useState('');

  const { data: entriesData, isLoading: entriesLoading } = useGetCustomerLanguageEntriesQuery(
    activeOrganizationId,
    { skip: !activeOrganizationId }
  );
  const { data: reportsData } = useGetCustomerLanguageReportsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const [bulkCreate, { isLoading: adding, error: addError, isSuccess: added }] =
    useBulkCreateCustomerLanguageEntriesMutation();
  const [deleteEntry] = useDeleteCustomerLanguageEntryMutation();
  const [analyze, { isLoading: analyzing, error: analyzeError }] = useAnalyzeCustomerLanguageMutation();

  if (authLoading || workspaceLoading || entriesLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const entries = entriesData?.entries || [];
  const reports = reportsData?.reports || [];
  const latestReport = reports[0];
  const olderReports = reports.slice(1);

  const handleAdd = async (e) => {
    e.preventDefault();
    const contents = bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length >= 5);
    if (contents.length === 0) return;
    try {
      await bulkCreate({ organizationId: activeOrganizationId, sourceType, contents }).unwrap();
      setBulkText('');
    } catch {
      // surfaced via addError
    }
  };

  const handleDelete = async (entryId) => {
    await deleteEntry({ organizationId: activeOrganizationId, entryId });
  };

  const handleAnalyze = async () => {
    await analyze(activeOrganizationId);
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Customer language intelligence</h1>
      <p className="mt-1 text-sm text-gray-500">
        Paste in reviews, comments, support conversations, survey responses, or testimonials — one per
        line — and let AI find the patterns worth using in content and ads.
      </p>
      <div className="mt-3">
        <Notice
          message={
            <>
              Already have real customer comments and messages? Import them directly from your{' '}
              <NextLink href="/inbox" className="font-medium underline">
                Inbox
              </NextLink>{' '}
              instead of retyping them.
            </>
          }
        />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Add entries</h2>
          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            <FormError message={addError?.data?.message} />
            {added && <Notice message="Entries added." />}
            <SelectField
              id="sourceType"
              label="Source type"
              options={SOURCE_TYPES.map((s) => s.label)}
              value={SOURCE_LABELS[sourceType]}
              onChange={(e) => {
                const match = SOURCE_TYPES.find((s) => s.label === e.target.value);
                setSourceType(match?.value || 'review');
              }}
            />
            <TextArea
              id="bulkText"
              label="Paste text — one entry per line"
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'The zipper broke after 2 weeks...\nLove the laptop compartment!\nWish it came in more colors.'}
            />
            <Button type="submit" isLoading={adding} className="w-fit">
              Add entries
            </Button>
          </form>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Collected entries</h2>
          <p className="mb-4 text-xs text-gray-400">
            {entries.length} entries collected
            {entries.length < MIN_ENTRIES_TO_ANALYZE &&
              ` — add at least ${MIN_ENTRIES_TO_ANALYZE} before analyzing`}
            .
          </p>
          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {entries.map((entry) => (
              <div key={entry.id} className="flex items-start justify-between gap-2 rounded-lg bg-gray-50 p-2.5">
                <div className="min-w-0">
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
                    {SOURCE_LABELS[entry.sourceType]}
                  </span>
                  <p className="mt-1 truncate text-sm text-gray-600">{entry.content}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(entry.id)}
                  className="shrink-0 text-gray-400 hover:text-danger-500"
                  aria-label="Delete entry"
                >
                  ×
                </button>
              </div>
            ))}
            {entries.length === 0 && <p className="text-sm text-gray-400">No entries yet.</p>}
          </div>

          <FormError message={analyzeError?.data?.message} />
          <Button
            type="button"
            onClick={handleAnalyze}
            isLoading={analyzing}
            disabled={entries.length < MIN_ENTRIES_TO_ANALYZE}
            className="mt-4 w-fit"
          >
            Analyze
          </Button>
        </section>
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Latest analysis</h2>
        {latestReport ? (
          <ReportView report={latestReport} />
        ) : (
          <p className="text-sm text-gray-400">No analysis yet — add entries and click Analyze above.</p>
        )}
      </div>

      {olderReports.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Previous analyses</h2>
          <div className="flex flex-col gap-4">
            {olderReports.map((report) => (
              <ReportView key={report.id} report={report} />
            ))}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
