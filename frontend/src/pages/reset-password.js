import { useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useResetPasswordMutation } from '../store/api/authApi';
import AuthLayout from '../components/layout/AuthLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';
import Notice from '../components/common/Notice';

export default function ResetPasswordPage() {
  const router = useRouter();
  const { token } = router.query;
  const [newPassword, setNewPassword] = useState('');
  const [resetPassword, { isLoading, error, isSuccess }] = useResetPasswordMutation();

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await resetPassword({ token, newPassword }).unwrap();
    } catch {
      // surfaced via `error` below
    }
  };

  return (
    <AuthLayout title="Set a new password" subtitle="Choose something you haven't used before">
      {isSuccess ? (
        <>
          <Notice message="Password updated. You can log in with your new password now." />
          <Link
            href="/login"
            className="mt-6 block text-center text-sm font-medium text-primary-600 hover:text-primary-700"
          >
            Go to log in
          </Link>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FormError message={error?.data?.message} />
          <TextField
            id="newPassword"
            type="password"
            label="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Button type="submit" isLoading={isLoading} className="w-full" disabled={!token}>
            Reset password
          </Button>
          {!token && (
            <p className="text-xs text-danger-500">
              This link is missing its reset token — open it directly from your email.
            </p>
          )}
        </form>
      )}
    </AuthLayout>
  );
}
