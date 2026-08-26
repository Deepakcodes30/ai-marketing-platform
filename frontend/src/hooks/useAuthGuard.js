import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';

export function useAuthGuard() {
  const router = useRouter();
  const status = useSelector((state) => state.auth.status);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login');
    }
  }, [status, router]);

  return { isLoading: status !== 'authenticated', status };
}
