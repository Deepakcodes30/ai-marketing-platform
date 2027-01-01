import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch, useSelector } from 'react-redux';
import { useAdminInvitationPreviewQuery, useAdminAcceptInvitationMutation } from '../../store/api/adminApi';
import { useLogoutMutation } from '../../store/api/authApi';
import { endSession } from '../../store/api/baseApi';
import AuthLayout from '../../components/layout/AuthLayout';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { adminAcceptPath, rememberAdminDestination, forgetAdminDestination } from '../../utils/admin';
import { inviteProblem } from '../../utils/team';

// The page an admin invitation email opens. Like the team invitation it works before an account exists: sign up or log in with the invited address, and
// sign-in brings them back here.
export default function AdminAcceptPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const status = useSelector((state) => state.auth.status);
  const signedIn = status === 'authenticated';
  const token = typeof router.query.token === 'string' ? router.query.token : '';
  const preview = useAdminInvitationPreviewQuery(token, { skip: !router.isReady || !token });
  const [accept, { isLoading, error }] = useAdminAcceptInvitationMutation();
  const [logout] = useLogoutMutation();
  const [done, setDone] = useState(null);
  const p = preview.data && preview.data.invitation;

  useEffect(() => { if (p && p.state === 'pending' && !signedIn) rememberAdminDestination(adminAcceptPath(token)); }, [p, signedIn, token]);
  useEffect(() => { if (preview.isError || (p && p.state !== 'pending')) forgetAdminDestination(); }, [preview.isError, p]);

  const take = async () => { try { const r = await accept(token).unwrap(); forgetAdminDestination(); setDone(r); } catch { /* shown below */ } };
  const useOtherAccount = async () => { try { await logout().unwrap(); } catch { /* the local session ends regardless */ } endSession(dispatch); };
  // setting a password ends the session; signing in again brings them back here
  const setPassword = async () => { rememberAdminDestination(adminAcceptPath(token)); await useOtherAccount(); router.push('/forgot-password'); };
  const code = error && error.data && error.data.code;

  let body;
  if (done) body = (
    <div id="admin-accepted" className="flex flex-col gap-4">
      <Notice message={`You now have ${done.roleLabel} access.`} />
      <Link href="/admin" className="inline-flex items-center justify-center rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-600">Open the Admin panel</Link>
    </div>
  );
  else if (!router.isReady || preview.isLoading || (token && !preview.data && !preview.isError)) body = <div className="flex justify-center py-4"><Spinner /></div>;
  else if (!token || preview.isError) body = <FormError message="This invitation link is not valid. Check that you opened the whole link from the email, or ask for a new invitation." />;
  else if (p.state !== 'pending') body = <FormError message={inviteProblem(p.state)} />;
  else body = (
    <div id="admin-invite-open" className="flex flex-col gap-4">
      <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
        <p>You are invited to the Admin panel as <span className="font-medium text-ink-900">{p.roleLabel}</span>.</p>
        <p className="mt-2 text-xs text-gray-500">Sent to {p.emailHint}</p>
      </div>
      {signedIn ? (
        <>
          <FormError message={error && error.data && error.data.message} />
          {code === 'INVITATION_WRONG_ACCOUNT' && <button type="button" onClick={useOtherAccount} className="self-start text-sm font-medium text-primary-600 hover:underline">Sign out and use a different account</button>}
          {code === 'PASSWORD_NOT_SET' && <button type="button" id="set-password" onClick={setPassword} className="self-start text-sm font-medium text-primary-600 hover:underline">Set a password</button>}
          <Button id="admin-accept" type="button" isLoading={isLoading} onClick={take}>Accept invitation</Button>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">Log in, or create an account with the address the invitation was sent to and verify it. Then you come back here.</p>
          <Link href="/login" className="inline-flex items-center justify-center rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-600">Log in</Link>
          <Link href="/signup" className="text-center text-sm font-medium text-primary-600 hover:text-primary-700">Create an account</Link>
        </div>
      )}
    </div>
  );

  return <AuthLayout title="Admin invitation" subtitle="Access to the Admin panel">{body}</AuthLayout>;
}
