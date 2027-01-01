import { useState } from 'react';
import { axisFor, axisText, monthText } from '../../utils/adminDashboard';
import { amount } from '../../utils/adminCosts';

const SERIES = [['earned', 'Earned', 'bg-primary-500'], ['cost', 'AI cost (estimate)', 'bg-accent-600']];
const Swatch = ({ color }) => <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 rounded-sm ${color}`} />;

// Earned and AI cost, month by month. Each month is one target for the pointer and the keyboard; the same numbers are in the table underneath.
export default function MoneyTrend({ months }) {
  const [active, setActive] = useState(null);
  const [table, setTable] = useState(false);
  const { top, ticks } = axisFor(Math.max(...months.flatMap((m) => [m.earned, m.cost])));
  const height = (v) => (v > 0 ? `max(2px, ${(v / top) * 100}%)` : '0');
  const shown = active === null ? null : months[active];
  const label = (m) => `${monthText(m.month, 'long')}: earned ${amount(m.earned)}, estimated AI cost ${amount(m.cost)}${m.unknownCalls ? ' so far known' : ''}, left ${amount(m.left)}`;
  return (
    <section id="money-trend" className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-ink-900">Earned and estimated AI cost, last {months.length} months</h2>
        <ul className="flex gap-4 text-xs text-gray-600">{SERIES.map(([key, words, color]) => <li key={key} className="flex items-center gap-1.5"><Swatch color={color} />{words}</li>)}</ul>
      </div>
      <p className="mt-1 min-h-[1.25rem] text-sm text-gray-600" data-readout aria-live="polite">{shown ? label(shown) : 'Before GST. Point at a month for its figures.'}</p>
      <div className="mt-3 flex gap-2">
        <div aria-hidden="true" className="relative h-44 w-14 shrink-0 text-right text-xs text-gray-500">{ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{axisText(t)}</span>)}</div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            {ticks.map((t) => <span key={t} aria-hidden="true" className={`absolute inset-x-0 border-t ${t === 0 ? 'border-gray-300' : 'border-gray-100'}`} style={{ bottom: `${(t / top) * 100}%` }} />)}
            <div className="absolute inset-0 flex">
              {months.map((m, i) => (
                <div key={m.month} role="img" tabIndex={0} aria-label={label(m)} data-month={m.month} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                  className={`flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded px-1 outline-none transition focus-visible:ring-2 focus-visible:ring-primary-300 ${active === i ? 'bg-primary-50' : ''}`}>
                  {SERIES.map(([key, , color]) => <span key={key} data-bar={key} className={`w-full max-w-[22px] rounded-t ${color}`} style={{ height: height(m[key]) }} />)}
                </div>
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="mt-1.5 flex text-xs text-gray-500">{months.map((m) => <span key={m.month} className="flex-1 text-center">{monthText(m.month)}</span>)}</div>
        </div>
      </div>
      <button type="button" aria-expanded={table} onClick={() => setTable((v) => !v)} className="mt-3 text-sm font-medium text-primary-600 hover:underline">{table ? 'Hide the table' : 'Show as a table'}</button>
      {table && (
        <div className="mt-2 overflow-x-auto">
          <table id="money-table" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1.5 pr-3 font-medium">Month</th><th className="py-1.5 pr-3 text-right font-medium">Earned</th><th className="py-1.5 pr-3 text-right font-medium">AI cost (estimate)</th><th className="py-1.5 text-right font-medium">Left</th></tr></thead>
            <tbody className="divide-y divide-gray-100 tabular-nums">{months.map((m) => <tr key={m.month}><td className="py-1.5 pr-3">{monthText(m.month)}</td><td className="py-1.5 pr-3 text-right">{amount(m.earned)}</td><td className="py-1.5 pr-3 text-right">{amount(m.cost)}{m.unknownCalls ? '*' : ''}</td><td className="py-1.5 text-right">{amount(m.left)}</td></tr>)}</tbody>
          </table>
          {months.some((m) => m.unknownCalls) && <p className="mt-1 text-xs text-gray-500">* Some calls have no cost yet, so the estimate is too low.</p>}
        </div>
      )}
    </section>
  );
}
