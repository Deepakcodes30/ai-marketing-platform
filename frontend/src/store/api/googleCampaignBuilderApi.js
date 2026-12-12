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
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // The pre-approval scorecard (plain-code checks) and the stored AI review.
    getGoogleCampaignReview: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/google-campaign-drafts/${draftId}/review`,
      providesTags: ['GoogleCampaignDraft'],
    }),
    // The optional AI review: costs credits, so it only runs when the person asks.
    runGoogleCampaignAiReview: builder.mutation({
      query: ({ organizationId, draftId }) => ({ url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/ai-review`, method: 'POST' }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'Credits'],
    }),
    rejectGoogleCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/reject`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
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
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Where one Search ad of a draft sends people. A blank link puts it back on the business website.
    updateGoogleAdFinalUrl: builder.mutation({
      query: ({ organizationId, adId, finalUrl }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/ads/${adId}/final-url`,
        method: 'PATCH',
        body: { finalUrl },
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Performance Max: the account's own audiences (to attach as signals), a check of pasted YouTube videos, and a retry of the asset automation check.
    getGoogleAudiences: builder.query({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-campaign-drafts/audiences`, params: { adAccountId } }),
    }),
    checkGoogleYoutubeVideos: builder.mutation({
      query: ({ organizationId, videos }) => ({ url: `/organizations/${organizationId}/google-campaign-drafts/youtube-videos/check`, method: 'POST', body: { videos } }),
    }),
    retryGoogleAssetAutomation: builder.mutation({
      query: ({ organizationId, draftId }) => ({ url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/retry-asset-automation`, method: 'POST' }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Re-run the AI Max setup for an approved draft whose setup failed.
    retryGoogleAiMax: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/retry-ai-max`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Add a keyword to a saved draft's ad group, or take one out. Additions are vetted like generated keywords.
    updateGoogleDraftKeywords: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/keywords`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Accept a suggested negative keyword, take an applied one out, or add your own (risks must be acknowledged).
    updateGoogleNegativeKeywords: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/negative-keywords`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Searches Google's real places (countries, states, cities, postal areas) - for the "where do you sell?" step.
    getGoogleLocationSearch: builder.query({
      query: ({ organizationId, adAccountId, q, kind, countryCode }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/location-search`,
        params: { adAccountId, q, kind, countryCode },
      }),
    }),
    // The account's real conversion actions for a chosen goal type, ranked, with a recommendation.
    getGoogleConversionSetup: builder.query({
      query: ({ organizationId, adAccountId, goalType, businessGoal }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/conversion-setup`,
        params: { adAccountId, goalType, businessGoal },
      }),
      providesTags: ['GoogleConversionSetup'],
    }),
    // Creates a website conversion action in the person's Google Ads account (owner only; the request must carry confirm: true).
    createGoogleConversionAction: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/conversion-actions`,
        method: 'POST',
        body,
      }),
      // The new action must show up in the setup list without a manual refresh.
      invalidatesTags: ['GoogleConversionSetup'],
    }),
    // The tag for an existing conversion action, and whether it has started recording.
    getGoogleConversionActionTag: builder.query({
      query: ({ organizationId, adAccountId, actionId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/conversion-actions/${actionId}/tag`,
        params: { adAccountId },
      }),
    }),
    retryGoogleConversionGoal: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/retry-conversion-goal`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Shows what was removed on Google (confirm: false), or after confirmation resets those parts so the next approval builds them again.
    rebuildRemovedGoogleCampaignParts: builder.mutation({
      query: ({ organizationId, draftId, confirm }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/rebuild-removed`,
        method: 'POST',
        body: { confirm: Boolean(confirm) },
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
    // Retail Performance Max: the Merchant Centers linked to a Google Ads account, and a person's choice on a draft.
    getMerchantCenters: builder.query({
      query: ({ organizationId, adAccountId }) => `/organizations/${organizationId}/google-campaign-drafts-merchants?adAccountId=${adAccountId}`,
      transformResponse: (data) => data?.merchants || [],
    }),
    updateGoogleRetail: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({ url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/retail`, method: 'PATCH', body }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary'],
    }),
    // The Sitelinks on a Search draft: the whole list is saved at once; the suggestions are pages of the business not yet used.
    updateGoogleSitelinks: builder.mutation({
      query: ({ organizationId, draftId, sitelinks }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/sitelinks`,
        method: 'PATCH',
        body: { sitelinks },
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary'],
    }),
    getGoogleSitelinkSuggestions: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/google-campaign-drafts/${draftId}/sitelink-suggestions`,
      transformResponse: (res) => res?.suggestions || [],
      providesTags: ['GoogleCampaignDraft'],
    }),
    approveGoogleCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/google-campaign-drafts/${draftId}/approve`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaignDraft', 'HomeSummary', 'GoogleCampaign'],
    }),
  }),
});

export const {
  useRebuildRemovedGoogleCampaignPartsMutation,
  useGetGoogleCampaignDraftsQuery,
  useUpdateGoogleSitelinksMutation,
  useLazyGetMerchantCentersQuery,
  useUpdateGoogleRetailMutation,
  useGetGoogleSitelinkSuggestionsQuery,
  useGenerateGoogleCampaignDraftMutation,
  useGetGoogleCampaignReviewQuery,
  useRunGoogleCampaignAiReviewMutation,
  useRejectGoogleCampaignDraftMutation,
  useApproveGoogleCampaignDraftMutation,
  useGetEligibleGoogleCreativesQuery,
  useUpdateGoogleAssetGroupMutation,
  useUpdateGoogleAdFinalUrlMutation,
  useLazyGetGoogleLocationSearchQuery,
  useUpdateGoogleNegativeKeywordsMutation,
  useUpdateGoogleDraftKeywordsMutation,
  useRetryGoogleAiMaxMutation,
  useGetGoogleAudiencesQuery,
  useCheckGoogleYoutubeVideosMutation,
  useRetryGoogleAssetAutomationMutation,
  useGetGoogleConversionSetupQuery,
  useCreateGoogleConversionActionMutation,
  useLazyGetGoogleConversionActionTagQuery,
  useRetryGoogleConversionGoalMutation,
} = googleCampaignBuilderApi;
