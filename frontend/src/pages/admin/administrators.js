import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import AdminShell from '../../components/admin/AdminShell';
import Modal from '../../components/common/Modal';
import TextField from '../../components/common/TextField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import { Skeleton, ErrorState } from '../../components/common/states';
import { useAdminMembersQuery, useAdminInviteMutation, useAdminRevokeInvitationMutation, useAdminUpdateMemberMutation, useAdminResetMfaMutation } from '../../store/api/adminApi';
import { MEMBER_STATUS, INVITATION_STATE } from '../../utils/admin';
import { validEmail } from '../../utils/team';

const SELECT = 'rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 shadow-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-200';
function Choice({ id, label, value, onChange, options }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-gray-700">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
  );
}

// Every change here asks for a reason (kept in the audit log) and the password again.
function Confirm({ reason, password, onReason, onPassword }) {
  return (
    <>
      <TextField id="reason" label="Reason" hint="Kept in the audit log." value={reason} onChange={(e) => onReason(e.target.value)} minLength={3} maxLength={500} required />
      <TextField id="confirm-password" name="password" type="password" label="Your password" autoComplete="current-password" value={password} onChange={(e) => onPassword(e.target.value)} required />
    </>
  );
}

const message = (error) => (error && error.data && error.data.message) || (error ? 'That did not work. Try again.' : '');

function InviteForm({ roles, onClose, onSent }) {
  const [invite, { isLoading, error }] = useAdminInviteMutation();
  const [form, setForm] = useState({ email: '', role: 'analyst', reason: '', password: '' });
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    try {
      const r = await invite(form).unwrap();
      onSent(r.emailSent ? `Invitation sent to ${form.email}. The link works once and expires in 72 hours.` : `The invitation for ${form.email} is saved, but the email could not be sent. Check the email settings, then invite them again.`);
    } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title="Invite an administrator">
      <form id="admin-invite" onSubmit={submit} className="flex flex-col gap-4">
        <FormError message={message(error)} />
        <TextField id="email" type="email" label="Their email address" value={form.email} onChange={(e) => set('email')(e.target.value)} required />
        <Choice id="role" label="Role" value={form.role} onChange={set('role')} options={roles} />
        <Confirm reason={form.reason} password={form.password} onReason={set('reason')} onPassword={set('password')} />
        <Button type="submit" isLoading={isLoading} disabled={isLoading || !validEmail(form.email)}>Send invitation</Button>
      </form>
    </Modal>
  );
}

function ManageMember({ member, roles, onClose, onDone }) {
  const [update, updateState] = useAdminUpdateMemberMutation();
  const [reset, resetState] = useAdminResetMfaMutation();
  const [role, setRole] = useState(member.role);
  const [status, setStatus] = useState(member.status);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const changes = [role !== member.role && `Role: ${roles[member.role]} → ${roles[role]}`, status !== member.status && `Access: ${MEMBER_STATUS[member.status]} → ${MEMBER_STATUS[status]}`].filter(Boolean);
  const canReset = member.mfaEnabled && member.role !== 'super_admin';
  const ready = reason.trim().length >= 3 && password;

  const submit = async (e) => {
    e.preventDefault();
    try { await update({ id: member.id, role, status, reason, password }).unwrap(); onDone(`${member.email}: ${changes.join('. ')}.`); } catch { /* shown below */ }
  };
  const resetMfa = async () => {
    try { await reset({ id: member.id, reason, password }).unwrap(); onDone(`Two-factor sign-in was reset for ${member.email}.`); } catch { /* shown below */ }
  };

  return (
    <Modal isOpen onClose={onClose} title={member.name || member.email}>
      <form id="admin-manage" onSubmit={submit} className="flex flex-col gap-4">
        <p className="break-all text-sm text-gray-500">{member.email}</p>
        <FormError message={message(updateState.error || resetState.error)} />
        <Choice id="role" label="Role" value={role} onChange={setRole} options={roles} />
        <Choice id="status" label="Access" value={status} onChange={setStatus} options={MEMBER_STATUS} />
        {changes.length > 0 && (
          <div id="change-preview" className="rounded-xl bg-gray-50 p-3 text-sm text-gray-700">
            {changes.map((c) => <p key={c}>{c}</p>)}
            <p className="mt-1 text-xs text-gray-500">{status === 'removed' ? 'Removing also clears their two-factor setup. To come back they need a new invitation.' : 'They are signed out of the panel straight away.'}</p>
          </div>
        )}
        <Confirm reason={reason} password={password} onReason={setReason} onPassword={setPassword} />
        <Button type="submit" isLoading={updateState.isLoading} disabled={updateState.isLoading || changes.length === 0}>Apply change</Button>
        {canReset && (
          <button type="button" id="reset-mfa" onClick={resetMfa} disabled={!ready || resetState.isLoading} className="self-start text-sm font-medium text-primary-600 hover:underline disabled:opacity-50">
            Reset their two-factor sign-in (lost phone)
          </button>
        )}
        {member.mfaEnabled && member.role === 'super_admin' && <p className="text-xs text-gray-500">A Super Admin’s two-factor sign-in is reset only by the server command.</p>}
      </form>
    </Modal>
  );
}

function CancelInvitation({ invitation, onClose, onDone }) {
  const [revoke, { isLoading, error }] = useAdminRevokeInvitationMutation();
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await revoke({ id: invitation.id, reason, password }).unwrap(); onDone(`The invitation for ${invitation.email} was cancelled.`); } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title="Cancel invitation">
      <form id="admin-cancel-invite" onSubmit={submit} className="flex flex-col gap-4">
        <p className="break-all text-sm text-gray-600">{invitation.email} · {invitation.roleLabel}. The link stops working.</p>
        <FormError message={message(error)} />
        <Confirm reason={reason} password={password} onReason={setReason} onPassword={setPassword} />
        <Button type="submit" isLoading={isLoading}>Cancel this invitation</Button>
      </form>
    </Modal>
  );
}

const TH = 'px-4 py-2 text-left text-xs font-medium text-gray-500';
const TD = 'px-4 py-3 text-sm text-gray-700';

function Team() {
  const { data, error, refetch } = useAdminMembersQuery();
  const [open, setOpen] = useState(null); // { type: 'invite' | 'member' | 'cancel', row }
  const [notice, setNotice] = useState('');
  const done = (text) => { setOpen(null); setNotice(text); };
  const show = (type, row) => { setNotice(''); setOpen({ type, row }); };
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader title="Administrators" description="Who can use this panel, and as what. Nobody else can change the primary owner’s access." primary={data ? { label: 'Invite administrator', onClick: () => show('invite') } : undefined} />
      <div className="mb-4"><Notice message={notice} /></div>
      {!data ? <Skeleton lines={4} /> : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
            <table id="admin-members" className="w-full">
              <thead><tr><th className={TH}>Person</th><th className={TH}>Role</th><th className={TH}>Access</th><th className={TH}>Two-factor</th><th className={TH}><span className="sr-only">Actions</span></th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {data.members.map((m) => (
                  <tr key={m.id} data-member={m.email}>
                    <td className={TD}><span className="block font-medium text-ink-900">{m.name || '—'}</span><span className="block break-all text-xs text-gray-500">{m.email}</span></td>
                    <td className={TD}>{m.roleLabel}{m.primaryOwner && <span data-primary-owner className="ml-2 whitespace-nowrap rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-700">Primary owner</span>}</td>
                    <td className={TD}>{MEMBER_STATUS[m.status]}</td>
                    <td className={TD}>{m.mfaEnabled ? 'On' : 'Off'}</td>
                    <td className={`${TD} text-right`}>{m.status !== 'removed' && !m.primaryOwner && <button type="button" onClick={() => show('member', m)} className="font-medium text-primary-600 hover:underline">Manage</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.invitations.length > 0 && (
            <>
              <h2 className="mb-2 mt-8 font-display text-lg font-semibold text-ink-900">Invitations</h2>
              <ul id="admin-invitations" className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
                {data.invitations.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span className="break-all text-gray-700">{i.email} · {i.roleLabel}</span>
                    <span className="flex items-center gap-3 text-gray-500">{INVITATION_STATE[i.state]}{i.state === 'pending' && <button type="button" onClick={() => show('cancel', i)} className="font-medium text-primary-600 hover:underline">Cancel</button>}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {open && open.type === 'invite' && <InviteForm roles={data.roles} onClose={() => setOpen(null)} onSent={done} />}
          {open && open.type === 'member' && <ManageMember member={open.row} roles={data.roles} onClose={() => setOpen(null)} onDone={done} />}
          {open && open.type === 'cancel' && <CancelInvitation invitation={open.row} onClose={() => setOpen(null)} onDone={done} />}
        </>
      )}
    </>
  );
}

export default function AdminAdministratorsPage() {
  return <AdminShell section="administrators">{() => <Team />}</AdminShell>;
}
