import { baseApi } from './baseApi';

export const creativeIntelligenceApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCreativeIntelligenceReport: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/creative-intelligence/report`,
      providesTags: ['CreativeAnalysis'],
    }),
    analyzeAllCreatives: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/creative-intelligence/analyze-all`,
        method: 'POST',
      }),
      invalidatesTags: ['CreativeAnalysis'],
    }),
  }),
});

export const { useGetCreativeIntelligenceReportQuery, useAnalyzeAllCreativesMutation } = creativeIntelligenceApi;
