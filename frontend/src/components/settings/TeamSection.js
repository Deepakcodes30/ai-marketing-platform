import { useState } from 'react';
import Section from '../home/Section';
import Button from '../common/Button';
import Notice from '../common/Notice';
import FormError from '../common/FormError';
import {
  useGetMembersQuery, useGetInvitationsQuery, useInviteMemberMutation, useResendInvitationMutation, useRevokeInvitationMutation,
  useChangeMemberRoleMutation, useRemoveMemberMutation,
} from '../../store/api/teamApi';
import { ROLE_HELP, roleLabel, assignableRoles, canManageTeam, canChangeRole, canRemove, invitationStatusText, sentMessage, validEmail } from '../../utils/team';

const reason = (e, fallback) => (e && e.data && (e.data.message || (e.data.error && e.data.error.message))) || fallback;
const smallBtn = 'text-sm font-medium text-primary-600 hover:underline disabled:opacity-50';

// Settings > Workspace > Team: who is in the business, what each person can do, and inviting more people.
export default function TeamSection({ organizationId, myRole }) {
  const manager = canManageTeam(myRole);
  const members = useGetMembersQuery(organizationId, { skip: !organizationId });
  const invitations = useGetInvitationsQuery(organizationId, { skip: !organizationId || !manager });
  const [invite, inviting] = useInviteMemberMutation();
  const [resend, resending] = useResendInvitationMutation();
  const [revoke] = useRevokeInvitationMutation();
  const [changeRole] = useChangeMemberRoleMutation();
  const [removeMember, removing] = useRemoveMemberMutation();
  const roles = assignableRoles(myRole);
  const [form, setForm] = useState({ email: '', role: 'editor' });
  const [formError, setFormError] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(null);

  const send = async (e) => {
    e.preventDefault(); setNote(''); setProblem('');
    const email = form.email.trim();
    if (!validEmail(email)) { setFormError('Enter the email address of the person to invite.'); return; }
    setFormError('');
    try { const r = await invite({ organizationId, email, role: form.role }).unwrap(); setNote(sentMessage(r, email)); setForm({ ...form, email: '' }); } catch (err) { setFormError(reason(err, 'Could not send the invitation. Try again in a moment.')); }
  };
  const act = async (fn, okText) => { setNote(''); setProblem(''); try { const r = await fn().unwrap(); if (okText) setNote(typeof okText === 'function' ? okText(r) : okText); } catch (err) { setProblem(reason(err, 'That did not work. Try again in a moment.')); } };

  const list = members.data ? members.data.members || [] : null;
  const open = invitations.data ? invitations.data.invitations || [] : [];

  return (
    <Section id="team" title={list ? `Team (${list.length})` : 'Team'} state={members} lines={3}>
      {note && <div id="team-note" className="mb-3"><Notice message={note} /></div>}
      {problem && <p id="team-problem" role="alert" className="mb-3 text-sm text-danger-500">{problem}</p>}
      {list && (
        <ul id="team-members" className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
          {list.map((m) => (
            <li key={m.userId} data-member={m.userId} data-role={m.role} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink-900">{m.name || m.email}{m.isYou && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-500">You</span>}</p>
                <p className="truncate text-xs text-gray-500">{m.email}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                {canChangeRole(myRole, m)
                  ? <select aria-label={`Role for ${m.name || m.email}`} value={m.role} onChange={(e) => act(() => changeRole({ organizationId, userId: m.userId, role: e.target.value }), `${m.name || m.email} is now ${roleLabel(e.target.value).toLowerCase()}.`)} className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-ink-900">
                    {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                  </select>
                  : <span data-role-badge className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">{roleLabel(m.role)}</span>}
                {canRemove(myRole, m) && (confirming === m.userId
                  ? <span className="flex items-center gap-2 text-sm">
                    <span className="text-gray-600">{m.isYou ? 'Leave this business?' : `Remove ${m.name || m.email}?`}</span>
                    <button type="button" disabled={removing.isLoading} onClick={() => { setConfirming(null); act(() => removeMember({ organizationId, userId: m.userId }), m.isYou ? 'You left the business.' : `${m.name || m.email} was removed.`); }} className="font-medium text-danger-500 hover:underline">{m.isYou ? 'Leave' : 'Remove'}</button>
                    <button type="button" onClick={() => setConfirming(null)} className="font-medium text-gray-500 hover:underline">Keep</button>
                  </span>
                  : <button type="button" onClick={() => setConfirming(m.userId)} className="text-sm font-medium text-gray-500 hover:text-danger-500" aria-label={m.isYou ? 'Leave this business' : `Remove ${m.name || m.email}`}>{m.isYou ? 'Leave' : 'Remove'}</button>)}
              </div>
            </li>
          ))}
        </ul>
      )}

      {manager && (
        <form id="invite-form" onSubmit={send} noValidate className="mt-4 rounded-2xl border border-gray-200 bg-white p-4">
          <p className="text-sm font-medium text-ink-900">Invite someone</p>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-gray-500">Email address
              <input id="invite-email" type="email" value={form.email} onChange={(e) => { setFormError(''); setForm({ ...form, email: e.target.value }); }} placeholder="name@company.com" className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-ink-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-200" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-gray-500">Role
              <select id="invite-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-ink-900">
                {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </select>
            </label>
            <Button type="submit" isLoading={inviting.isLoading}>Send invitation</Button>
          </div>
          <p id="invite-role-help" className="mt-2 text-xs text-gray-500">{ROLE_HELP[form.role]}</p>
          <FormError message={formError} />
        </form>
      )}

      {manager && open.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-ink-900">Open invitations ({open.length})</p>
          <ul id="team-invitations" className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
            {open.map((i) => (
              <li key={i.id} data-invitation={i.id} data-status={i.status} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><p className="truncate text-sm text-ink-900">{i.email} <span className="text-xs text-gray-500">· {roleLabel(i.role)}</span></p><p className="text-xs text-gray-500">{invitationStatusText(i)}</p></div>
                <div className="flex gap-4">
                  <button type="button" disabled={resending.isLoading} onClick={() => act(() => resend({ organizationId, invitationId: i.id }), (r) => sentMessage(r, i.email))} className={smallBtn}>Send again</button>
                  <button type="button" onClick={() => act(() => revoke({ organizationId, invitationId: i.id }), `The invitation for ${i.email} was cancelled.`)} className="text-sm font-medium text-gray-500 hover:text-danger-500">Cancel</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <details id="role-help" className="mt-4 text-sm text-gray-600">
        <summary className="cursor-pointer font-medium text-gray-700">What each role can do</summary>
        <dl className="mt-2 grid gap-2">{['owner', 'admin', 'editor', 'viewer'].map((r) => <div key={r}><dt className="inline font-medium text-ink-900">{roleLabel(r)}: </dt><dd className="inline">{ROLE_HELP[r]}</dd></div>)}</dl>
      </details>
      {!manager && <p id="team-note-readonly" className="mt-3 text-xs text-gray-400">Only an owner or admin can invite people or change roles.</p>}
    </Section>
  );
}
