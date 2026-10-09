import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/router';
import Spinner from './Spinner';
import { legacyRoute } from '../../constants/legacyRoutes';
import { redirectTarget, recordLegacyHit } from '../../utils/legacyRoutes';

// The body of an old address that has moved. It sends the visitor to the new place with their query string and #section, and always shows a plain link in case that is slow.
export default function LegacyRedirect({ from }) {
  const router = useRouter();
  const route = legacyRoute(from);
  const hash = typeof window !== 'undefined' ? window.location.hash : '';
  const target = redirectTarget(from, router.query, hash) || (route && route.to) || '/dashboard';
  useEffect(() => {
    if (!router.isReady) return;
    recordLegacyHit(from);
    router.replace(redirectTarget(from, router.query, window.location.hash) || '/dashboard');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);
  return (
    <div data-legacy-redirect={from} className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gray-50 px-4 text-center">
      <Spinner />
      <p className="text-sm text-gray-500">{route ? `${route.label} has moved. Taking you there…` : 'Taking you there…'}</p>
      <Link href={target} className="text-sm font-medium text-primary-600 hover:underline">Go now</Link>
    </div>
  );
}
