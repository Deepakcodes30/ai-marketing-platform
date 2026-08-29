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
    deleteCreative: builder.mutation({
      query: ({ organizationId, creativeId }) => ({
        url: `/organizations/${organizationId}/creatives/${creativeId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Creative'],
    }),
  }),
});

export const { useGetCreativesQuery, useGenerateCreativeMutation, useDeleteCreativeMutation } = creativeApi;
