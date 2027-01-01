import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import QRCode from 'qrcode';
import { useAdminSignInMutation, useAdminMfaSetupMutation, useAdminMfaEnableMutation } from '../../store/api/adminApi';
import { setAdminSession } from '../../store/slices/adminSlice';
import { baseApi } from '../../store/api/baseApi';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import PageHeader from '../common/PageHeader';

const Card = ({ title, children }) => (
  <div className="mx-auto w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-md sm:p-8">
    <PageHeader title={title} />
    {children}
  </div>
);

// Opening an admin session: password, then the code from the authenticator app if two-factor is set up.
export function AdminSignIn({ admin }) {
  const dispatch = useDispatch();
  const [signIn, { isLoading, error }] = useAdminSignInMutation();
  const [form, setForm] = useState({ password: '', code: '', recoveryCode: '' });
  const [useRecovery, setUseRecovery] = useState(false);
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { password: form.password };
    if (admin.mfaEnabled) body[useRecovery ? 'recoveryCode' : 'code'] = (useRecovery ? form.recoveryCode : form.code).trim();
    try {
      const session = await signIn(body).unwrap();
      dispatch(setAdminSession(session));
    } catch { /* shown below */ }
  };

  return (
    <Card title="Sign in to the Admin panel">
      <form id="admin-signin" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-gray-500">Signed in as {admin.roleLabel}. Enter your password again to continue.</p>
        <FormError message={error && error.data && error.data.message} />
        <TextField id="password" type="password" label="Password" autoComplete="current-password" value={form.password} onChange={set} required />
        {admin.mfaEnabled && (useRecovery
          ? <TextField id="recoveryCode" label="Recovery code" placeholder="XXXXX-XXXXX" value={form.recoveryCode} onChange={set} required />
          : <TextField id="code" label="6-digit code from your authenticator app" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={form.code} onChange={set} required />)}
        <Button type="submit" isLoading={isLoading} className="w-full">Continue</Button>
        {admin.mfaEnabled && (
          <button type="button" onClick={() => setUseRecovery((v) => !v)} className="self-start text-sm font-medium text-primary-600 hover:underline">
            {useRecovery ? 'Use the authenticator app instead' : 'Lost your phone? Use a recovery code'}
          </button>
        )}
      </form>
    </Card>
  );
}

// First-time two-factor setup: password, scan, confirm with a code, then keep the recovery codes. The session starts once they have been saved.
export function AdminMfaSetup({ admin }) {
  const dispatch = useDispatch();
  const [setup, setupState] = useAdminMfaSetupMutation();
  const [enable, enableState] = useAdminMfaEnableMutation();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secret, setSecret] = useState(null);
  const [qr, setQr] = useState('');
  const [done, setDone] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => { if (secret) QRCode.toDataURL(secret.otpauthUrl, { margin: 1, width: 220 }).then(setQr).catch(() => setQr('')); }, [secret]);

  const start = async (e) => { e.preventDefault(); try { setSecret(await setup({ password }).unwrap()); } catch { /* shown below */ } };
  const confirm = async (e) => { e.preventDefault(); try { setDone(await enable({ password, code: code.trim() }).unwrap()); setPassword(''); setSecret(null); setQr(''); } catch { /* shown below */ } };
  const open = () => { dispatch(setAdminSession(done)); dispatch(baseApi.util.invalidateTags(['AdminMe'])); };

  if (done) return (
    <Card title="Save your recovery codes">
      <div id="recovery-codes" className="flex flex-col gap-4">
        <Notice message="Each code works once if you lose your phone. They are shown only now: write them down or keep them in a password manager." />
        <ul className="grid grid-cols-2 gap-2 rounded-xl bg-gray-50 p-4 font-mono text-sm text-ink-900">{done.recoveryCodes.map((c) => <li key={c}>{c}</li>)}</ul>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I have saved these codes</label>
        <Button type="button" disabled={!saved} onClick={open} className="w-full">Open the Admin panel</Button>
      </div>
    </Card>
  );

  return (
    <Card title="Set up two-factor sign-in">
      {!secret ? (
        <form id="mfa-start" onSubmit={start} className="flex flex-col gap-4">
          <p className="text-sm text-gray-600">The {admin.roleLabel} role needs a second step at sign-in: a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and similar).</p>
          <FormError message={setupState.error && setupState.error.data && setupState.error.data.message} />
          <TextField id="password" type="password" label="Your password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <Button type="submit" isLoading={setupState.isLoading} className="w-full">Continue</Button>
        </form>
      ) : (
        <form id="mfa-confirm" onSubmit={confirm} className="flex flex-col gap-4">
          <p className="text-sm text-gray-600">Scan this with your authenticator app, then enter the 6-digit code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR code for your authenticator app" width={220} height={220} className="self-center" />}
          <p className="text-xs text-gray-500">Cannot scan? Add the key by hand: <span id="mfa-secret" className="break-all font-mono text-ink-900">{secret.secret}</span></p>
          <FormError message={enableState.error && enableState.error.data && enableState.error.data.message} />
          <TextField id="code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required />
          <Button type="submit" isLoading={enableState.isLoading} className="w-full">Turn on two-factor sign-in</Button>
        </form>
      )}
    </Card>
  );
}
