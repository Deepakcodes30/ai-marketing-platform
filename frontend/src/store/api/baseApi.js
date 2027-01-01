import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { setCredentials, logout } from '../slices/authSlice';
import { clearActiveOrganization } from '../slices/workspaceSlice';
import { clearAdminSession } from '../slices/adminSlice';
import { businessInUrl } from '../../utils/suspension';

const rawBaseQuery = fetchBaseQuery({
  baseUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5050/api/v1',
  credentials: 'include', // sends the httpOnly refresh-token cookie automatically
  prepareHeaders: (headers, { getState, endpoint }) => {
    const token = getState().auth.accessToken;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    // The Admin panel's own session travels only with the Admin panel's requests (endpoint names that start with "admin").
    const adminToken = /^admin[A-Z]/.test(endpoint || '') ? getState().admin?.token : null;
    if (adminToken) headers.set('X-Admin-Session', adminToken);
    return headers;
  },
});

// The backend always responds with { success, data, error, meta }. Unwrap
// that here, once, so every component just deals with plain data/error.
const shapeResult = (result) => {
  if (result.data && typeof result.data === 'object' && 'success' in result.data) {
    return { ...result, data: result.data.data };
  }
  if (result.error?.data && typeof result.error.data === 'object' && 'error' in result.error.data) {
    return { ...result, error: { ...result.error, data: result.error.data.error } };
  }
  return result;
};

// Everything that must stop existing the moment a session ends, in one place so no exit path can forget a piece. The order matters: auth and
// the active workspace are cleared FIRST, so any mounted component that re-subscribes after the cache reset sees "no session / no workspace" and
// skips its query, instead of refetching with the old token and org. The cache goes last. In a multi-tenant app a surviving cache entry is
// another workspace's data sitting in the browser, and the next person to sign in on this machine could briefly be shown it.
// Used for: manual logout, a failed silent refresh, and a failed refresh on page load. (`dispatch` is passed in so this works from a
// component, from baseQuery, and from tests.)
export const endSession = (dispatch) => {
  dispatch(logout());
  dispatch(clearActiveOrganization());
  dispatch(baseApi.util.resetApiState());
};

// The mirror image, run when a person signs in: drop anything left over from a previous session before the new credentials are stored, so a
// different user can never inherit the last user's cached data or remembered workspace.
export const beginSession = (dispatch, credentials) => {
  dispatch(clearActiveOrganization());
  dispatch(baseApi.util.resetApiState());
  dispatch(setCredentials(credentials));
};

// Several requests often fail with 401 at once (a page fires many queries). Refresh tokens rotate, so if each of them refreshed on its own the
// second refresh would present an already-used token, fail, and sign the person out for no reason. One refresh runs at a time and every waiting
// request shares its outcome.
let refreshInFlight = null;
const refreshOnce = (api, extraOptions) => {
  if (!refreshInFlight) {
    refreshInFlight = rawBaseQuery({ url: '/auth/refresh-token', method: 'POST' }, api, extraOptions)
      .then(shapeResult)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
};

// If a request comes back 401, try one silent refresh (using the httpOnly
// cookie) and retry the original request once before giving up. If the
// refresh fails the session is over: see endSession.
const baseQueryWithReauth = async (args, api, extraOptions) => {
  let result = shapeResult(await rawBaseQuery(args, api, extraOptions));

  // The sign-in endpoints themselves are exempt: a 401 from /auth/login means "wrong email or password", not "your session expired". Treating it as an expired session
  // ran a pointless refresh, ended the session and cleared the cache - which also erased the login form's own error, so a wrong password showed no message at all.
  const isAuthCall = typeof args?.url === 'string' && args.url.startsWith('/auth/');
  if (result.error && result.error.status === 401 && !isAuthCall) {
    const refreshResult = await refreshOnce(api, extraOptions);

    if (refreshResult.data) {
      api.dispatch(setCredentials(refreshResult.data));
      result = shapeResult(await rawBaseQuery(args, api, extraOptions));
    } else {
      endSession(api.dispatch);
    }
  }

  const refused = result.error && result.error.status === 403 && result.error.data ? result.error.data.code : null;
  // The account was suspended while it was open: back to the login screen, which says so.
  if (refused === 'ACCOUNT_SUSPENDED' && args?.url !== '/auth/login') endSession(api.dispatch);
  // The business was suspended while it was open: fetch the list of businesses again, which is what the layout reads to show the notice. Only while the
  // list still says otherwise, so the failing requests of a suspended business do not ask for it over and over.
  if (refused === 'BUSINESS_SUSPENDED') {
    const list = baseApi.endpoints.getOrganizations;
    const known = list?.select()(api.getState())?.data?.organizations?.find((o) => o.id === businessInUrl(args));
    if (known && known.status !== 'suspended') api.dispatch(list.initiate(undefined, { forceRefetch: true, subscribe: false }));
  }

  // An open session whose account turned out to be unverified (verification became mandatory, or the account was changed): end it here so the person lands
  // on the login screen, which explains what to do, instead of staring at pages that all fail.
  if (result.error && result.error.status === 403 && result.error.data && result.error.data.code === 'EMAIL_NOT_VERIFIED' && args?.url !== '/auth/login') {
    endSession(api.dispatch);
  }

  // The admin session timed out or was closed (or this person's access changed): go back to the Admin panel's sign-in, without signing them out of the app.
  if (result.error && result.error.status === 403 && /^admin[A-Z]/.test(api.endpoint || '')) {
    const code = result.error.data && result.error.data.code;
    if (code === 'ADMIN_SESSION_REQUIRED') api.dispatch(clearAdminSession());
    if (code === 'FORBIDDEN') api.dispatch(baseApi.util.invalidateTags(['AdminMe']));
  }

  return result;
};

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'AssetReview',
    'Stores',
    'Learning',
    'ContentOpportunity',
    'AdAsset',
    'Credits',
    'Billing',
    'GoogleIntelligence',
    'GoogleConversionSetup',
    'User',
    'Organization',
    'Team',
    'BrandProfile',
    'BusinessBrainVersions',
    'Experiment',
    'CmoPlan',
    'Product',
    'Competitor',
    'Persona',
    'CustomerLanguageEntry',
    'CustomerLanguageReport',
    'MarketingAudit',
    'Strategy',
    'MarketingGoal',
    'ContentPillar',
    'CalendarEntry',
    'BrandVoice',
    'BrandVoiceSuggestions',
    'Hook',
    'Caption',
    'Script',
    'AdCopy',
    'Creative',
    'Carousel',
    'ExternalPost',
    'ContentDna',
    'Video',
    'SocialAccount',
    'SocialPost',
    'InboxItem',
    'MetaAdAccount',
    'MetaCampaign',
    'CampaignPlan',
    'CampaignDraft',
    'HomeSummary',
    'CreativeAnalysis',
    'CreativeDna',
    'Anomaly',
    'OptimizationSetting',
    'OptimizationAction',
    'MarketingDashboard',
    'WeeklyReport',
    'HealthScore',
    'GoogleAdAccount',
    'GoogleCampaign',
    'GoogleAdReport',
    'GoogleAdDna',
    'ContentBatch',
    'BrandSetup',
    'GoogleCampaignPlan',
    'GoogleCampaignDraft',
    'AdminMe',
    'AdminTeam',
    'AdminAudit',
    'AdminPricing',
    'AdminCredits',
    'AdminCosts',
    'AdminCustomers',
    'AdminChecks',
  ],
  endpoints: () => ({}),
});
