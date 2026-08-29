import { baseApi } from './baseApi';

export const brandVoiceApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBrandVoice: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/brand-voice`,
      providesTags: ['BrandVoice'],
    }),
    upsertBrandVoice: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/brand-voice`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: ['BrandVoice'],
    }),
    generateBrandVoice: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/brand-voice/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['BrandVoice'],
    }),
  }),
});

export const { useGetBrandVoiceQuery, useUpsertBrandVoiceMutation, useGenerateBrandVoiceMutation } = brandVoiceApi;
