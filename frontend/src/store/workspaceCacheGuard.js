import { baseApi } from './api/baseApi';

// The one place that makes "another business's data cannot be served" true. It does not matter HOW the active business changed (the switcher, the
// workspace pages, the guard that picks a business on load, a new business being created, or any future code that dispatches the plain
// setActiveOrganization / clearActiveOrganization action): the moment the active business differs after an action, every cached answer that belongs
// to a business is dropped. An answer still travelling for the business that was left finds no cache entry when it lands, so it is ignored.
// Queries about the signed-in person rather than the business survive.
export const GLOBAL_ENDPOINTS = new Set(['getOrganizations', 'getMe']);

export const purgeOrganizationCache = (dispatch, getState) => {
  const queries = getState()[baseApi.reducerPath]?.queries || {};
  for (const [queryCacheKey, entry] of Object.entries(queries)) {
    if (!entry || GLOBAL_ENDPOINTS.has(entry.endpointName)) continue;
    dispatch(baseApi.internalActions.removeQueryResult({ queryCacheKey }));
  }
};

export const workspaceCacheGuard = (api) => (next) => (action) => {
  const before = api.getState().workspace?.activeOrganizationId;
  const result = next(action);
  const after = api.getState().workspace?.activeOrganizationId;
  if (before !== after) purgeOrganizationCache(api.dispatch, api.getState);
  return result;
};
