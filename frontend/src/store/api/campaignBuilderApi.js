import { baseApi } from './baseApi';

export const campaignBuilderApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCampaignDrafts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/campaign-drafts`,
      providesTags: ['CampaignDraft'],
    }),
    getCampaignDraft: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/campaign-drafts/${draftId}`,
      providesTags: ['CampaignDraft'],
    }),
    generateCampaignDraft: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    updateDraftAdSet: builder.mutation({
      query: ({ organizationId, adSetId, ...body }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/ad-sets/${adSetId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    // The person's budget decision (type and/or amount). The ad-set shares are re-split from it; the AI is not involved.
    updateDraftBudget: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/${draftId}/budget`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    rejectCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/${draftId}/reject`,
        method: 'POST',
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    approveCampaignDraft: builder.mutation({
      query: ({ organizationId, draftId }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/${draftId}/approve`,
        method: 'POST',
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary', 'MetaCampaign'],
    }),
    // The pre-approval scorecard (plain-code checks) and the stored AI review.
    getCampaignReview: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/campaign-drafts/${draftId}/review`,
      providesTags: ['CampaignDraft'],
    }),
    // The optional AI review: costs credits, so it only runs when the person asks.
    runCampaignAiReview: builder.mutation({
      query: ({ organizationId, draftId }) => ({ url: `/organizations/${organizationId}/campaign-drafts/${draftId}/ai-review`, method: 'POST' }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary', 'Credits'],
    }),
    getAvailableCreatives: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/campaign-drafts/available-creatives`,
      providesTags: ['CampaignDraft'],
    }),
    // "I don't like this picture": one new picture for this ad (credits go back if it does not come out).
    regenerateDraftAdCreative: builder.mutation({
      query: ({ organizationId, adId }) => ({ url: `/organizations/${organizationId}/campaign-drafts/ads/${adId}/creative/regenerate`, method: 'POST' }),
      invalidatesTags: ['CampaignDraft', 'Creative', 'Credits', 'HomeSummary'],
    }),
    // The Page's own Facebook posts or its linked Instagram account's posts, read live from Meta ('facebook' | 'instagram').
    getExistingPosts: builder.query({
      query: ({ organizationId, draftId, platform }) => `/organizations/${organizationId}/campaign-drafts/${draftId}/existing-posts?platform=${platform}`,
    }),
    // Use one of those posts as the ad itself.
    setDraftAdExistingPost: builder.mutation({
      query: ({ organizationId, adId, platform, postId }) => ({ url: `/organizations/${organizationId}/campaign-drafts/ads/${adId}/existing-post`, method: 'PUT', body: { platform, postId } }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    // Only the Pages Meta itself confirms this specific ad account can
    // actually use - re-queried whenever the selected ad account
    // changes, never a flat list of every Page the organization happens
    // to have connected.
    getEligiblePages: builder.query({
      query: ({ organizationId, adAccountId }) => `/organizations/${organizationId}/campaign-drafts/eligible-pages?adAccountId=${adAccountId}`,
      providesTags: ['CampaignDraft'],
    }),
    // Catalog sales: the catalogs (and product sets) this ad account can promote, and a person's choice on a draft.
    getCatalogs: builder.query({
      query: ({ organizationId, adAccountId }) => `/organizations/${organizationId}/campaign-drafts-catalogs?adAccountId=${adAccountId}`,
      transformResponse: (data) => data?.catalogs || [],
    }),
    updateDraftCatalog: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({ url: `/organizations/${organizationId}/campaign-drafts/${draftId}/catalog`, method: 'PATCH', body }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    updateDraftAdCreative: builder.mutation({
      query: ({ organizationId, adId, ...body }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/ads/${adId}/creative`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    // Where one ad of a draft sends people. A blank link puts it back on the business website.
    updateDraftAdDestination: builder.mutation({
      query: ({ organizationId, adId, destinationUrl }) => ({
        url: `/organizations/${organizationId}/campaign-drafts/ads/${adId}/destination`,
        method: 'PATCH',
        body: { destinationUrl },
      }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    // How the whole campaign bids, its conversion window and its languages. Any of the four may be sent alone.
    updateDraftBidding: builder.mutation({
      query: ({ organizationId, draftId, ...body }) => ({ url: `/organizations/${organizationId}/campaign-drafts/${draftId}/bidding`, method: 'PATCH', body }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
    // Where each card of a carousel ad leads: one link per card, '' meaning the ad's own link.
    updateDraftCardLinks: builder.mutation({
      query: ({ organizationId, adId, links }) => ({ url: `/organizations/${organizationId}/campaign-drafts/ads/${adId}/card-links`, method: 'PATCH', body: { links } }),
      invalidatesTags: ['CampaignDraft', 'HomeSummary'],
    }),
  }),
});

export const {
  useGetCampaignDraftsQuery,
  useGetCampaignDraftQuery,
  useGenerateCampaignDraftMutation,
  useGetCampaignReviewQuery,
  useRunCampaignAiReviewMutation,
  useUpdateDraftAdSetMutation,
  useUpdateDraftBudgetMutation,
  useRejectCampaignDraftMutation,
  useApproveCampaignDraftMutation,
  useGetAvailableCreativesQuery,
  useRegenerateDraftAdCreativeMutation,
  useGetExistingPostsQuery,
  useSetDraftAdExistingPostMutation,
  useUpdateDraftAdCreativeMutation,
  useUpdateDraftAdDestinationMutation,
  useUpdateDraftBiddingMutation,
  useUpdateDraftCardLinksMutation,
  useGetEligiblePagesQuery,
  useLazyGetCatalogsQuery,
  useUpdateDraftCatalogMutation,
} = campaignBuilderApi;
