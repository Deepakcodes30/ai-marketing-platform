import { baseApi } from './baseApi';

export const marketingStrategyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    generateMarketingStrategy: builder.mutation({
      query: ({ organizationId, goal }) => ({
        url: `/organizations/${organizationId}/marketing-strategies/generate`,
        method: 'POST',
        body: { goal },
      }),
      invalidatesTags: ['MarketingStrategy'],
    }),
    getMarketingStrategies: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/marketing-strategies`,
      providesTags: ['MarketingStrategy'],
    }),
    deleteMarketingStrategy: builder.mutation({
      query: ({ organizationId, strategyId }) => ({
        url: `/organizations/${organizationId}/marketing-strategies/${strategyId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['MarketingStrategy'],
    }),
  }),
});

export const {
  useGenerateMarketingStrategyMutation,
  useGetMarketingStrategiesQuery,
  useDeleteMarketingStrategyMutation,
} = marketingStrategyApi;
