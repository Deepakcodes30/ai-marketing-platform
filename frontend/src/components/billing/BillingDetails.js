import { useEffect, useState } from 'react';
import { GST_STATES, stateName } from '../../constants/gstStates';
import { profileProblems, profileToForm } from '../../utils/billing';
import { useSaveBillingProfileMutation } from '../../store/api/billingApi';
import { errorText } from '../../utils/checkoutFlow';
import Button from '../common/Button';

const INPUT = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-primary-500 focus:outline-none disabled:bg-gray-50';

// Who the invoice is made out to. Owners edit; everyone else reads. The state decides the tax split (CGST+SGST in the seller's state, IGST elsewhere).
export default function BillingDetails({ organizationId, profile, canEdit, defaultEmail, onSaved }) {
  const [form, setForm] = useState(() => profileToForm(profile, defaultEmail));
  const [editing, setEditing] = useState(!profile);
  const [shown, setShown] = useState(false);
  const [problems, setProblems] = useState({});
  const [message, setMessage] = useState(null);
  const [save, { isLoading }] = useSaveBillingProfileMutation();

  useEffect(() => { if (!editing) setForm(profileToForm(profile, defaultEmail)); }, [profile, defaultEmail, editing]);

  if (!canEdit && !profile) return <p id="details-empty" className="text-sm text-gray-400">No billing details yet. A business owner needs to add them before anything can be bought.</p>;
  if (!editing && profile) {
    return (
      <div id="details-view">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-xs text-gray-400">Business name</dt><dd className="text-sm text-ink-900">{profile.legalName}</dd></div>
          <div><dt className="text-xs text-gray-400">GSTIN</dt><dd className="text-sm text-ink-900">{profile.gstin || 'Not provided'}</dd></div>
          <div><dt className="text-xs text-gray-400">State</dt><dd className="text-sm text-ink-900">{stateName(profile.stateCode) || profile.stateCode}</dd></div>
          <div><dt className="text-xs text-gray-400">Invoice email</dt><dd className="text-sm text-ink-900">{profile.email}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-gray-400">Address</dt><dd className="whitespace-pre-line text-sm text-ink-900">{profile.address}</dd></div>
        </dl>
        {canEdit && <button type="button" id="details-edit" onClick={() => { setMessage(null); setEditing(true); }} className="mt-3 text-sm font-medium text-primary-600 hover:underline">Edit details</button>}
      </div>
    );
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: k === 'gstin' ? e.target.value.toUpperCase() : e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setShown(true);
    const p = profileProblems(form);
    setProblems(p);
    if (Object.keys(p).length) return;
    setMessage(null);
    try {
      await save({ organizationId, legalName: form.legalName.trim(), gstin: form.gstin.trim() || null, stateCode: form.stateCode, address: form.address.trim(), email: form.email.trim() }).unwrap();
      setEditing(false);
      setShown(false);
      if (onSaved) onSaved();
    } catch (err) { setMessage(errorText(err)); }
  };
  const err = (k) => (shown && problems[k] ? <span className="mt-1 block text-xs text-danger-600" data-error={k}>{problems[k]}</span> : null);
  return (
    <form id="details-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <label className="text-xs text-gray-500">Business name<input name="legalName" className={INPUT} value={form.legalName} onChange={set('legalName')} maxLength={200} autoComplete="organization" />{err('legalName')}</label>
      <label className="text-xs text-gray-500">GSTIN <span className="text-gray-400">(optional)</span><input name="gstin" className={INPUT} value={form.gstin} onChange={set('gstin')} maxLength={15} autoCapitalize="characters" />{err('gstin')}</label>
      <label className="text-xs text-gray-500">State
        <select name="stateCode" className={INPUT} value={form.stateCode} onChange={set('stateCode')}>
          <option value="">Choose a state</option>
          {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>{err('stateCode')}
      </label>
      <label className="text-xs text-gray-500">Invoice email<input name="email" type="email" className={INPUT} value={form.email} onChange={set('email')} maxLength={255} autoComplete="email" />{err('email')}</label>
      <label className="text-xs text-gray-500 sm:col-span-2">Billing address<textarea name="address" rows={3} className={INPUT} value={form.address} onChange={set('address')} maxLength={500} />{err('address')}</label>
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
        <Button type="submit" isLoading={isLoading} id="details-save">Save details</Button>
        {profile && <button type="button" onClick={() => { setEditing(false); setShown(false); setMessage(null); }} className="text-sm text-gray-500 hover:underline">Cancel</button>}
        {message && <span role="alert" className="text-sm text-danger-600" id="details-error">{message}</span>}
      </div>
    </form>
  );
}
