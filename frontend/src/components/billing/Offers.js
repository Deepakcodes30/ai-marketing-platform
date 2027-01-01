import { useState } from 'react';
import { estimateGst, formatInr, formatInrShort, termLabel, planTerm, offeredTerms } from '../../utils/billing';
import { stateName } from '../../constants/gstStates';
import Button from '../common/Button';

const taxLine = (e) => (e.split === 'intra' ? `incl. CGST ${formatInr(e.cgstPaise)} + SGST ${formatInr(e.sgstPaise)}` : e.split === 'inter' ? `incl. IGST ${formatInr(e.igstPaise)}` : `plus ${formatInr(e.taxPaise)} GST`);

// Plans (a term to pre-pay for) and credit packs. Prices are shown before GST with the GST-inclusive total beside them, as an estimate: the order the
// server creates carries the exact figures.
const validFor = (days) => (!days || days === 365 ? 'a year' : `${days} days`);

export default function Offers({ catalog, currentPlanSlug, profile, sellerStateCode, blocked, busy, onBuy }) {
  const [chosen, setMonths] = useState(1);
  const terms = offeredTerms(catalog.plans);
  const months = terms.includes(chosen) ? chosen : terms[0] || 1;
  const rate = catalog.gstPercent;
  const est = (subtotalPaise) => estimateGst({ subtotalPaise, buyerStateCode: profile && profile.stateCode, sellerStateCode, ratePercent: rate });
  const disabled = !!blocked || busy;
  return (
    <div className="flex flex-col gap-8">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Plan length">
          <span className="text-gray-500">Pay for</span>
          {terms.map((m) => (
            <button key={m} type="button" data-term={m} aria-pressed={months === m} onClick={() => setMonths(m)} className={`rounded-full border px-3 py-1 text-xs font-medium ${months === m ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{m === 12 ? '12 months' : `${m} month${m === 1 ? '' : 's'}`}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3" id="plans">
          {catalog.plans.map((p) => {
            const term = planTerm(p, months);
            const e = term && est(term.subtotalPaise);
            const current = p.slug === currentPlanSlug;
            return (
              <div key={p.slug} data-plan={p.slug} className={`flex flex-col rounded-xl border p-4 ${current ? 'border-primary-300 bg-primary-50/40' : 'border-gray-100 bg-white'}`}>
                <p className="text-sm font-semibold text-ink-900">{p.name}{current && <span className="ml-2 text-xs font-medium text-primary-600">Current</span>}</p>
                <p className="mt-1 text-lg font-semibold text-ink-900">{formatInrShort(p.pricePaise)}<span className="text-xs font-normal text-gray-400"> / month + GST</span></p>
                <p className="mt-1 text-xs text-gray-500">{p.monthlyCredits.toLocaleString('en-IN')} credits every month</p>
                {e && <p className="mt-2 text-xs text-gray-500" data-total>{termLabel(months)}: <span className="font-medium text-ink-900">{formatInr(e.totalPaise)}</span> <span className="text-gray-400">{taxLine(e)}</span></p>}
                {term && term.discountPercent > 0 && <p className="mt-1 text-xs font-medium text-success-700" data-discount>{term.discountPercent}% off for {termLabel(months)}</p>}
                {!term && <p className="mt-2 text-xs text-gray-500" data-no-term>Not sold for {termLabel(months)}.</p>}
                <Button type="button" data-buy={`plan:${p.slug}`} disabled={disabled || !term} onClick={() => onBuy({ kind: 'plan', item: p.slug, months })} className="mt-3">{current ? 'Renew' : 'Choose'} {p.name}</Button>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-gray-400">Plans are prepaid and do not renew by themselves. Credits are added monthly and unused credits do not carry over. Changing plan part-way through a term replaces the remaining time. A term you have paid for keeps its credits and limits until it ends, even if the plan changes.</p>
      </div>
      {catalog.packs.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink-900">Extra credits</h3>
          <div className="grid gap-3 sm:grid-cols-3" id="packs">
            {catalog.packs.map((k) => {
              const e = est(k.pricePaise);
              return (
                <div key={k.slug} data-pack={k.slug} className="flex flex-col rounded-xl border border-gray-200 bg-white p-4">
                  <p className="text-sm font-semibold text-ink-900">{k.credits.toLocaleString('en-IN')} credits</p>
                  <p className="mt-1 text-lg font-semibold text-ink-900">{formatInrShort(k.pricePaise)}<span className="text-xs font-normal text-gray-400"> + GST</span></p>
                  {e && <p className="mt-1 text-xs text-gray-500" data-total>Total <span className="font-medium text-ink-900">{formatInr(e.totalPaise)}</span> <span className="text-gray-400">{taxLine(e)}</span></p>}
                  <Button type="button" data-buy={`topup:${k.slug}`} disabled={disabled} onClick={() => onBuy({ kind: 'topup', item: k.slug })} className="mt-3">Buy credits</Button>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-gray-400">Extra credits are used after your monthly credits and stay valid for {validFor(catalog.topupValidDays)}.</p>
        </div>
      )}
      {profile && sellerStateCode && <p className="text-xs text-gray-400">Tax is worked out for {stateName(profile.stateCode) || 'your state'}. The exact amount is shown in the payment window.</p>}
    </div>
  );
}
