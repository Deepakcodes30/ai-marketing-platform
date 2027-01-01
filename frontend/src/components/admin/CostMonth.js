import { useState } from 'react';
import { Skeleton, ErrorState } from '../common/states';
import { useAdminCostOverviewQuery, useAdminCostActionsQuery } from '../../store/api/adminApi';
import { amount, count, dayText, usageText, reasonLines, providerName, thisMonth, ESTIMATE } from '../../utils/adminCosts';
import { FieldRow } from './CostParts';

const CARD = 'rounded-2xl border border-gray-200 bg-white';
const Stat = ({ id, label, value, note }) => (
  <div data-stat={id} className={`${CARD} p-4`}>
    <p className="text-xs font-medium text-gray-500">{label}</p>
    <p className="mt-1 break-words text-xl font-semibold text-ink-900">{value}</p>
    {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
  </div>
);

const MonthPicker = ({ month, setMonth }) => (
  <div className="mb-3 flex items-center gap-2 text-sm">
    <label htmlFor="cost-month" className="font-medium text-gray-700">Month</label>
    <input id="cost-month" type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded-lg border border-gray-300 px-2.5 py-1.5" />
    <span className="text-xs text-gray-500">(UTC, the way providers bill)</span>
  </div>
);

export function MonthView() {
  const [month, setMonth] = useState(thisMonth);
  const { data, error, refetch } = useAdminCostOverviewQuery(month);
  return (
    <>
      <MonthPicker month={month} setMonth={setMonth} />
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={5} /> : (
        <div id="cost-month-view" className="flex flex-col gap-4">
          {!data.complete && (
            <div data-incomplete role="status" className="rounded-xl border border-danger-500 bg-danger-50 px-4 py-3 text-sm text-danger-700">
              <p className="font-medium">{count(data.unknownCalls)} call(s) have no cost yet, so the estimate is too low and the margin too high.</p>
              <p>{reasonLines(data.reasons).join(' · ')}. Add the missing prices, then use “Fill in costs” on the Prices tab.</p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat id="cost" label={data.complete ? 'AI cost (estimate)' : 'AI cost known so far (estimate)'} value={amount(data.cost)} note={data.chargeUnknownCalls ? `${count(data.chargeUnknownCalls)} failed call(s): charge unknown, not included` : null} />
            <Stat id="revenue" label="Earned in this month" value={amount(data.revenue.spread)} note="Before GST. Multi-month plans are spread over their months." />
            <Stat id="margin" label={data.complete ? 'Left after estimated AI cost' : 'Left after estimated AI cost (at most)'} value={data.margin ? amount(data.margin.amount) : '—'} note={data.margin ? `${data.margin.percent}% of earnings` : 'Nothing earned in this month'} />
            <Stat id="cash" label="Money received" value={amount(data.revenue.net)} note={`${amount(data.revenue.received)} paid, ${amount(data.revenue.refunded)} refunded`} />
          </div>
          <p data-estimate className="text-sm text-gray-600">{ESTIMATE}</p>
          <section className={CARD}>
            <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-ink-900">What the providers billed</h2>
            <ul id="cost-invoiced" className="divide-y divide-gray-100">
              {data.invoiced.map((i) => (
                <FieldRow key={i.id} data={i.reference} title={`${providerName(i.provider)} · invoice ${i.reference}`} right={amount(i.amount, i.currency)}>
                  {dayText(i.periodStart)} to {dayText(i.periodEnd)}{i.onlyThisMonth ? '' : ' · covers more than this month'}
                </FieldRow>
              ))}
              {!data.invoiced.length && <li className="px-4 py-3 text-sm text-gray-500">No provider invoice entered for this month, so the estimate has not been compared with a real bill.</li>}
            </ul>
          </section>
          <p className="text-xs text-gray-500">The margin takes off estimated AI provider costs only: not servers, payment fees, staff or tax on profit.</p>
          <section className={CARD}>
            <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-ink-900">{count(data.calls)} AI calls, by model (estimated cost)</h2>
            <ul id="cost-models" className="divide-y divide-gray-100">
              {data.models.map((r) => (
                <FieldRow key={`${r.provider}/${r.model}/${r.kind}`} title={`${providerName(r.provider)} · ${r.model}`} right={r.unknown === r.calls ? '—' : amount(r.cost)}>
                  {r.kind} · {count(r.calls)} call(s){r.errors ? `, ${count(r.errors)} failed` : ''} · {usageText(r)}{r.unknown ? ` · ${count(r.unknown)} with no cost` : ''}
                </FieldRow>
              ))}
              {!data.models.length && <li className="px-4 py-3 text-sm text-gray-500">No AI calls in this month.</li>}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}

export function ActionView() {
  const [month, setMonth] = useState(thisMonth);
  const { data, error, refetch } = useAdminCostActionsQuery(month);
  return (
    <>
      <MonthPicker month={month} setMonth={setMonth} />
      {error ? <ErrorState error={error} onRetry={refetch} /> : !data ? <Skeleton lines={5} /> : (
        <div id="cost-actions-view" className="flex flex-col gap-4">
          <p data-estimate className="text-sm text-gray-600">{ESTIMATE}</p>
          {data.creditPrice && <p className="text-sm text-gray-600" data-credit-price>One credit sells for {amount(data.creditPrice.low)} to {amount(data.creditPrice.high)} before GST. The margin below uses the lower figure.</p>}
          <section className={CARD}>
            <ul id="cost-actions" className="divide-y divide-gray-100">
              {data.actions.map((a) => (
                <FieldRow key={a.key} data={a.key} title={a.label} right={a.marginPercent === null ? '—' : `${a.marginPercent}% margin`} warn={a.losesMoney ? 'Some requests cost more than their credits earn.' : null}>
                  {count(a.requests)} request(s) · usually costs {amount(a.typicalCost)}, 9 in 10 at most {amount(a.highCost)} · {a.credits ?? '?'} credits earn at least {amount(a.earnsAtLeast)}
                  {a.unpriced ? ` · ${count(a.unpriced)} not priced` : ''}{a.confidence === 'low' || a.confidence === 'none' ? ' · too few priced requests to rely on' : ''}
                </FieldRow>
              ))}
              {!data.actions.length && <li className="px-4 py-3 text-sm text-gray-500">No paid-for actions used AI in this month.</li>}
            </ul>
          </section>
          {data.jobs.length > 0 && (
            <section className={CARD}>
              <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-ink-900">Background work, including content batches (not counted in the actions above)</h2>
              <ul id="cost-jobs" className="divide-y divide-gray-100">
                {data.jobs.map((j) => <FieldRow key={j.job} title={j.job} right={j.cost === null ? '—' : amount(j.cost)}>{count(j.calls)} call(s){j.complete ? '' : ' · some not priced'}</FieldRow>)}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
