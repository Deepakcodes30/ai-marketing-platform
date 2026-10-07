import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { setCredentials, logout } from '../slices/authSlice';
import { clearActiveOrganization } from '../slices/workspaceSlice';

const rawBaseQuery = fetchBaseQuery({
  baseUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5050/api/v1',
  credentials: 'include', // sends the httpOnly refresh-token cookie automatically
  prepareHeaders: (headers, { getState }) => {
    const token = getState().auth.accessToken;
    if (token) headers.set('Authorization', `Bearer ${token}`);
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

// If a request comes back 401, try one silent refresh (using the httpOnly
// cookie) and retry the original request once before giving up.
const baseQueryWithReauth = async (args, api, extraOptions) => {
  let result = shapeResult(await rawBaseQuery(args, api, extraOptions));

  if (result.error && result.error.status === 401 && args?.url !== '/auth/refresh-token') {
    const refreshResult = shapeResult(
      await rawBaseQuery({ url: '/auth/refresh-token', method: 'POST' }, api, extraOptions)
    );

    if (refreshResult.data) {
      api.dispatch(setCredentials(refreshResult.data));
      result = shapeResult(await rawBaseQuery(args, api, extraOptions));
    } else {
      api.dispatch(logout());
      api.dispatch(clearActiveOrganization());
    }
  }

  return result;
};

export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'Learning',
    'GoogleIntelligence',
    'GoogleConversionSetup',
    'User',
    'Organization',
    'BrandProfile',
    'BusinessBrainVersions',
    'Experiment',
    'CmoPlan',
    'Product',
    'BusinessBrainAnswers',
    'Competitor',
    'Persona',
    'CustomerLanguageEntry',
    'CustomerLanguageReport',
    'MarketingAudit',
    'MarketingStrategy',
    'MarketingGoal',
    'ContentPillar',
    'ContentStrategy',
    'CalendarEntry',
    'BrandVoice',
    'Hook',
    'Caption',
    'Script',
    'AdCopy',
    'Creative',
    'Carousel',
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
  ],
  endpoints: () => ({}),
});
