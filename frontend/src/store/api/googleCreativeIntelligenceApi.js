import { baseApi } from './baseApi';

export const googleCreativeIntelligenceApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    analyzeAllGoogleAds: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/google-creative-intelligence/analyze-all`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleAdReport'],
    }),
    getGoogleAdReport: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-creative-intelligence/report`,
      providesTags: ['GoogleAdReport'],
    }),
    getGoogleAdDnaReports: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-ad-dna`,
      providesTags: ['GoogleAdDna'],
    }),
    generateGoogleAdDna: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/google-ad-dna/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleAdDna'],
    }),
  }),
});

export const {
  useAnalyzeAllGoogleAdsMutation,
  useGetGoogleAdReportQuery,
  useGetGoogleAdDnaReportsQuery,
  useGenerateGoogleAdDnaMutation,
} = googleCreativeIntelligenceApi;
