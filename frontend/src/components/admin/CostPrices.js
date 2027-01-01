import { useState } from 'react';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import { Skeleton, ErrorState } from '../common/states';
import CostDialog from './CostParts';
import { errorText } from './CreditChange';
import {
  useAdminProviderPricesQuery, useAdminPublishProviderPriceMutation, useAdminWithdrawProviderPriceMutation, useAdminRecalculatePreviewMutation, useAdminRecalculateMutation,
} from '../../store/api/adminApi';
import { amount, count, dayText, today, providerName, pricesText, fieldsFor, rateValues, fxValues } from '../../utils/adminCosts';

const CARD = 'rounded-2xl border border-gray-200 bg-white';
const LINK = 'text-sm font-medium text-primary-600 hover:underline';
const SELECT = 'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900';
const STATE = { published: '', upcoming: 'starts later', withdrawn: 'withdrawn' };

const Versions = ({ list, text, canManage, onWithdraw }) => (
  <ul className="mt-2 flex flex-col gap-2 border-l-2 border-gray-100 pl-3">
    {list.map((v) => (
      <li key={v.id} data-version={v.state} className="text-xs text-gray-600">
        <span className={v.state === 'withdrawn' ? 'line-through' : ''}>From {dayText(v.effectiveFrom)}: {text(v)}</span>
        {STATE[v.state] ? ` · ${STATE[v.state]}` : ''}<span className="block break-all text-gray-400">Source: {v.source}</span>
        {canManage && v.state !== 'withdrawn' && <button type="button" data-withdraw onClick={() => onWithdraw(v)} className={LINK}>Withdraw</button>}
      </li>
    ))}
  </ul>
);

function RateDialog({ model, fields, currencies, onClose, onDone }) {
  const [publish, state] = useAdminPublishProviderPriceMutation();
  const [form, setForm] = useState(() => ({ currency: model.current?.currency || 'USD', prices: Object.fromEntries(fieldsFor(model).map((k) => [k, model.current?.prices[k] !== undefined ? String(model.current.prices[k]) : ''])), effectiveFrom: today(), source: '' }));
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <CostDialog id="rate-form" title={`Price of ${model.model}`} submit="Save price" state={state} onClose={onClose} onDone={onDone} done={() => 'The price was saved. Calls from now on use it.'}
      build={() => { const built = rateValues(form); return built.problems ? built : { values: { provider: model.provider, model: model.model, ...built.values } }; }}
      send={(body) => publish({ kind: 'rate', ...body })}>
      <p className="text-sm text-gray-600">Copy the numbers from {providerName(model.provider)}’s own price page or your invoice. Leave a box empty if it does not apply.</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="currency" className="text-sm font-medium text-gray-700">Currency</label>
        <select id="currency" value={form.currency} onChange={(e) => set('currency', e.target.value)} className={SELECT}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.keys(form.prices).map((k) => <TextField key={k} id={`price-${k}`} inputMode="decimal" label={fields[k]} value={form.prices[k]} onChange={(e) => set('prices', { ...form.prices, [k]: e.target.value })} />)}
      </div>
      <TextField id="rate-from" type="date" label="Applies from" hint="An earlier date lets you fill in the cost of calls already made." value={form.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
      <TextField id="rate-source" label="Where this price comes from" hint="The price page’s address or an invoice number." value={form.source} onChange={(e) => set('source', e.target.value)} maxLength={300} />
    </CostDialog>
  );
}

function FxDialog({ onClose, onDone }) {
  const [publish, state] = useAdminPublishProviderPriceMutation();
  const [form, setForm] = useState({ rate: '', effectiveFrom: today(), source: '' });
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <CostDialog id="fx-form" title="Exchange rate" submit="Save rate" state={state} onClose={onClose} onDone={onDone} done={() => 'The exchange rate was saved.'}
      build={() => fxValues(form)} send={(body) => publish({ kind: 'fx', ...body })}>
      <TextField id="fx-rate" inputMode="decimal" label="Rupees for one US dollar" value={form.rate} onChange={(e) => set('rate', e.target.value)} />
      <TextField id="fx-from" type="date" label="Applies from" value={form.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
      <TextField id="fx-source" label="Where this rate comes from" value={form.source} onChange={(e) => set('source', e.target.value)} maxLength={300} />
    </CostDialog>
  );
}

function WithdrawDialog({ kind, version, onClose, onDone }) {
  const [withdraw, state] = useAdminWithdrawProviderPriceMutation();
  return (
    <CostDialog id="withdraw-form" title="Withdraw this price" submit="Withdraw" state={state} onClose={onClose} onDone={onDone} done={() => 'Withdrawn.'} send={(body) => withdraw({ kind, id: version.id, ...body })}>
      <p className="text-sm text-gray-600">It will not be used for new calls. Costs already saved with it stay until you recalculate them.</p>
    </CostDialog>
  );
}

function Recalculate() {
  const [preview, previewState] = useAdminRecalculatePreviewMutation();
  const [apply, applyState] = useAdminRecalculateMutation();
  const [from, setFrom] = useState(() => `${today().slice(0, 7)}-01`);
  const [scope, setScope] = useState('unknown');
  const [review, setReview] = useState(null);
  const [message, setMessage] = useState('');
  const look = async (e) => {
    e.preventDefault();
    setMessage('');
    try { setReview({ from, scope, ...await preview({ from, scope }).unwrap() }); } catch { /* shown below */ }
  };
  return (
    <section id="recalculate" className={`${CARD} p-4`}>
      <h2 className="text-sm font-semibold text-ink-900">Fill in costs</h2>
      <p className="mt-1 text-xs text-gray-500">Works out the cost of calls already recorded, using the prices above. Credits and what customers pay are not touched.</p>
      <form onSubmit={look} className="mt-3 flex flex-wrap items-end gap-3">
        <TextField id="recalc-from" type="date" label="Calls from" value={from} onChange={(e) => setFrom(e.target.value)} />
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto">
          <label htmlFor="recalc-scope" className="text-sm font-medium text-gray-700">Which</label>
          <select id="recalc-scope" value={scope} onChange={(e) => setScope(e.target.value)} className={SELECT}>
            <option value="unknown">Only calls with no cost</option>
            <option value="all">All, replacing saved costs (to correct a wrong price)</option>
          </select>
        </div>
        <Button type="submit" isLoading={previewState.isLoading}>Check first</Button>
      </form>
      <FormError message={errorText(previewState.error)} />
      {message && <p data-recalc-done className="mt-2 text-sm text-primary-700">{message}</p>}
      {review && (
        <CostDialog id="recalc-form" title="Save these costs?" submit="Save costs" state={applyState} onClose={() => setReview(null)}
          done={(r) => `${count(r.changed)} call(s) updated.${r.pricesChanged ? ' A price was changed meanwhile and is not in these costs: check again.' : ''}`} onDone={(text) => { setReview(null); setMessage(text); }} send={(body) => apply({ from: review.from, scope: review.scope, priceSet: review.priceSet, ...body })}>
          <p data-recalc-preview className="text-sm text-gray-700">
            {count(review.calls)} call(s) looked at, {count(review.changed)} would change. Their total estimated cost goes from {amount(review.before)} to {amount(review.after)}.
            {review.stillUnknown ? ` ${count(review.stillUnknown)} would still have no cost.` : ''}{review.becameUnknown ? ` ${count(review.becameUnknown)} that have a cost now would lose it.` : ''}
          </p>
        </CostDialog>
      )}
    </section>
  );
}

export default function CostPrices({ canManage, notify }) {
  const { data, error, refetch } = useAdminProviderPricesQuery();
  const [open, setOpen] = useState(null);
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={5} />;
  const close = () => setOpen(null);
  const done = (text) => { close(); notify(text); };
  const withdraw = (kind) => (version) => setOpen({ type: 'withdraw', kind, version });
  return (
    <div id="cost-prices" className="flex flex-col gap-4">
      <section id="fx" className={`${CARD} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink-900">US dollar: <span data-fx>{data.fx.current ? amount(data.fx.current.rate) : 'no rate yet'}</span></h2>
          {canManage && <button type="button" id="set-fx" onClick={() => setOpen({ type: 'fx' })} className={LINK}>New rate</button>}
        </div>
        {!data.fx.current && <p className="mt-1 text-xs text-danger-700">Without it, dollar costs cannot be shown in rupees.</p>}
        {data.fx.history.length > 0 && <Versions list={data.fx.history} text={(v) => amount(v.rate)} canManage={canManage} onWithdraw={withdraw('fx')} />}
      </section>
      <section className={CARD}>
        <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-ink-900">What the providers charge</h2>
        <ul id="provider-models" className="divide-y divide-gray-100">
          {data.models.map((item) => (
            <li key={`${item.provider}/${item.model}`} data-model={`${item.provider}/${item.model}`} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0 break-all text-sm font-medium text-ink-900">{providerName(item.provider)} · {item.model}</span>
                {canManage && <button type="button" data-set-price onClick={() => setOpen({ type: 'rate', model: item })} className={LINK}>{item.current ? 'New price' : 'Add price'}</button>}
              </div>
              <p className="text-xs text-gray-500">{item.use ? `Used now for ${item.use.toLowerCase()}` : 'Not the model in use'} · {count(item.recentCalls)} call(s) in 30 days</p>
              {item.current
                ? <p data-current className="mt-1 break-words text-sm text-gray-700">{pricesText(item.current.prices, item.current.currency, data.fields)}</p>
                : <p data-no-price className="mt-1 text-sm font-medium text-danger-700">No price: its cost is unknown.</p>}
              {item.history.length > 0 && <Versions list={item.history} text={(v) => pricesText(v.prices, v.currency, data.fields)} canManage={canManage} onWithdraw={withdraw('rate')} />}
            </li>
          ))}
        </ul>
      </section>
      {canManage && <Recalculate />}
      {open?.type === 'rate' && <RateDialog model={open.model} fields={data.fields} currencies={data.currencies} onClose={close} onDone={done} />}
      {open?.type === 'fx' && <FxDialog onClose={close} onDone={done} />}
      {open?.type === 'withdraw' && <WithdrawDialog kind={open.kind} version={open.version} onClose={close} onDone={done} />}
    </div>
  );
}
