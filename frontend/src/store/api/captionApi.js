import { baseApi } from './baseApi';

export const captionApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCaptions: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/captions`,
      providesTags: ['Caption'],
    }),
    createCaption: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/captions`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Caption'],
    }),
    updateCaption: builder.mutation({
      query: ({ organizationId, captionId, text }) => ({
        url: `/organizations/${organizationId}/captions/${captionId}`,
        method: 'PATCH',
        body: { text },
      }),
      invalidatesTags: ['Caption', 'ContentBatch'], // a caption edited from a batch post refreshes that post
    }),
    deleteCaption: builder.mutation({
      query: ({ organizationId, captionId }) => ({
        url: `/organizations/${organizationId}/captions/${captionId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Caption'],
    }),
    generateCaptions: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/captions/generate`,
        method: 'POST',
        body,
      }),
    }),
    bulkCreateCaptions: builder.mutation({
      query: ({ organizationId, captions }) => ({
        url: `/organizations/${organizationId}/captions/bulk-create`,
        method: 'POST',
        body: { captions },
      }),
      invalidatesTags: ['Caption'],
    }),
  }),
});

export const {
  useGetCaptionsQuery,
  useCreateCaptionMutation,
  useUpdateCaptionMutation,
  useDeleteCaptionMutation,
  useGenerateCaptionsMutation,
  useBulkCreateCaptionsMutation,
} = captionApi;
