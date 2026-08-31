import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetInboxItemsQuery,
  useSyncInboxNowMutation,
  useUpdateInboxItemStatusMutation,
  useSuggestReplyMutation,
  useSendReplyMutation,
  useEscalateInboxItemMutation,
  useImportInboxToLanguageIntelMutation,
} from '../../store/api/inboxApi';
import AppLayout from '../../components/layout/AppLayout';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const TYPE_LABELS = { comment: 'Comment', message: 'Message', mention: 'Mention' };
const CLASSIFICATION_STYLES = {
  customer_question: 'bg-blue-50 text-blue-700',
  complaint: 'bg-danger-50 text-danger-600',
  lead: 'bg-primary-50 text-primary-600',
  spam: 'bg-gray-100 text-gray-400',
  praise: 'bg-emerald-50 text-emerald-700',
  purchase_intent: 'bg-amber-50 text-amber-700',
};
const CLASSIFICATION_LABELS = {
  customer_question: 'Question',
  complaint: 'Complaint',
  lead: 'Lead',
  spam: 'Spam',
  praise: 'Praise',
  purchase_intent: 'Purchase intent',
};
const SEVERITY_STYLES = {
  low: 'bg-gray-100 text-gray-500',
  medium: 'bg-amber-50 text-amber-700',
  high: 'bg-danger-50 text-danger-700',
};
const POTENTIAL_CUSTOMER_CLASSIFICATIONS = ['lead', 'purchase_intent'];

function formatDate(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function InboxRow({ item, organizationId }) {
  const [updateStatus] = useUpdateInboxItemStatusMutation();
  const [suggestReply, { isLoading: suggesting, error: suggestError }] = useSuggestReplyMutation();
  const [sendReply, { isLoading: sending, error: sendError }] = useSendReplyMutation();
  const [escalate, { isLoading: escalating }] = useEscalateInboxItemMutation();
  const [draftReply, setDraftReply] = useState(item.suggestedReply || '');
  const [showReplyBox, setShowReplyBox] = useState(false);

  const isUnread = item.status === 'unread';
  const isComplaint = item.classification === 'complaint';

  const handleSuggest = async () => {
    const result = await suggestReply({ organizationId, itemId: item.id });
    if (result.data?.item?.suggestedReply) {
      setDraftReply(result.data.item.suggestedReply);
      setShowReplyBox(true);
    }
  };

  const handleSend = async () => {
    await sendReply({ organizationId, itemId: item.id, reply: draftReply });
    setShowReplyBox(false);
  };

  return (
    <div className={`rounded-2xl p-4 shadow-sm ${item.escalated ? 'ring-2 ring-danger-300' : ''} ${isUnread ? 'bg-primary-50/40' : 'bg-white'}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
          {item.socialAccount?.accountName || item.platform}
        </span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
          {TYPE_LABELS[item.type]}
        </span>
        {item.classification && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CLASSIFICATION_STYLES[item.classification]}`}>
            {CLASSIFICATION_LABELS[item.classification]}
          </span>
        )}
        {item.severity && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEVERITY_STYLES[item.severity]}`}>
            {item.severity} severity
          </span>
        )}
        {item.escalated && (
          <span className="rounded-full bg-danger-500 px-2 py-0.5 text-xs font-medium text-white">Escalated</span>
        )}
        {item.receivedAt && <span className="text-xs text-gray-400">{formatDate(item.receivedAt)}</span>}
      </div>

      <p className="text-sm font-medium text-ink-900">{item.fromName || 'Unknown'}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{item.content}</p>

      {item.permalink && (
        <a href={item.permalink} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-primary-600 hover:underline">
          View on platform
        </a>
      )}

      {showReplyBox ? (
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            value={draftReply}
            onChange={(e) => setDraftReply(e.target.value)}
            rows={3}
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <FormError message={sendError?.data?.message} />
          <div className="flex gap-2">
            <Button type="button" onClick={handleSend} isLoading={sending} className="text-xs">
              Send reply
            </Button>
            <button type="button" onClick={() => setShowReplyBox(false)} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={item.suggestedReply ? () => setShowReplyBox(true) : handleSuggest}
            disabled={suggesting}
            className="text-xs font-medium text-primary-600 hover:underline"
          >
            {item.suggestedReply ? 'Review reply' : 'Suggest a reply'}
          </button>
          {item.status !== 'read' && (
            <button
              type="button"
              onClick={() => updateStatus({ organizationId, itemId: item.id, status: 'read' })}
              className="text-xs font-medium text-gray-500 hover:text-primary-600"
            >
              Mark read
            </button>
          )}
          {isComplaint && !item.escalated && (
            <button
              type="button"
              onClick={() => escalate({ organizationId, itemId: item.id })}
              disabled={escalating}
              className="text-xs font-medium text-danger-500 hover:underline"
            >
              Escalate
            </button>
          )}
          {item.status !== 'archived' && (
            <button
              type="button"
              onClick={() => updateStatus({ organizationId, itemId: item.id, status: 'archived' })}
              className="text-xs font-medium text-gray-400 hover:text-danger-500"
            >
              Archive
            </button>
          )}
        </div>
      )}
      <FormError message={suggestError?.data?.message} />
    </div>
  );
}

export default function InboxPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('unread');
  const [classificationFilter, setClassificationFilter] = useState('');
  const [potentialCustomersOnly, setPotentialCustomersOnly] = useState(false);

  const { data, isLoading: itemsLoading } = useGetInboxItemsQuery(
    { organizationId: activeOrganizationId, type: typeFilter, status: statusFilter, classification: potentialCustomersOnly ? '' : classificationFilter },
    { skip: !activeOrganizationId }
  );
  const [syncNow, { isLoading: syncing }] = useSyncInboxNowMutation();
  const [importToLanguageIntel, { isLoading: importing }] = useImportInboxToLanguageIntelMutation();
  const [importMessage, setImportMessage] = useState(null);

  if (authLoading || workspaceLoading || itemsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const allItems = data?.items || [];
  const items = potentialCustomersOnly
    ? allItems.filter((i) => POTENTIAL_CUSTOMER_CLASSIFICATIONS.includes(i.classification))
    : allItems;

  const handleImport = async () => {
    const result = await importToLanguageIntel(activeOrganizationId);
    if (result.data) {
      setImportMessage(
        result.data.importedCount > 0
          ? `Imported ${result.data.importedCount} item(s) into Customer Language Intelligence.`
          : 'Nothing new to import — everything eligible has already been imported.'
      );
    }
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Social inbox</h1>
          <p className="mt-1 text-base text-gray-500">Comments, messages, and mentions from your connected accounts.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleImport}
            disabled={importing}
            className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
          >
            Import to Customer Language Intelligence
          </button>
          <Button type="button" onClick={() => syncNow(activeOrganizationId)} isLoading={syncing} className="text-sm">
            Sync now
          </Button>
        </div>
      </div>
      {importMessage && <div className="mt-3"><Notice message={importMessage} /></div>}
      <Notice message="Complaints are automatically assessed for severity. Suggested replies are drafted from your Business Brain and always reviewable before sending — nothing is ever sent automatically." />

      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="w-48">
          <SelectField
            id="typeFilter"
            label="Type"
            options={['All', 'Comment', 'Message', 'Mention']}
            value={typeFilter ? TYPE_LABELS[typeFilter] : 'All'}
            onChange={(e) => {
              const match = Object.entries(TYPE_LABELS).find(([, label]) => label === e.target.value);
              setTypeFilter(match ? match[0] : '');
            }}
          />
        </div>
        <div className="w-48">
          <SelectField
            id="statusFilter"
            label="Status"
            options={['All', 'Unread', 'Read', 'Replied', 'Archived']}
            value={statusFilter ? statusFilter[0].toUpperCase() + statusFilter.slice(1) : 'All'}
            onChange={(e) => setStatusFilter(e.target.value === 'All' ? '' : e.target.value.toLowerCase())}
          />
        </div>
        <div className="w-56">
          <SelectField
            id="classificationFilter"
            label="Classification"
            options={['All', ...Object.values(CLASSIFICATION_LABELS)]}
            value={classificationFilter ? CLASSIFICATION_LABELS[classificationFilter] : 'All'}
            onChange={(e) => {
              const match = Object.entries(CLASSIFICATION_LABELS).find(([, label]) => label === e.target.value);
              setClassificationFilter(match ? match[0] : '');
            }}
            disabled={potentialCustomersOnly}
          />
        </div>
        <label className="flex items-center gap-2 pb-2.5 text-sm text-gray-600">
          <input
            type="checkbox"
            checked={potentialCustomersOnly}
            onChange={(e) => setPotentialCustomersOnly(e.target.checked)}
          />
          🎯 Potential customers only
        </label>
      </div>

      <div className="mt-6 flex flex-col gap-3">
        {items.length === 0 ? (
          <p className="text-sm text-gray-400">Nothing here yet.</p>
        ) : (
          items.map((item) => <InboxRow key={item.id} item={item} organizationId={activeOrganizationId} />)
        )}
      </div>
    </AppLayout>
  );
}
