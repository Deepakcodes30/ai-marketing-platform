import { baseApi } from './baseApi';

export const contentPillarApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getContentPillars: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-pillars`,
      providesTags: ['ContentPillar'],
    }),
    getContentPillar: builder.query({
      query: ({ organizationId, pillarId }) => `/organizations/${organizationId}/content-pillars/${pillarId}`,
      providesTags: (result, error, { pillarId }) => [{ type: 'ContentPillar', id: pillarId }],
    }),
    createContentPillar: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/content-pillars`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['ContentPillar'],
    }),
    updateContentPillar: builder.mutation({
      query: ({ organizationId, pillarId, ...body }) => ({
        url: `/organizations/${organizationId}/content-pillars/${pillarId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (result, error, { pillarId }) => [{ type: 'ContentPillar', id: pillarId }, 'ContentPillar'],
    }),
    deleteContentPillar: builder.mutation({
      query: ({ organizationId, pillarId }) => ({
        url: `/organizations/${organizationId}/content-pillars/${pillarId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['ContentPillar'],
    }),
    generateContentPillars: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/content-pillars/generate`,
        method: 'POST',
      }),
    }),
    bulkCreateContentPillars: builder.mutation({
      query: ({ organizationId, pillars }) => ({
        url: `/organizations/${organizationId}/content-pillars/bulk-create`,
        method: 'POST',
        body: { pillars },
      }),
      invalidatesTags: ['ContentPillar'],
    }),
  }),
});

export const {
  useGetContentPillarsQuery,
  useGetContentPillarQuery,
  useCreateContentPillarMutation,
  useUpdateContentPillarMutation,
  useDeleteContentPillarMutation,
  useGenerateContentPillarsMutation,
  useBulkCreateContentPillarsMutation,
} = contentPillarApi;
