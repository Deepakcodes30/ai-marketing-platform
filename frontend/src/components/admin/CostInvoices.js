import { useState } from 'react';
import TextField from '../common/TextField';
import Button from '../common/Button';
import { Skeleton, ErrorState } from '../common/states';
import CostDialog from './CostParts';
import { useAdminInvoicesQuery, useAdminAddInvoiceMutation, useAdminRemoveInvoiceMutation } from '../../store/api/adminApi';
import { amount, count, dayText, providerName, invoiceValues, differenceText } from '../../utils/adminCosts';

const CARD = 'rounded-2xl border border-gray-200 bg-white';
const SELECT = 'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900';

function AddInvoice({ providers, currencies, onClose, onDone }) {
  const [add, state] = useAdminAddInvoiceMutation();
  const [form, setForm] = useState({ provider: providers[0], periodStart: '', periodEnd: '', amount: '', currency: currencies[0], reference: '' });
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <CostDialog id="invoice-form" title="Enter a provider invoice" submit="Save invoice" state={state} onClose={onClose} onDone={onDone} done={() => 'The invoice was saved.'} build={() => invoiceValues(form)} send={add}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invoice-provider" className="text-sm font-medium text-gray-700">Provider</label>
          <select id="invoice-provider" value={form.provider} onChange={(e) => set('provider', e.target.value)} className={SELECT}>{providers.map((p) => <option key={p} value={p}>{providerName(p)}</option>)}</select>
        </div>
        <TextField id="invoice-reference" label="Invoice number" value={form.reference} onChange={(e) => set('reference', e.target.value)} maxLength={120} />
        <TextField id="invoice-start" type="date" label="First day covered" value={form.periodStart} onChange={(e) => set('periodStart', e.target.value)} />
        <TextField id="invoice-end" type="date" label="Last day covered" value={form.periodEnd} onChange={(e) => set('periodEnd', e.target.value)} />
        <TextField id="invoice-amount" inputMode="decimal" label="Amount for this provider" hint="Without tax." value={form.amount} onChange={(e) => set('amount', e.target.value)} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invoice-currency" className="text-sm font-medium text-gray-700">Currency</label>
          <select id="invoice-currency" value={form.currency} onChange={(e) => set('currency', e.target.value)} className={SELECT}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
      </div>
    </CostDialog>
  );
}

function RemoveInvoice({ invoice, onClose, onDone }) {
  const [remove, state] = useAdminRemoveInvoiceMutation();
  return (
    <CostDialog id="invoice-remove" title={`Remove invoice ${invoice.reference}`} submit="Remove" state={state} onClose={onClose} onDone={onDone} done={() => 'The invoice was removed.'} send={(body) => remove({ id: invoice.id, ...body })}>
      <p className="text-sm text-gray-600">It leaves this list. The audit log keeps a record of it.</p>
    </CostDialog>
  );
}

export default function CostInvoices({ canManage, notify }) {
  const { data, error, refetch } = useAdminInvoicesQuery();
  const [open, setOpen] = useState(null);
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={4} />;
  const close = () => setOpen(null);
  const done = (text) => { close(); notify(text); };
  return (
    <div id="cost-invoices" className="flex flex-col gap-3">
      <p className="text-sm text-gray-600">Costs on this screen are estimates worked out from usage. Enter what a provider actually billed to see how close they are.</p>
      {canManage && <div><Button type="button" id="new-invoice" onClick={() => setOpen({ type: 'add' })}>Enter an invoice</Button></div>}
      <ul id="invoice-list" className={`${CARD} divide-y divide-gray-100`}>
        {data.invoices.map((i) => (
          <li key={i.id} data-invoice={i.reference} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="min-w-0 break-words font-medium text-ink-900">{providerName(i.provider)} · {i.reference}</span>
              <span className="font-semibold text-ink-900">{amount(i.amount, i.currency)} billed</span>
            </div>
            <p className="text-xs text-gray-500">{dayText(i.periodStart)} to {dayText(i.periodEnd)} · our estimate {amount(i.estimated, i.currency)} from {count(i.calls)} call(s)</p>
            <p data-difference className="text-gray-700">{differenceText(i)}</p>
            {(i.unknownCalls > 0 || i.chargeUnknownCalls > 0) && <p className="text-xs text-danger-700">The estimate leaves out {[i.unknownCalls ? `${count(i.unknownCalls)} call(s) with no cost` : '', i.chargeUnknownCalls ? `${count(i.chargeUnknownCalls)} failed call(s) with unknown charge` : ''].filter(Boolean).join(' and ')}.</p>}
            {canManage && <button type="button" data-remove onClick={() => setOpen({ type: 'remove', invoice: i })} className="text-sm font-medium text-primary-600 hover:underline">Remove</button>}
          </li>
        ))}
        {!data.invoices.length && <li className="px-4 py-3 text-gray-500 text-sm">No invoices entered yet.</li>}
      </ul>
      {open?.type === 'add' && <AddInvoice providers={data.providers} currencies={data.currencies} onClose={close} onDone={done} />}
      {open?.type === 'remove' && <RemoveInvoice invoice={open.invoice} onClose={close} onDone={done} />}
    </div>
  );
}
