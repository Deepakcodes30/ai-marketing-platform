import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import Router, { useRouter } from 'next/router';
import { ROUTE_EVENT, FLUSH_EVENT } from '../../store/usageMiddleware';

// Renders nothing. Reports which page is open (its route pattern, e.g. "/personas/[id]", never the address with its query) and sends what was recorded when the tab is hidden.
export default function UsageTracker() {
  const dispatch = useDispatch();
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return undefined;
    dispatch({ type: ROUTE_EVENT, payload: router.pathname });
    const onChange = () => dispatch({ type: ROUTE_EVENT, payload: Router.pathname }); // the live route pattern, not the one captured when this ran
    router.events.on('routeChangeComplete', onChange);
    return () => router.events.off('routeChangeComplete', onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') dispatch({ type: FLUSH_EVENT }); };
    const onLeave = () => dispatch({ type: FLUSH_EVENT });
    document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', onLeave);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onLeave); };
  }, [dispatch]);
  return null;
}
