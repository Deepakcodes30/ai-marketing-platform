import { baseApi } from './baseApi';

export const creativeDnaApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCreativeDnaReports: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/creative-dna`,
      providesTags: ['CreativeDna'],
    }),
    generateCreativeDnaReport: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/creative-dna/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['CreativeDna'],
    }),
  }),
});

export const { useGetCreativeDnaReportsQuery, useGenerateCreativeDnaReportMutation } = creativeDnaApi;
