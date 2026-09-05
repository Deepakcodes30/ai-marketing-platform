import { baseApi } from './baseApi';

export const weeklyReportApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getWeeklyReports: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/weekly-reports`,
      providesTags: ['WeeklyReport'],
    }),
    generateWeeklyReport: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/weekly-reports/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['WeeklyReport'],
    }),
  }),
});

export const { useGetWeeklyReportsQuery, useGenerateWeeklyReportMutation } = weeklyReportApi;
