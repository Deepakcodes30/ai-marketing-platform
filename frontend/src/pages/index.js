import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import Spinner from '../components/common/Spinner';

export default function Home() {
  const router = useRouter();
  const status = useSelector((state) => state.auth.status);

  useEffect(() => {
    if (status === 'authenticated') router.replace('/dashboard');
    else if (status === 'unauthenticated') router.replace('/login');
  }, [status, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <Spinner />
    </div>
  );
}
