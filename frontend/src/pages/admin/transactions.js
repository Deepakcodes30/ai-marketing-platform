import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import { Skeleton, EmptyState, ErrorState } from '../../components/common/states';
import { useAdminAuditLogQuery } from '../../store/api/adminApi';
import { actionLabel, describeChange } from '../../utils/admin';

const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function AuditLog() {
  const [pages, setPages] = useState([null]); // the "before" id of each page opened so far
  const before = pages[pages.length - 1];
  const { data, error, isFetching, refetch } = useAdminAuditLogQuery(before);
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={5} />;
  if (data.entries.length === 0) return <EmptyState>Nothing has been recorded yet.</EmptyState>;
  return (
    <>
      <ul id="audit-log" className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
        {data.entries.map((e) => (
          <li key={e.id} data-audit-action={e.action} className="px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-sm font-medium text-ink-900">{actionLabel(e.action)}</p>
              <p className="text-xs text-gray-500">{when(e.at)}</p>
            </div>
            <p className="break-all text-xs text-gray-500">{e.actor || 'system'}{e.role ? ` · ${e.role.replace(/_/g, ' ')}` : ''}{e.ip ? ` · ${e.ip}` : ''}{e.entityType ? ` · ${e.entityType.replace(/_/g, ' ')} ${e.entityId ?? ''}` : ''}</p>
            {describeChange(e.previous, e.next).map((line) => <p key={line} className="break-all text-sm text-gray-600">{line}</p>)}
            {e.reason && <p className="text-sm text-gray-600">Reason: {e.reason}</p>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-3 text-sm">
        {pages.length > 1 && <button type="button" disabled={isFetching} onClick={() => setPages(pages.slice(0, -1))} className="font-medium text-primary-600 hover:underline">Newer</button>}
        {data.nextBefore && <button type="button" disabled={isFetching} onClick={() => setPages([...pages, data.nextBefore])} className="font-medium text-primary-600 hover:underline">Older</button>}
      </div>
    </>
  );
}

export default function AdminTransactionsPage() {
  return (
    <AdminShell section="transactions">
      {(admin) => (
        <>
          <PageHeader title="Transactions & Audit Logs" description="Who changed what, when and why. Entries cannot be edited or deleted here." />
          <p className="mb-4 text-sm text-gray-500">The list of payments and credit movements arrives in Phase 7.</p>
          {admin.permissions.includes('audit.view') ? <AuditLog /> : <p className="text-sm text-gray-600">The audit log is open to Super Admins and Admins.</p>}
        </>
      )}
    </AdminShell>
  );
}
