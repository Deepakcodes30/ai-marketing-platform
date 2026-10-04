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
    // The finished 16:9 and 1:1 creatives a person can choose from for Performance Max.
    getEligibleGoogleCreatives: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-campaign-drafts/eligible-creatives`,
      providesTags: ['GoogleCampaignDraft'],
    }),
    updateGoogleAssetGroup: builder.mutation({
      query: ({ organizationId, assetGroupId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/asset-groups/${assetGroupId}`,
        method: 'PATCH',
        body,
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
  useGetEligibleGoogleCreativesQuery,
  useUpdateGoogleAssetGroupMutation,
} = googleCampaignBuilderApi;
