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
      invalidatesTags: ['BrandVoice', 'BrandVoiceSuggestions', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    generateBrandVoice: builder.mutation({
      // accepts an organization id, or { organizationId, voiceSamples } to learn the style from posts the person likes
      query: (arg) => {
        const { organizationId, ...body } = typeof arg === 'object' && arg !== null ? arg : { organizationId: arg };
        return { url: `/organizations/${organizationId}/brand-voice/generate`, method: 'POST', body };
      },
      invalidatesTags: ['BrandVoice', 'BrandVoiceSuggestions', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    getVoiceSuggestions: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/brand-voice/suggestions`,
      providesTags: ['BrandVoiceSuggestions'],
    }),
    applyVoiceSuggestion: builder.mutation({
      query: ({ organizationId, learningId }) => ({ url: `/organizations/${organizationId}/brand-voice/suggestions/${learningId}/apply`, method: 'POST' }),
      invalidatesTags: ['BrandVoice', 'BrandVoiceSuggestions', 'BusinessBrainVersions'],
    }),
    dismissVoiceSuggestion: builder.mutation({
      query: ({ organizationId, learningId }) => ({ url: `/organizations/${organizationId}/brand-voice/suggestions/${learningId}/dismiss`, method: 'POST' }),
      invalidatesTags: ['BrandVoiceSuggestions'],
    }),
  }),
});

export const { useGetBrandVoiceQuery, useUpsertBrandVoiceMutation, useGenerateBrandVoiceMutation, useGetVoiceSuggestionsQuery, useApplyVoiceSuggestionMutation, useDismissVoiceSuggestionMutation } = brandVoiceApi;
