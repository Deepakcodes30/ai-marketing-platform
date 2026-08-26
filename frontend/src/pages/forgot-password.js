import { useState } from 'react';
import Link from 'next/link';
import { useForgotPasswordMutation } from '../store/api/authApi';
import AuthLayout from '../components/layout/AuthLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import Notice from '../components/common/Notice';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [forgotPassword, { isLoading, isSuccess }] = useForgotPasswordMutation();

  const handleSubmit = async (e) => {
    e.preventDefault();
    await forgotPassword({ email });
  };

  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a reset link">
      {isSuccess ? (
        <Notice message="If an account exists with that email, a reset link is on its way." />
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <TextField
            id="email"
            type="email"
            label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Button type="submit" isLoading={isLoading} className="w-full">
            Send reset link
          </Button>
        </form>
      )}
      <Link
        href="/login"
        className="mt-6 block text-center text-sm font-medium text-primary-600 hover:text-primary-700"
      >
        Back to log in
      </Link>
    </AuthLayout>
  );
}
