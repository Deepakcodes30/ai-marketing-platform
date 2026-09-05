import { baseApi } from './baseApi';

export const marketingDashboardApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMarketingDashboard: builder.query({
      query: ({ organizationId, days }) => `/organizations/${organizationId}/marketing-dashboard?days=${days || 30}`,
      providesTags: ['MarketingDashboard'],
    }),
  }),
});

export const { useGetMarketingDashboardQuery } = marketingDashboardApi;
