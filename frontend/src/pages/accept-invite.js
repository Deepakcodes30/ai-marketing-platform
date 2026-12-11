import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch, useSelector } from 'react-redux';
import { useGetInvitationPreviewQuery, useAcceptInvitationMutation } from '../store/api/teamApi';
import { useLogoutMutation } from '../store/api/authApi';
import { endSession } from '../store/api/baseApi';
import { switchOrganization } from '../store/switchWorkspace';
import AuthLayout from '../components/layout/AuthLayout';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';
import Notice from '../components/common/Notice';
import Spinner from '../components/common/Spinner';
import { roleLabel, ROLE_HELP, rememberInvite, forgetInvite, inviteProblem } from '../utils/team';

// The page an invitation email opens. It works before an account exists: the link is remembered in this browser, the person signs up or logs in (and
// verifies their email on the way), and sign-in brings them back here to accept.
export default function AcceptInvitePage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const status = useSelector((state) => state.auth.status);
  const token = typeof router.query.token === 'string' ? router.query.token : '';
  const preview = useGetInvitationPreviewQuery(token, { skip: !router.isReady || !token });
  const [accept, { isLoading, error }] = useAcceptInvitationMutation();
  const [logout] = useLogoutMutation();
  const [done, setDone] = useState(null);
  const p = preview.data && preview.data.invitation;
  const signedIn = status === 'authenticated';

  useEffect(() => { if (p && p.state === 'pending' && !signedIn) rememberInvite(token); }, [p, signedIn, token]);
  useEffect(() => { if (preview.isError || (p && p.state !== 'pending')) forgetInvite(); }, [preview.isError, p]);

  const take = async () => {
    try {
      const r = await accept(token).unwrap();
      forgetInvite(); setDone(r);
      // Switching business remounts the page, so it waits until the confirmation has been seen.
      setTimeout(() => { dispatch(switchOrganization(r.organizationId)); router.replace('/dashboard'); }, 1200);
    } catch { /* shown below */ }
  };
  const useOtherAccount = async () => { try { await logout().unwrap(); } catch { /* the local session ends regardless */ } endSession(dispatch); };

  let body;
  // "Done" is checked first: once the invitation is used, the preview is no longer what to show.
  if (done) body = <div id="accepted"><Notice message={`You joined ${done.organizationName} as ${roleLabel(done.role).toLowerCase()}. Opening it now…`} /></div>;
  else if (!router.isReady || preview.isLoading || (token && !preview.data && !preview.isError)) body = <div className="flex justify-center py-4"><Spinner /></div>;
  else if (!token || preview.isError) body = <FormError message="This invitation link is not valid. Check that you opened the whole link from the email, or ask for a new invitation." />;
  else if (p && p.state !== 'pending') body = (
    <div id="invite-closed" className="flex flex-col gap-4">
      <FormError message={inviteProblem(p.state)} />
      <Link href={signedIn ? '/dashboard' : '/login'} className="text-center text-sm font-medium text-primary-600 hover:text-primary-700">{signedIn ? 'Go to your dashboard' : 'Log in'}</Link>
    </div>
  );
  else body = (
    <div id="invite-open" className="flex flex-col gap-4">
      <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
        <p><span className="font-medium text-ink-900">{p.inviterName || 'A teammate'}</span> invited you to join <span id="invite-org" className="font-medium text-ink-900">{p.organizationName}</span> as <span id="invite-role" className="font-medium text-ink-900">{roleLabel(p.role).toLowerCase()}</span>.</p>
        <p className="mt-1 text-xs text-gray-500">{ROLE_HELP[p.role]}</p>
        <p className="mt-2 text-xs text-gray-500">Sent to {p.emailHint}</p>
      </div>
      {signedIn ? (
        <>
          {error && error.data && error.data.code === 'INVITATION_WRONG_ACCOUNT'
            ? <div id="wrong-account" className="flex flex-col gap-2"><FormError message={error.data.message} /><button type="button" onClick={useOtherAccount} className="self-start text-sm font-medium text-primary-600 hover:underline">Sign out and use a different account</button></div>
            : <FormError message={error && error.data && error.data.message} />}
          <Button id="accept-invite" type="button" isLoading={isLoading} onClick={take}>Accept invitation</Button>
        </>
      ) : (
        <div id="invite-signin" className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">Log in, or create an account with the address the invitation was sent to. Your invitation will be waiting for you.</p>
          <Link id="invite-login" href="/login" className="inline-flex items-center justify-center rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-600">Log in</Link>
          <Link id="invite-signup" href="/signup" className="text-center text-sm font-medium text-primary-600 hover:text-primary-700">Create an account</Link>
        </div>
      )}
    </div>
  );

  return <AuthLayout title="You have been invited" subtitle="Join a business on AI Marketing">{body}</AuthLayout>;
}
