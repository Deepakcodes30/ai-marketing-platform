import { useState } from 'react';
import { formatInr, paymentStatus, paymentTitle } from '../../utils/billing';
import { useDownloadInvoiceMutation } from '../../store/api/billingApi';
import { useGetCreditTransactionsQuery } from '../../store/api/creditsApi';
import { Skeleton, EmptyState, ErrorState } from '../common/states';

const TONE = { success: 'text-success-600', danger: 'text-danger-600', muted: 'text-gray-400' };
const day = (iso) => { const d = new Date(iso || ''); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }); };

export function Payments({ organizationId, payments, catalog }) {
  const [download, { isLoading }] = useDownloadInvoiceMutation();
  const [busyId, setBusyId] = useState(null);
  const [failed, setFailed] = useState(null);
  // One download for either document: an invoice, or the credit note issued when that payment was refunded.
  const get = async (p, note = false) => {
    const key = note ? `cn${p.creditNoteId}` : p.invoiceId;
    setBusyId(key); setFailed(null);
    try {
      const { url } = await download(note ? { organizationId, creditNoteId: p.creditNoteId } : { organizationId, invoiceId: p.invoiceId }).unwrap();
      const a = document.createElement('a');
      a.href = url; a.download = `${String(note ? p.creditNoteNumber : p.invoiceNumber || 'invoice').replace(/\//g, '-')}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch { setFailed(key); } finally { setBusyId(null); }
  };
  if (!payments.length) return <EmptyState>No payments yet.</EmptyState>;
  return (
    <ul id="payments" className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
      {payments.map((p) => {
        const s = paymentStatus(p.status);
        return (
          <li key={p.id} data-payment={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="truncate text-ink-900">{paymentTitle(p, catalog)}</p>
              <p className="text-xs text-gray-400">{day(p.paidAt || p.createdAt)}{p.invoiceNumber ? ` · ${p.invoiceNumber}` : ''}{p.creditNoteNumber ? ` · ${p.creditNoteNumber}` : ''}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-ink-900">{formatInr(p.totalPaise)}</span>
              <span className={`text-xs font-medium ${TONE[s.tone]}`}>{s.label}</span>
              {p.invoiceId && <button type="button" data-invoice={p.invoiceId} disabled={isLoading && busyId === p.invoiceId} onClick={() => get(p)} className="text-xs font-medium text-primary-600 hover:underline disabled:opacity-50">{failed === p.invoiceId ? 'Try again' : 'Invoice PDF'}</button>}
              {p.creditNoteId && <button type="button" data-credit-note={p.creditNoteId} disabled={isLoading && busyId === `cn${p.creditNoteId}`} onClick={() => get(p, true)} className="text-xs font-medium text-primary-600 hover:underline disabled:opacity-50">{failed === `cn${p.creditNoteId}` ? 'Try again' : 'Credit note PDF'}</button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const TYPE_TEXT = { grant: 'Credits added', adjust: 'Adjustment', expire: 'Unused credits expired', refund: 'Credits returned', spend: 'Credits used' };
// What was spent on beats the type; for everything else the recorded note is already a sentence ("Pro monthly credits").
const label = (t) => (t.type === 'spend' && t.action ? t.action.replace(/[._]/g, ' ') : t.type === 'refund' ? TYPE_TEXT.refund : t.note || TYPE_TEXT[t.type] || t.type);

// Credit activity, newest first, loaded a page at a time. The cursor is the id of the oldest row shown.
export function CreditActivity({ organizationId }) {
  const [before, setBefore] = useState(null);
  const [pages, setPages] = useState([]);
  const q = useGetCreditTransactionsQuery({ organizationId, limit: 20, before }, { skip: !organizationId });
  const latest = q.currentData && Array.isArray(q.currentData.transactions) ? q.currentData.transactions : [];
  const rows = [...pages.flat(), ...latest];
  if (q.isLoading && !rows.length) return <Skeleton lines={3} />;
  if (q.isError && !rows.length) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!rows.length) return <EmptyState>No credit activity yet.</EmptyState>;
  const last = latest;
  const more = last.length >= 20;
  const next = () => { setPages((p) => [...p, last]); setBefore(last[last.length - 1].id); };
  return (
    <div>
      <ul id="activity" className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
        {rows.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0"><p className="truncate capitalize text-ink-900">{label(t)}</p><p className="text-xs text-gray-400">{day(t.createdAt)}</p></div>
            <span className={t.amount < 0 ? 'text-ink-900' : 'text-success-600'}>{t.amount > 0 ? '+' : ''}{t.amount.toLocaleString('en-IN')}</span>
          </li>
        ))}
      </ul>
      {more && <button type="button" id="activity-more" disabled={q.isFetching} onClick={next} className="mt-2 text-sm font-medium text-primary-600 hover:underline disabled:opacity-50">{q.isFetching ? 'Loading…' : 'Show older'}</button>}
    </div>
  );
}
