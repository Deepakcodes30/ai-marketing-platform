import { useState } from 'react';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import { Skeleton, ErrorState } from '../common/states';
import { errorText, Problems, Confirmation } from './CreditChange';
import { useAdminBusinessesQuery, useAdminBusinessQuery, useAdminAdjustCreditsMutation } from '../../store/api/adminApi';
import { adjustmentBody, newRequestKey, MODE_WORDS, SOURCE_NAMES } from '../../utils/adminCredits';
import { dateText } from '../../utils/adminPricing';

const CARD = 'rounded-2xl border border-gray-200 bg-white p-5';
const LINK = 'text-sm font-medium text-primary-600 hover:underline';

function Adjust({ business, onDone }) {
  const [adjust, { isLoading, error }] = useAdminAdjustCreditsMutation();
  const [form, setForm] = useState({ direction: 'add', amount: '', expiresInDays: '365' });
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const [problems, setProblems] = useState([]);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const set = (key, value) => { setForm((f) => ({ ...f, [key]: value })); setRequestKey(newRequestKey()); };
  const submit = async (e) => {
    e.preventDefault();
    const built = adjustmentBody(form, business.maxAdjustment);
    setProblems(built.problems || []);
    if (built.problems) return;
    try {
      await adjust({ id: business.id, ...built.body, requestKey, reason, password }).unwrap();
      onDone(`${built.body.amount} credits ${form.direction === 'add' ? 'added to' : 'removed from'} ${business.name}.`);
      setForm((f) => ({ ...f, amount: '' })); setReason(''); setPassword(''); setRequestKey(newRequestKey());
    } catch { /* shown below */ }
  };
  return (
    <form id="credit-adjust" onSubmit={submit} className={`${CARD} flex flex-col gap-4`} noValidate>
      <h3 className="font-display text-base font-semibold text-ink-900">Correct the balance</h3>
      {business.mode !== 'enforce' && <p data-not-charged className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">This business is not charged credits at the moment, so the balance is not shown to it or used.</p>}
      <Problems list={problems} />
      <FormError message={errorText(error)} />
      <div className="flex flex-wrap gap-4 text-sm text-gray-700">
        <label className="flex items-center gap-2"><input type="radio" name="direction" id="direction-add" checked={form.direction === 'add'} onChange={() => set('direction', 'add')} /> Add credits</label>
        <label className="flex items-center gap-2"><input type="radio" name="direction" id="direction-remove" checked={form.direction === 'remove'} onChange={() => set('direction', 'remove')} /> Remove credits</label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="amount" inputMode="numeric" label="Credits" hint={business.maxAdjustment ? `At most ${business.maxAdjustment} at a time for your role.` : undefined} value={form.amount} onChange={(e) => set('amount', e.target.value)} />
        {form.direction === 'add'
          ? <TextField id="expiresInDays" inputMode="numeric" label="Valid for (days)" hint="Empty: they do not expire." value={form.expiresInDays} onChange={(e) => set('expiresInDays', e.target.value)} />
          : <p className="self-end pb-2 text-xs text-gray-500">Credits that expire soonest are taken first.</p>}
      </div>
      <Confirmation reason={reason} setReason={setReason} password={password} setPassword={setPassword} />
      <Button type="submit" isLoading={isLoading} disabled={isLoading || reason.trim().length < 3 || !password || !form.amount}>{form.direction === 'add' ? 'Add credits' : 'Remove credits'}</Button>
    </form>
  );
}

function Business({ id, canAdjust, named, onBack }) {
  const { data, error, refetch } = useAdminBusinessQuery(id);
  const [notice, setNotice] = useState('');
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return <Skeleton lines={6} />;
  return (
    <div id="business-credits" className="flex flex-col gap-4">
      <button type="button" id="business-back" onClick={onBack} className={`self-start ${LINK}`}>Back to search</button>
      <Notice message={notice} />
      <section className={CARD}>
        <h2 className="font-display text-lg font-semibold text-ink-900">{data.name} <span className="text-sm font-normal text-gray-400">#{data.id}</span></h2>
        {named && <p className="break-words text-sm text-gray-600">{data.owner ? `${data.owner.name} · ${data.owner.email}` : 'No owner'}</p>}
        <p className="mt-3 text-2xl font-semibold text-ink-900" data-balance>{data.balance.toLocaleString('en-IN')} <span className="text-sm font-normal text-gray-500">credits{data.pending ? `, ${data.pending} held for running work` : ''}</span></p>
        <p className="text-sm text-gray-600">{MODE_WORDS[data.mode] || data.mode} · {data.plan ? `${data.plan.name} plan` : 'no plan'}{data.complimentary ? ' (complimentary)' : ''}{data.paidUntil ? ` · paid until ${dateText(data.paidUntil)}` : ''}</p>
        {data.lots.length > 0 && (
          <ul className="mt-3 divide-y divide-gray-100 text-sm" data-lots>
            {data.lots.map((l, i) => <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5"><span className="text-gray-700">{SOURCE_NAMES[l.source] || l.source}: {l.remaining} of {l.granted}</span><span className="text-gray-500">{l.expiresAt ? `expires ${dateText(l.expiresAt)}` : 'no expiry'}</span></li>)}
          </ul>
        )}
      </section>
      {canAdjust && <Adjust business={data} onDone={setNotice} />}
      {data.adjustments.length > 0 && (
        <section className={CARD} id="past-adjustments">
          <h3 className="mb-2 font-display text-base font-semibold text-ink-900">Corrections by the team</h3>
          <ul className="divide-y divide-gray-100 text-sm">
            {data.adjustments.map((a) => <li key={a.id} className="py-2"><p className="text-ink-900">{a.direction === 'add' ? '+' : '−'}{a.credits}{a.reason ? ` · ${a.reason}` : ''}</p><p className="break-words text-xs text-gray-500">{a.by ? `${a.by} · ` : ''}{dateText(a.createdAt)}</p></li>)}
          </ul>
        </section>
      )}
      <section className={CARD}>
        <h3 className="mb-2 font-display text-base font-semibold text-ink-900">Latest ledger entries</h3>
        {!data.history.length ? <p className="text-sm text-gray-500">Nothing yet.</p> : (
          <ul className="divide-y divide-gray-100 text-sm" data-ledger>
            {data.history.map((t) => <li key={t.id} className="flex justify-between gap-3 py-1.5"><span className="min-w-0 break-words text-gray-700">{t.action ? `${t.type}: ${t.action.replace(/[._]/g, ' ')}` : t.note || t.type}<span className="block text-xs text-gray-400">{dateText(t.createdAt)}</span></span><span className="shrink-0 font-medium text-ink-900">{t.amount > 0 ? `+${t.amount}` : t.amount}</span></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function BusinessCredits({ canAdjust, named }) {
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState(null);
  const { data, error, refetch } = useAdminBusinessesQuery(search, { skip: chosen !== null });
  if (chosen !== null) return <Business key={chosen} id={chosen} canAdjust={canAdjust} named={named} onBack={() => setChosen(null)} />;
  return (
    <div className="flex flex-col gap-4">
      <form id="business-search" role="search" onSubmit={(e) => { e.preventDefault(); setSearch(text.trim()); }} className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1"><TextField id="business-q" label="Find a business" placeholder={named ? 'Business name, owner’s email or business number' : 'Business name or number'} value={text} onChange={(e) => setText(e.target.value)} maxLength={100} /></div>
        <Button type="submit">Search</Button>
      </form>
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={4} /> : !data.businesses.length ? <p className="text-sm text-gray-500">No business matches that.</p> : (
        <ul id="business-results" className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {data.businesses.map((b) => (
            <li key={b.id}>
              <button type="button" data-business={b.id} onClick={() => setChosen(b.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-primary-50">
                <span className="min-w-0"><span className="block text-sm font-medium text-ink-900">{b.name}</span><span className="block break-words text-xs text-gray-500">{named ? `${b.owner ? b.owner.email : 'No owner'} · ` : ''}#{b.id}</span></span>
                <span className="text-xs text-gray-500">{MODE_WORDS[b.mode] || b.mode}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
