import { baseApi } from './baseApi';

export const googleCampaignBuilderApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getGoogleCampaignDrafts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-campaign-drafts`,
      providesTags: ['GoogleCampaignDraft'],
    }),
    generateGoogleCampaignDraft: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['GoogleCampaignDraft'],
    }),
    rejectGoogleCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/reject`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft'],
    }),
    approveGoogleCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/approve`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft'],
    }),
  }),
});

export const {
  useGetGoogleCampaignDraftsQuery,
  useGenerateGoogleCampaignDraftMutation,
  useRejectGoogleCampaignDraftMutation,
  useApproveGoogleCampaignDraftMutation,
} = googleCampaignBuilderApi;
