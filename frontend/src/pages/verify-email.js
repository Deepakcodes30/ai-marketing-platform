import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useVerifyEmailMutation } from '../store/api/authApi';
import AuthLayout from '../components/layout/AuthLayout';
import Notice from '../components/common/Notice';
import FormError from '../components/common/FormError';
import Spinner from '../components/common/Spinner';

export default function VerifyEmailPage() {
  const router = useRouter();
  const { token } = router.query;
  const [verifyEmail, { isSuccess, error, isLoading }] = useVerifyEmailMutation();
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (token && !attempted) {
      setAttempted(true);
      verifyEmail({ token });
    }
  }, [token, attempted, verifyEmail]);

  return (
    <AuthLayout title="Verifying your email">
      {isLoading || !attempted ? (
        <div className="flex justify-center py-4">
          <Spinner />
        </div>
      ) : isSuccess ? (
        <>
          <Notice message="Your email is verified." />
          <Link
            href="/login"
            className="mt-6 block text-center text-sm font-medium text-primary-600 hover:text-primary-700"
          >
            Continue to log in
          </Link>
        </>
      ) : (
        <FormError message={error?.data?.message || 'This link is invalid or has expired.'} />
      )}
    </AuthLayout>
  );
}
