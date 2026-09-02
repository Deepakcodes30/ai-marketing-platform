import { baseApi } from './baseApi';

export const homeDashboardApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getHomeSummary: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/home-summary`,
      providesTags: ['HomeSummary'],
    }),
    getSetupChecklist: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/setup-checklist`,
      providesTags: ['HomeSummary'],
    }),
  }),
});

export const { useGetHomeSummaryQuery, useGetSetupChecklistQuery } = homeDashboardApi;
