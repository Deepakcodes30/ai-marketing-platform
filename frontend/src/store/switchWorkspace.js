import { baseApi } from './api/baseApi';
import { userApi } from './api/userApi';
import { setActiveOrganization } from './slices/workspaceSlice';

// Switching business is the one moment in a multi-tenant app where another business's data can end up on screen. Three things make that
// impossible, and all three live here or in OrganizationBoundary:
//   1. the active business changes FIRST, so anything that re-renders asks for the new business;
//   2. every cached answer that belongs to a business is dropped (only the signed-in person's own data is kept), so nothing from the old business
//      can be served again later, including after switching back, and an answer still travelling for the old business is ignored when it lands
//      (its cache entry no longer exists);
//   3. OrganizationBoundary remounts the page, so a query hook cannot keep showing "the last data it had" while the new business loads.
// Queries that are about the person, not the business, survive: the list of businesses and the signed-in user.
const GLOBAL_ENDPOINTS = new Set(['getOrganizations', 'getMe']);

export const purgeOrganizationCache = (dispatch, getState) => {
  const queries = getState()[baseApi.reducerPath]?.queries || {};
  for (const [queryCacheKey, entry] of Object.entries(queries)) {
    if (!entry || GLOBAL_ENDPOINTS.has(entry.endpointName)) continue;
    dispatch(baseApi.internalActions.removeQueryResult({ queryCacheKey }));
  }
};

// The server remembers the last business so a new device opens on it. Switching A -> B -> A quickly must leave A remembered, whichever reply
// arrives last, so the saves run one at a time and a save that has already been overtaken by a newer choice is skipped.
let persistQueue = Promise.resolve();
let latestChoice = null;
const persistActiveOrganization = (dispatch, id) => {
  latestChoice = id;
  persistQueue = persistQueue.then(async () => {
    if (latestChoice !== id) return;
    try { await dispatch(userApi.endpoints.setActiveOrganization.initiate({ organizationId: id })).unwrap(); } catch { /* the choice still holds locally */ }
  });
  return persistQueue;
};

// Use this instead of dispatching setActiveOrganization directly, for any change of business a person makes.
export const switchOrganization = (id, { remember = true } = {}) => (dispatch, getState) => {
  if (getState().workspace.activeOrganizationId === id) return Promise.resolve();
  dispatch(setActiveOrganization(id));
  purgeOrganizationCache(dispatch, getState);
  return remember ? persistActiveOrganization(dispatch, id) : Promise.resolve();
};
