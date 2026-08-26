import { useState } from 'react';
import Link from 'next/link';
import { useSignupMutation } from '../store/api/authApi';
import AuthLayout from '../components/layout/AuthLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';
import Notice from '../components/common/Notice';

export default function SignupPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [signup, { isLoading, error, isSuccess }] = useSignupMutation();

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await signup(form).unwrap();
    } catch {
      // surfaced via `error` below
    }
  };

  if (isSuccess) {
    return (
      <AuthLayout title="Check your inbox" subtitle="One last step before you're in">
        <Notice message="We've sent a verification link to your email. Click it, then come back and log in." />
        <Link
          href="/login"
          className="mt-6 block text-center text-sm font-medium text-primary-600 hover:text-primary-700"
        >
          Back to log in
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" subtitle="Set up your AI marketing workspace">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormError message={error?.data?.message} />
        <TextField
          id="name"
          label="Full name"
          value={form.name}
          onChange={handleChange}
          required
        />
        <TextField
          id="email"
          type="email"
          label="Work email"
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
        <p className="-mt-2 text-xs text-gray-400">
          At least 8 characters, with an uppercase letter, lowercase letter, and a number.
        </p>
        <Button type="submit" isLoading={isLoading} className="mt-2 w-full">
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-gray-500">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-primary-600 hover:text-primary-700">
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}
