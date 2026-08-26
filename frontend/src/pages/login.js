import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useDispatch } from 'react-redux';
import { useLoginMutation } from '../store/api/authApi';
import { setCredentials } from '../store/slices/authSlice';
import AuthLayout from '../components/layout/AuthLayout';
import TextField from '../components/common/TextField';
import Button from '../components/common/Button';
import FormError from '../components/common/FormError';

export default function LoginPage() {
  const router = useRouter();
  const dispatch = useDispatch();
  const [form, setForm] = useState({ email: '', password: '' });
  const [login, { isLoading, error }] = useLoginMutation();

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await login(form).unwrap();
      dispatch(setCredentials(data));
      router.push('/dashboard');
    } catch {
      // surfaced via `error` below
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to your workspace">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormError message={error?.data?.message} />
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
