import { useState } from 'react';
import Modal from '../common/Modal';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import { useAdminPlanPreviewMutation, useAdminPlanPublishMutation } from '../../store/api/adminApi';
import { BILLING_MONTHS, formFromValues, valuesFromForm, effectiveFrom, byCategory, monthsText, dateText } from '../../utils/adminPricing';

const message = (error) => (error && error.data && error.data.message) || (error ? 'That did not work. Try again.' : '');
const LEGEND = 'mb-2 text-sm font-semibold text-ink-900';
const BOX = 'h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-200';

function Check({ id, checked, onChange, children }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-gray-700">
      <input id={id} type="checkbox" className={BOX} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

// Two steps: change the plan, then see exactly what differs and who it reaches before confirming with a reason and the password.
export default function PlanEditor({ plan, features, limitLabels, onClose, onDone }) {
  const [preview, previewState] = useAdminPlanPreviewMutation();
  const [publish, publishState] = useAdminPlanPublishMutation();
  const [form, setForm] = useState(() => formFromValues(plan.current));
  const [when, setWhen] = useState({ mode: 'now', local: '' });
  const [review, setReview] = useState(null); // { values, effectiveAt, changes, impact, warnings }
  const [problems, setProblems] = useState([]);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setTerm = (m, patch) => setForm((f) => ({ ...f, terms: { ...f.terms, [m]: { ...f.terms[m], ...patch } } }));
  const toggle = (key, on) => set('features', on ? [...form.features, key] : form.features.filter((k) => k !== key));

  const check = async (e) => {
    e.preventDefault();
    const built = valuesFromForm(form);
    const time = effectiveFrom(when.mode, when.local);
    const found = [...(built.problems || []), ...(time.problem ? [time.problem] : [])];
    setProblems(found);
    if (found.length) return;
    const body = { values: built.values, effectiveAt: time.effectiveAt };
    try { setReview({ ...body, ...(await preview({ id: plan.id, ...body }).unwrap()), effectiveAt: time.effectiveAt }); } catch { /* shown below */ }
  };
  const confirm = async (e) => {
    e.preventDefault();
    try {
      await publish({ id: plan.id, values: review.values, effectiveAt: review.effectiveAt, expectedVersionId: plan.versionId, reason, password }).unwrap();
      onDone(review.effectiveAt ? `The change to ${plan.name} is scheduled for ${dateText(review.effectiveAt)}.` : `The change to ${plan.name} is published.`);
    } catch { /* shown below */ }
  };

  return (
    <Modal isOpen onClose={onClose} title={review ? `Review the change to ${plan.name}` : `Edit ${plan.name}`} size="xl">
      {!review ? (
        <form id="plan-edit" onSubmit={check} className="flex flex-col gap-5" noValidate>
          {problems.length > 0 && <div id="plan-problems" role="alert" className="rounded-lg border border-danger-500 bg-danger-50 px-3.5 py-2.5 text-sm text-danger-700">{problems.map((p) => <p key={p}>{p}</p>)}</div>}
          <FormError message={message(previewState.error)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="price" inputMode="decimal" label="Price per month (₹, before GST)" hint={plan.isTrial ? 'The trial is free: leave empty.' : 'Leave empty for no price.'} value={form.price} onChange={(e) => set('price', e.target.value)} />
            <TextField id="monthlyCredits" inputMode="numeric" label={plan.billingPeriod === 'one_time' ? 'Included credits (once)' : 'Included credits every month'} value={form.monthlyCredits} onChange={(e) => set('monthlyCredits', e.target.value)} />
            {(plan.isTrial || plan.current.trialDays !== null) && <TextField id="trialDays" inputMode="numeric" label="Trial length (days)" value={form.trialDays} onChange={(e) => set('trialDays', e.target.value)} />}
          </div>
          <Check id="onSale" checked={form.onSale} onChange={(v) => set('onSale', v)}>{plan.isTrial ? 'Active' : 'On sale'}</Check>

          {!plan.isTrial && (
            <fieldset>
              <legend className={LEGEND}>Billing periods and discounts</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {BILLING_MONTHS.map((m) => (
                  <div key={m} className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
                    <Check id={`term-${m}`} checked={form.terms[m].offered} onChange={(v) => setTerm(m, { offered: v })}>{monthsText(m)}</Check>
                    <label className="flex items-center gap-1.5 text-xs text-gray-500">
                      <input id={`discount-${m}`} aria-label={`Discount for ${monthsText(m)}, percent`} inputMode="numeric" disabled={!form.terms[m].offered} value={form.terms[m].discount} placeholder="0" onChange={(e) => setTerm(m, { discount: e.target.value })} className="w-14 rounded-lg border border-gray-300 px-2 py-1 text-right text-sm text-ink-900 disabled:bg-gray-100" />
                      % off
                    </label>
                  </div>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset>
            <legend className={LEGEND}>Limits</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {Object.entries(limitLabels).map(([key, label]) => (
                <TextField key={key} id={`limit-${key}`} inputMode="numeric" label={label} placeholder="Unlimited" value={form.limits[key] ?? ''} onChange={(e) => set('limits', { ...form.limits, [key]: e.target.value })} />
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={LEGEND}>Features ({form.features.length} of {features.length})</legend>
            <div className="mb-2 flex gap-3 text-sm">
              <button type="button" id="features-all" className="font-medium text-primary-600 hover:underline" onClick={() => set('features', features.map((f) => f.key))}>Select all</button>
              <button type="button" className="font-medium text-primary-600 hover:underline" onClick={() => set('features', [])}>Clear</button>
            </div>
            <div className="flex max-h-64 flex-col gap-3 overflow-y-auto rounded-xl border border-gray-200 p-3">
              {byCategory(features).map(([category, list]) => (
                <div key={category}>
                  <p className="mb-1 text-xs font-medium text-gray-500">{category.charAt(0).toUpperCase() + category.slice(1)}</p>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {list.map((f) => <Check key={f.key} id={`feature-${f.key}`} checked={form.features.includes(f.key)} onChange={(v) => toggle(f.key, v)}>{f.name}</Check>)}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={LEGEND}>When does it take effect?</legend>
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700">
              <label className="flex items-center gap-2"><input type="radio" name="when" checked={when.mode === 'now'} onChange={() => setWhen((w) => ({ ...w, mode: 'now' }))} /> As soon as I publish</label>
              <label className="flex items-center gap-2"><input type="radio" name="when" id="when-later" checked={when.mode === 'later'} onChange={() => setWhen((w) => ({ ...w, mode: 'later' }))} /> On a date</label>
              {when.mode === 'later' && <input type="datetime-local" id="when-at" aria-label="Takes effect on" value={when.local} onChange={(e) => setWhen((w) => ({ ...w, local: e.target.value }))} className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm" />}
            </div>
          </fieldset>
          <Button type="submit" isLoading={previewState.isLoading}>Review changes</Button>
        </form>
      ) : (
        <form id="plan-publish" onSubmit={confirm} className="flex flex-col gap-4">
          <FormError message={message(publishState.error)} />
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table id="change-preview" className="w-full table-fixed break-words text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="w-1/4 px-3 py-2 font-medium">What</th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">After</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {review.changes.map((c) => <tr key={c.field} data-change={c.field} className="align-top"><td className="px-3 py-2 font-medium text-ink-900">{c.label}</td><td className="px-3 py-2 text-gray-500">{c.from || '—'}</td><td className="px-3 py-2 text-ink-900">{c.to || '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-gray-600">Takes effect {review.effectiveAt ? `on ${dateText(review.effectiveAt)}` : 'as soon as you publish'}. On this plan now: {review.impact.paid} in a paid term, {review.impact.others} without one.</p>
          {review.warnings.length > 0 && <ul id="plan-warnings" className="list-disc rounded-xl bg-gray-50 py-3 pl-8 pr-3 text-sm text-gray-700">{review.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <TextField id="reason" label="Reason" hint="Kept in the audit log." value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
          <TextField id="confirm-password" name="password" type="password" label="Your password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" isLoading={publishState.isLoading} disabled={publishState.isLoading || reason.trim().length < 3 || !password}>{review.effectiveAt ? 'Schedule change' : 'Publish now'}</Button>
            <button type="button" id="plan-back" onClick={() => setReview(null)} className="text-sm font-medium text-primary-600 hover:underline">Back to editing</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
