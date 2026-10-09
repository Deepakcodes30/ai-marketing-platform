import { createRecorder, eventFromApiAction } from '../utils/usage';
import { usageApi } from './api/usageApi';
import { baseApi } from './api/baseApi';

// Step 25: records page visits and action outcomes for the active workspace. Plain Redux middleware, no dependency. Everything is best-effort: it can never throw into the app,
// never waits for the network, and stops when the session ends.
export const ROUTE_EVENT = 'usage/route';
export const FLUSH_EVENT = 'usage/flush';
const FLUSH_EVERY_MS = 20000;

export const usageMiddleware = (api) => {
  const recorder = createRecorder({
    send: (organizationId, events) => api.dispatch(usageApi.endpoints.recordUsage.initiate({ organizationId, events })).unwrap(),
  });
  let timer = null;
  const ctx = () => { const s = api.getState(); return { org: s.workspace && s.workspace.activeOrganizationId, signedIn: !!(s.auth && s.auth.accessToken) }; };
  const flush = () => { const { org, signedIn } = ctx(); if (org && signedIn) recorder.flush(org); };
  const ensureTimer = () => { if (!timer && typeof window !== 'undefined') timer = setInterval(flush, FLUSH_EVERY_MS); };
  return (next) => (action) => {
    const result = next(action);
    try {
      const type = action && action.type;
      if (type === ROUTE_EVENT) { const { org } = ctx(); recorder.add({ kind: 'route', name: action.payload }, org || null); ensureTimer(); }
      else if (type === FLUSH_EVENT) flush();
      else if (type === 'auth/logout') recorder.clear();
      else {
        const e = eventFromApiAction(action, baseApi.reducerPath);
        if (e) { const { org } = ctx(); if (org) recorder.add(e, org); }
      }
    } catch (err) { /* observation must never affect the app */ }
    return result;
  };
};
