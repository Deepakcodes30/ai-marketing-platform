import { baseApi } from './baseApi';

// One Strategy per business: a marketing section and a content section, saved together as numbered versions (see backend services/strategy.service).
const refresh = ['Strategy', 'BrandSetup', 'HomeSummary', 'BusinessBrainVersions', 'CmoPlan'];

export const strategyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getStrategy: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/strategy`,
      providesTags: ['Strategy'],
    }),
    generateMarketingStrategy: builder.mutation({
      query: ({ organizationId, goal }) => ({ url: `/organizations/${organizationId}/strategy/marketing/generate`, method: 'POST', body: { goal } }),
      invalidatesTags: refresh,
    }),
    generateContentStrategy: builder.mutation({
      query: (organizationId) => ({ url: `/organizations/${organizationId}/strategy/content/generate`, method: 'POST' }),
      invalidatesTags: refresh,
    }),
    removeStrategyVersion: builder.mutation({
      query: ({ organizationId, versionId }) => ({ url: `/organizations/${organizationId}/strategy/versions/${versionId}`, method: 'DELETE' }),
      invalidatesTags: refresh,
    }),
  }),
});

export const {
  useGetStrategyQuery,
  useGenerateMarketingStrategyMutation,
  useGenerateContentStrategyMutation,
  useRemoveStrategyVersionMutation,
} = strategyApi;
