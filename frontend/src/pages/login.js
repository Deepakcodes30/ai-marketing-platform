import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch } from 'react-redux';
import { useLoginMutation, useResendVerificationMutation } from '../store/api/authApi';
import { beginSession } from '../store/api/baseApi';
import AuthLayout from '../components/layout/AuthLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';
import Notice from '../components/common/Notice';
import { afterLoginPath } from '../utils/team';

export default function LoginPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const [form, setForm] = useState({ email: '', password: '' });
  const [login, { isLoading, error }] = useLoginMutation();
  const [resend, { isLoading: isResending }] = useResendVerificationMutation();
  const [resent, setResent] = useState(false);
  // Email verification is mandatory: the server answers EMAIL_NOT_VERIFIED, and the person needs a way to get a new link right here.
  const needsVerification = error?.data?.code === 'EMAIL_NOT_VERIFIED';

  const handleResend = async () => {
    try {
      await resend({ email: form.email }).unwrap();
      setResent(true);
    } catch {
      // the endpoint answers the same for everyone; a failure here is a network problem, so let them try again
    }
  };

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await login(form).unwrap();
      beginSession(dispatch, data);
      router.push(afterLoginPath()); // an invitation waiting in this browser opens first
    } catch {
      // surfaced via `error` below
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to your workspace">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {needsVerification ? (
          <div className="flex flex-col gap-2">
            <Notice message="Please verify your email address before logging in. We sent you a verification link when you signed up." />
            {resent ? (
              <p className="text-sm text-gray-600" role="status">If this account still needs verifying, we have sent a new link to {form.email}. Check your inbox, then log in.</p>
            ) : (
              <button type="button" onClick={handleResend} disabled={isResending || !form.email} className="self-start text-sm font-medium text-primary-600 hover:text-primary-700 disabled:opacity-50">
                {isResending ? 'Sending...' : 'Resend verification email'}
              </button>
            )}
          </div>
        ) : (
          <FormError message={error?.data?.message} />
        )}
        <TextField
          id="email"
          type="email"
          label="Email"
          value={form.email}
          onChange={handleChange}
          required
        />
        <TextField
          id="password"
          type="password"
          label="Password"
          value={form.password}
          onChange={handleChange}
          required
        />
        <div className="-mt-2 text-right">
          <Link href="/forgot-password" className="text-xs font-medium text-primary-600 hover:text-primary-700">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" isLoading={isLoading} className="w-full">
          Log in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-gray-500">
        Don&apos;t have an account?{' '}
        <Link href="/signup" className="font-medium text-primary-600 hover:text-primary-700">
          Sign up
        </Link>
      </p>
    </AuthLayout>
  );
}
