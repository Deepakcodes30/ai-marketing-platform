import { baseApi } from './baseApi';

export const adCopyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAdCopies: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/ad-copies`,
      providesTags: ['AdCopy'],
    }),
    createAdCopy: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/ad-copies`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['AdCopy'],
    }),
    updateAdCopy: builder.mutation({
      query: ({ organizationId, adCopyId, ...body }) => ({
        url: `/organizations/${organizationId}/ad-copies/${adCopyId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['AdCopy'],
    }),
    deleteAdCopy: builder.mutation({
      query: ({ organizationId, adCopyId }) => ({
        url: `/organizations/${organizationId}/ad-copies/${adCopyId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['AdCopy'],
    }),
    generateAdCopy: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/ad-copies/generate`,
        method: 'POST',
        body,
      }),
    }),
    generateVariantSet: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/ad-copies/generate-variant-set`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['AdCopy'],
    }),
    bulkCreateAdCopies: builder.mutation({
      query: ({ organizationId, adCopies }) => ({
        url: `/organizations/${organizationId}/ad-copies/bulk-create`,
        method: 'POST',
        body: { adCopies },
      }),
      invalidatesTags: ['AdCopy'],
    }),
  }),
});

export const {
  useGetAdCopiesQuery,
  useCreateAdCopyMutation,
  useUpdateAdCopyMutation,
  useDeleteAdCopyMutation,
  useGenerateAdCopyMutation,
  useGenerateVariantSetMutation,
  useBulkCreateAdCopiesMutation,
} = adCopyApi;
