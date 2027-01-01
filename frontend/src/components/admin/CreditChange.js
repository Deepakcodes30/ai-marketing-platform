import { useState } from 'react';
import Modal from '../common/Modal';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import { useAdminCreditPreviewMutation, useAdminCreditPublishMutation } from '../../store/api/adminApi';
import { effectiveFrom, dateText } from '../../utils/adminPricing';

export const errorText = (error) => (error && error.data && error.data.message) || (error ? 'That did not work. Try again.' : '');

export const Problems = ({ list }) => (list.length ? <div data-problems role="alert" className="rounded-lg border border-danger-500 bg-danger-50 px-3.5 py-2.5 text-sm text-danger-700">{list.map((p) => <p key={p}>{p}</p>)}</div> : null);

export const Confirmation = ({ reason, setReason, password, setPassword }) => (
  <>
    <TextField id="reason" label="Reason" hint="Kept in the audit log." value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
    <TextField id="confirm-password" name="password" type="password" label="Your password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
  </>
);

// One published thing (an action's cost, a pack, the credit rules): change it, see exactly what differs and who it reaches, then confirm with a reason and
// the password. `fields(form, set)` draws the inputs; `toValues(form)` gives { values } or { problems }.
export default function CreditChange({ title, path, versionId, initial, fields, toValues, onClose, onDone }) {
  const [preview, previewState] = useAdminCreditPreviewMutation();
  const [publish, publishState] = useAdminCreditPublishMutation();
  const [form, setForm] = useState(initial);
  const [when, setWhen] = useState({ mode: 'now', local: '' });
  const [review, setReview] = useState(null);
  const [problems, setProblems] = useState([]);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const check = async (e) => {
    e.preventDefault();
    const built = toValues(form);
    const time = effectiveFrom(when.mode, when.local);
    const found = [...(built.problems || []), ...(time.problem ? [time.problem] : [])];
    setProblems(found);
    if (found.length) return;
    const body = { values: built.values, effectiveAt: time.effectiveAt };
    try { const result = await preview({ path, ...body }).unwrap(); setReview({ ...result, ...body }); } catch { /* shown below */ }
  };
  const confirm = async (e) => {
    e.preventDefault();
    try {
      await publish({ path, values: review.values, effectiveAt: review.effectiveAt, expectedVersionId: versionId, reason, password }).unwrap();
      onDone(review.effectiveAt ? `Scheduled for ${dateText(review.effectiveAt)}.` : 'Published.');
    } catch { /* shown below */ }
  };

  return (
    <Modal isOpen onClose={onClose} title={review ? 'Review the change' : title} size="xl">
      {!review ? (
        <form id="credit-edit" onSubmit={check} className="flex flex-col gap-5" noValidate>
          <Problems list={problems} />
          <FormError message={errorText(previewState.error)} />
          {fields(form, set)}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-900">When does it take effect?</legend>
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700">
              <label className="flex items-center gap-2"><input type="radio" name="when" checked={when.mode === 'now'} onChange={() => setWhen((w) => ({ ...w, mode: 'now' }))} /> As soon as I publish</label>
              <label className="flex items-center gap-2"><input type="radio" name="when" id="when-later" checked={when.mode === 'later'} onChange={() => setWhen((w) => ({ ...w, mode: 'later' }))} /> On a date</label>
              {when.mode === 'later' && <input type="datetime-local" id="when-at" aria-label="Takes effect on" value={when.local} onChange={(e) => setWhen((w) => ({ ...w, local: e.target.value }))} className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm" />}
            </div>
          </fieldset>
          <Button type="submit" isLoading={previewState.isLoading}>Review changes</Button>
        </form>
      ) : (
        <form id="credit-publish" onSubmit={confirm} className="flex flex-col gap-4">
          <FormError message={errorText(publishState.error)} />
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table id="change-preview" className="w-full table-fixed break-words text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="w-2/5 px-3 py-2 font-medium">What</th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">After</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {review.changes.map((c) => <tr key={c.field} data-change={c.field} className="align-top"><td className="px-3 py-2 font-medium text-ink-900">{c.label}</td><td className="px-3 py-2 text-gray-500">{c.from}</td><td className="px-3 py-2 text-ink-900">{c.to}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-gray-600">Takes effect {review.effectiveAt ? `on ${dateText(review.effectiveAt)}` : 'as soon as you publish'}.</p>
          {review.warnings.length > 0 && <ul id="credit-warnings" className="list-disc rounded-xl bg-gray-50 py-3 pl-8 pr-3 text-sm text-gray-700">{review.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <Confirmation reason={reason} setReason={setReason} password={password} setPassword={setPassword} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" isLoading={publishState.isLoading} disabled={publishState.isLoading || reason.trim().length < 3 || !password}>{review.effectiveAt ? 'Schedule change' : 'Publish now'}</Button>
            <button type="button" onClick={() => setReview(null)} className="text-sm font-medium text-primary-600 hover:underline">Back to editing</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
