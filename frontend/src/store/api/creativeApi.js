import { baseApi } from './baseApi';

export const creativeApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCreatives: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/creatives`,
      providesTags: ['Creative'],
    }),
    generateCreative: builder.mutation({
      query: ({ organizationId, formData }) => ({
        url: `/organizations/${organizationId}/creatives/generate`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['Creative'],
    }),
    regenerateCreative: builder.mutation({
      query: ({ organizationId, creativeId }) => ({
        url: `/organizations/${organizationId}/creatives/${creativeId}/regenerate`,
        method: 'POST',
      }),
      invalidatesTags: ['Creative'],
    }),
    reviseCreative: builder.mutation({
      query: ({ organizationId, creativeId, instruction }) => ({
        url: `/organizations/${organizationId}/creatives/${creativeId}/revise`,
        method: 'POST',
        body: { instruction },
      }),
      invalidatesTags: ['Creative'],
    }),
    markCreativeReviewed: builder.mutation({
      query: ({ organizationId, creativeId }) => ({
        url: `/organizations/${organizationId}/creatives/${creativeId}/reviewed`,
        method: 'PATCH',
      }),
      invalidatesTags: ['Creative'],
    }),
    deleteCreative: builder.mutation({
      query: ({ organizationId, creativeId }) => ({
        url: `/organizations/${organizationId}/creatives/${creativeId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Creative'],
    }),
  }),
});

export const {
  useGetCreativesQuery,
  useGenerateCreativeMutation,
  useRegenerateCreativeMutation,
  useReviseCreativeMutation,
  useMarkCreativeReviewedMutation,
  useDeleteCreativeMutation,
} = creativeApi;
