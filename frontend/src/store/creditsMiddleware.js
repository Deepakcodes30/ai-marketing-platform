import { baseApi } from './api/baseApi';
import { creditsApi } from './api/creditsApi';
import { showCreditsNotice } from './slices/creditsSlice';
import { isInsufficientCredits, creditDetails } from '../utils/credits';

// After any action finishes (paid or not - the server decides what costs credits), the balance shown is refreshed, but ONLY for a workspace whose credits are actually in use,
// so a workspace without billing never makes an extra request. A request refused for lack of credits also raises the banner. Best-effort: it never throws into the app.
export const REFRESH_DELAY_MS = 300;

export const creditsMiddleware = (api) => {
  let timer = null;
  const refresh = (org) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const state = api.getState();
      if (state.workspace && state.workspace.activeOrganizationId === org) api.dispatch(baseApi.util.invalidateTags(['Credits']));
    }, REFRESH_DELAY_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
  };
  return (next) => (action) => {
    const result = next(action);
    try {
      const type = action && action.type;
      if (typeof type === 'string' && /^api\/executeMutation\/(fulfilled|rejected)$/.test(type)) {
        const endpoint = action.meta && action.meta.arg && action.meta.arg.endpointName;
        const state = api.getState();
        const org = state.workspace && state.workspace.activeOrganizationId;
        if (org && endpoint !== 'recordUsage') {
          const credits = creditsApi.endpoints.getCredits.select(org)(state).data;
          if (type.endsWith('/rejected') && isInsufficientCredits(action.payload)) {
            api.dispatch(showCreditsNotice({ ...creditDetails(action.payload), organizationId: org }));
            refresh(org);
          } else if (credits && credits.enabled === true) {
            refresh(org);
          }
        }
      } else if (type === 'auth/logout' && timer) { clearTimeout(timer); timer = null; }
    } catch (err) { /* observation must never affect the app */ }
    return result;
  };
};
