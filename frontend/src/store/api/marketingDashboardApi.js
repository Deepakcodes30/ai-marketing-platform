import { baseApi } from './baseApi';

export const marketingDashboardApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMarketingDashboard: builder.query({
      query: ({ organizationId, days, platform }) =>
        `/organizations/${organizationId}/marketing-dashboard?days=${days || 30}${platform ? `&platform=${platform}` : ''}`,
      providesTags: ['MarketingDashboard'],
    }),
  }),
});

export const { useGetMarketingDashboardQuery } = marketingDashboardApi;
