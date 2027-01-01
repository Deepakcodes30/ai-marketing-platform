import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import AdminTabs from '../../components/admin/AdminTabs';
import SearchList from '../../components/admin/SearchList';
import { FieldRow } from '../../components/admin/CostParts';
import { Skeleton, EmptyState, ErrorState } from '../../components/common/states';
import { useAdminAuditLogQuery, useAdminPaymentsQuery, useAdminCreditMovementsQuery } from '../../store/api/adminApi';
import { actionLabel, describeChange } from '../../utils/admin';
import { PAYMENT_STATUS, MOVEMENT_TYPES, AUDIT_AREAS, paymentText, paymentDetails } from '../../utils/adminCustomers';
import { rupees } from '../../utils/adminPricing';

const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const business = (r) => `${r.business || 'Deleted business'} #${r.organizationId}`;

const Payments = () => (
  <SearchList id="payments" label="Find a payment" placeholder="Business, invoice number or payment id" useList={useAdminPaymentsQuery} empty="No payments match that."
    choices={{ key: 'status', label: 'Show', all: 'All completed or failed', options: PAYMENT_STATUS }}>
    {(p) => <FieldRow key={p.id} data={p.id} title={business(p)} right={rupees(p.totalPaise)}>{PAYMENT_STATUS[p.status] || p.status} · {paymentText(p)} · {when(p.paidAt || p.createdAt)} · {paymentDetails(p)}</FieldRow>}
  </SearchList>
);

const Movements = () => (
  <SearchList id="movements" label="Find a business’s credits" placeholder="Business name or number" useList={useAdminCreditMovementsQuery} empty="No credit movements match that."
    choices={{ key: 'type', label: 'Show', all: 'Everything', options: MOVEMENT_TYPES }}>
    {(t) => <FieldRow key={t.id} data={t.id} title={business(t)} right={t.amount > 0 ? `+${t.amount}` : t.amount}>{MOVEMENT_TYPES[t.type] || t.type}{t.action ? ` · ${t.action}` : ''}{t.note ? ` · ${t.note}` : ''} · {when(t.createdAt)}</FieldRow>}
  </SearchList>
);

function AuditLog() {
  const [area, setArea] = useState('');
  const [pages, setPages] = useState([null]); // the "before" id of each page opened so far
  const { data, error, isFetching, refetch } = useAdminAuditLogQuery({ before: pages[pages.length - 1], area });
  return (
    <>
      <div className="mb-4 flex flex-col gap-1.5 sm:max-w-xs">
        <label htmlFor="audit-area" className="text-sm font-medium text-gray-700">Show</label>
        <select id="audit-area" value={area} onChange={(e) => { setPages([null]); setArea(e.target.value); }} className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900">
          <option value="">Everything</option>
          {Object.entries(AUDIT_AREAS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
        </select>
      </div>
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={5} /> : !data.entries.length ? <EmptyState>Nothing has been recorded yet.</EmptyState> : (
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
      )}
      <div className="mt-3 flex gap-3 text-sm">
        {pages.length > 1 && <button type="button" disabled={isFetching} onClick={() => setPages(pages.slice(0, -1))} className="font-medium text-primary-600 hover:underline">Newer</button>}
        {data?.nextBefore && <button type="button" disabled={isFetching} onClick={() => setPages([...pages, data.nextBefore])} className="font-medium text-primary-600 hover:underline">Older</button>}
      </div>
    </>
  );
}

function Transactions({ admin }) {
  const tabs = [
    ...(admin.permissions.includes('transactions.view') ? [['payments', 'Payments'], ['movements', 'Credit movements']] : []),
    ...(admin.permissions.includes('audit.view') ? [['audit', 'Audit log']] : []),
  ];
  const [tab, setTab] = useState(tabs[0][0]);
  return (
    <>
      <PageHeader title="Transactions & Audit Logs" description="Every payment and credit movement, and who changed what, when and why. Nothing here can be edited or deleted." />
      <AdminTabs label="Transactions & Audit Logs" tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'payments' && <Payments />}
      {tab === 'movements' && <Movements />}
      {tab === 'audit' && <AuditLog />}
    </>
  );
}

export default function AdminTransactionsPage() {
  return <AdminShell section="transactions">{(admin) => <Transactions admin={admin} />}</AdminShell>;
}
