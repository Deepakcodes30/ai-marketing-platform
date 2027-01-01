import { useState } from 'react';
import TextField from '../common/TextField';
import CostDialog from './CostParts';
import { useAdminSetStatusMutation, useAdminGiveFreeAccessMutation, useAdminEndFreeAccessMutation } from '../../store/api/adminApi';
import { freeAccessValues, suspensionLines } from '../../utils/adminCustomers';
import { dateText } from '../../utils/adminPricing';

const Lines = ({ list }) => <ul data-effects className="list-disc rounded-xl bg-gray-50 py-3 pl-8 pr-3 text-sm text-gray-700">{list.map((l) => <li key={l}>{l}</li>)}</ul>;

export function PersonStatus({ person, onClose, onDone }) {
  const [change, state] = useAdminSetStatusMutation();
  const suspending = person.status === 'active';
  const owned = person.businesses.filter((b) => b.role === 'owner' && b.status === (suspending ? 'active' : 'suspended'));
  const [withBusinesses, setWithBusinesses] = useState(false);
  return (
    <CostDialog id="person-status" title={`${suspending ? 'Suspend' : 'Restore'} ${person.name}`} submit={suspending ? 'Suspend this person' : 'Restore this person'} state={state} onClose={onClose} onDone={onDone}
      done={(r) => `${person.name} was ${suspending ? 'suspended' : 'restored'}${r.businesses ? `, with ${r.businesses} of their businesses` : ''}.`}
      send={(body) => change({ kind: 'users', id: person.id, to: suspending ? 'suspend' : 'restore', withBusinesses, ...body })}>
      <Lines list={suspending ? ['They are signed out everywhere and cannot sign in again until restored.', 'Their businesses carry on for the other people in them, and so does automatic work there, unless you suspend those too.'] : ['They can sign in again.']} />
      {owned.length > 0 && (
        <label className="flex items-start gap-2 text-sm text-gray-700">
          <input id="with-businesses" type="checkbox" className="mt-0.5 h-4 w-4" checked={withBusinesses} onChange={(e) => setWithBusinesses(e.target.checked)} />
          <span className="min-w-0 break-words">Also {suspending ? 'suspend' : 'restore'} the businesses they own: {owned.map((b) => b.name).join(', ')}</span>
        </label>
      )}
    </CostDialog>
  );
}

export function BusinessStatus({ business, onClose, onDone }) {
  const [change, state] = useAdminSetStatusMutation();
  const suspending = business.status === 'active';
  return (
    <CostDialog id="business-status" title={`${suspending ? 'Suspend' : 'Restore'} ${business.name}`} submit={suspending ? 'Suspend this business' : 'Restore this business'} state={state} onClose={onClose} onDone={onDone}
      done={(r) => `${business.name} was ${suspending ? 'suspended' : 'restored'}.${r.postsToReschedule ? ` ${r.postsToReschedule} post(s) whose time had passed are now drafts.` : ''}`}
      send={(body) => change({ kind: 'businesses', id: business.id, to: suspending ? 'suspend' : 'restore', ...body })}>
      <Lines list={suspending ? suspensionLines(business) : ['Its people can open it again and automatic work starts again.', 'Posts whose time passed meanwhile become drafts, so they do not all go out at once.']} />
    </CostDialog>
  );
}

export function FreeAccess({ business, onClose, onDone }) {
  const [give, state] = useAdminGiveFreeAccessMutation();
  const now = business.freeAccess;
  const [form, setForm] = useState({ planId: String(now?.planId || business.freePlans[0]?.id || ''), until: '' });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <CostDialog id="free-access" title={`Free access for ${business.name}`} submit="Give free access" state={state} onClose={onClose} onDone={onDone} done={() => 'Free access was given.'} build={() => freeAccessValues(form)} send={(body) => give({ id: business.id, ...body })}>
      <p className="text-sm text-gray-600">{now ? `It has ${now.plan} now, ${now.until ? `until ${dateText(now.until)}` : 'with no end date'}. This replaces it. ` : ''}The business gets the plan’s monthly credits, features and limits without paying.</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="free-plan" className="text-sm font-medium text-gray-700">Plan</label>
        <select id="free-plan" value={form.planId} onChange={set('planId')} className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900">
          {business.freePlans.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.monthlyCredits.toLocaleString('en-IN')} credits a month)</option>)}
        </select>
      </div>
      <TextField id="free-until" type="date" label="Last day (optional)" hint="Empty: no end date." value={form.until} onChange={set('until')} />
    </CostDialog>
  );
}

export function EndFreeAccess({ business, onClose, onDone }) {
  const [end, state] = useAdminEndFreeAccessMutation();
  return (
    <CostDialog id="free-access-end" title={`End free access for ${business.name}`} submit="End free access" state={state} onClose={onClose} onDone={onDone} done={() => 'Free access has ended.'} send={(body) => end({ id: business.id, ...body })}>
      <p className="text-sm text-gray-600">The business goes back to {business.plan ? `the ${business.plan} plan` : 'having no plan'}. Free credits already given this month stay usable until the month ends; remove them in Credit Management if they should go now.</p>
    </CostDialog>
  );
}
