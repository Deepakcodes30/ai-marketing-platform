import { baseApi } from './baseApi';

export const competitorApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCompetitors: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/competitors`,
      providesTags: ['Competitor'],
    }),
    getCompetitor: builder.query({
      query: ({ organizationId, competitorId }) =>
        `/organizations/${organizationId}/competitors/${competitorId}`,
      providesTags: (result, error, { competitorId }) => [{ type: 'Competitor', id: competitorId }],
    }),
    createCompetitor: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/competitors`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Competitor', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    deleteCompetitor: builder.mutation({
      query: ({ organizationId, competitorId }) => ({
        url: `/organizations/${organizationId}/competitors/${competitorId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Competitor', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    analyzeCompetitor: builder.mutation({
      query: ({ organizationId, competitorId }) => ({
        url: `/organizations/${organizationId}/competitors/${competitorId}/analyze`,
        method: 'POST',
      }),
      invalidatesTags: (result, error, { competitorId }) => [{ type: 'Competitor', id: competitorId }, 'Competitor', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    suggestCompetitors: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/competitors/suggest`,
        method: 'POST',
      }),
    }),
    bulkCreateCompetitors: builder.mutation({
      query: ({ organizationId, competitors }) => ({
        url: `/organizations/${organizationId}/competitors/bulk-create`,
        method: 'POST',
        body: { competitors },
      }),
      invalidatesTags: ['Competitor', 'BrandSetup', 'BusinessBrainVersions'],
    }),
  }),
});

export const {
  useGetCompetitorsQuery,
  useGetCompetitorQuery,
  useCreateCompetitorMutation,
  useDeleteCompetitorMutation,
  useAnalyzeCompetitorMutation,
  useSuggestCompetitorsMutation,
  useBulkCreateCompetitorsMutation,
} = competitorApi;
