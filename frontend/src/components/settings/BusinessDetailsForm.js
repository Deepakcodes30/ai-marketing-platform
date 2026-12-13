import { useState } from 'react';
import { useGetOrganizationOptionsQuery, useUpdateOrganizationMutation } from '../../store/api/organizationApi';
import TextField from '../common/TextField';
import TextArea from '../common/TextArea';
import SelectField from '../common/SelectField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Spinner from '../common/Spinner';
import { formFrom, changesOf, problemsOf, withCurrent, moneyChanged } from '../../utils/businessDetails';
import { timezoneOptions, browserTimezone } from '../../utils/contentBatch';

// Change the details a business was created with. Opened from "Edit details" on Settings > Workspace.
export default function BusinessDetailsForm({ organization, onDone }) {
  const options = useGetOrganizationOptionsQuery();
  const [update, { isLoading, error }] = useUpdateOrganizationMutation();
  const [form, setForm] = useState(() => formFrom(organization));
  const [problems, setProblems] = useState({});
  const o = options.data;
  if (options.isLoading || !o) return <div className="flex justify-center py-6"><Spinner /></div>;

  const change = (e) => { setForm({ ...form, [e.target.name]: e.target.value }); };
  const changes = changesOf(form, organization);
  const dirty = Object.keys(changes).length > 0;
  const sel = (id, label, list) => <SelectField id={id} label={label} options={withCurrent(list, organization[id])} value={form[id]} onChange={change} error={problems[id]} />;

  const submit = async (e) => {
    e.preventDefault();
    const bad = problemsOf(changes); setProblems(bad);
    if (Object.keys(bad).length || !dirty) return;
    try { await update({ id: organization.id, ...changes }).unwrap(); onDone(true); } catch { /* shown through the error below */ }
  };

  return (
    <form id="business-details-form" onSubmit={submit} className="mt-4 flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <FormError message={error && ((error.data && (error.data.message || (error.data.error && error.data.error.message))) || 'Could not save. Try again in a moment.')} />
      <TextField id="name" label="Business name" value={form.name} onChange={change} error={problems.name} />
      <TextField id="website" label="Website" placeholder="example.com" value={form.website} onChange={change} hint="Where your ads send people when an ad has no link of its own, on Meta and on Google. The same website is shown in Brand Setup." />
      <div className="grid gap-4 sm:grid-cols-2">
        {sel('industry', 'Industry', o.industries)}
        {sel('businessType', 'Business type', o.businessTypes)}
        {sel('country', 'Country', o.countries)}
        {sel('currency', 'Currency', o.currencies)}
      </div>
      {moneyChanged(changes) && <p id="money-note" className="text-xs text-amber-700">Amounts you already entered, such as budgets and goals, are not converted to the new currency.</p>}
      {sel('businessStage', 'Business stage', o.businessStages)}
      <div>
        <SelectField id="timezone" label="Time zone" placeholder="Choose your time zone" options={timezoneOptions(organization.timezone)} value={form.timezone} onChange={change} error={problems.timezone} />
        <p id="timezone-hint" className="mt-1 text-xs text-gray-500">
          Times you plan, like “post at 9:00 AM”, mean this time zone.
          {!form.timezone && browserTimezone() && <> Your browser says <button type="button" id="use-browser-timezone" onClick={() => setForm({ ...form, timezone: browserTimezone() })} className="font-medium text-primary-600 underline">{browserTimezone()}</button>.</>}
        </p>
      </div>
      <TextArea id="description" label="Business description" rows={3} value={form.description} onChange={change} error={problems.description} />
      <TextArea id="targetMarket" label="Target market" rows={2} value={form.targetMarket} onChange={change} error={problems.targetMarket} />
      <p className="text-xs text-gray-400">The AI uses these details when it writes for this business, so changes apply to everything made from now on.</p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" isLoading={isLoading} disabled={!dirty}>Save changes</Button>
        <button type="button" onClick={() => onDone(false)} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-500 hover:text-ink-900">Cancel</button>
      </div>
    </form>
  );
}
