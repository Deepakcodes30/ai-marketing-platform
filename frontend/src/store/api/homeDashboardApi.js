import { baseApi } from './baseApi';

export const homeDashboardApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getHomeSummary: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/home-summary`,
      providesTags: ['HomeSummary'],
    }),
  }),
});

export const { useGetHomeSummaryQuery } = homeDashboardApi;
