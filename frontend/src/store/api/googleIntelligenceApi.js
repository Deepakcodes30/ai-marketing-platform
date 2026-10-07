import { baseApi } from './baseApi';

// Real per-ad, per-asset, search-term and landing-page performance for a Google Ads account, and what the data says to do about it.
export const googleIntelligenceApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getGoogleIntelligenceOverview: builder.query({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-intelligence/overview`, params: { adAccountId } }),
      providesTags: ['GoogleIntelligence'],
    }),
    getGoogleSearchTerms: builder.query({
      query: ({ organizationId, adAccountId, cls }) => ({ url: `/organizations/${organizationId}/google-intelligence/search-terms`, params: { adAccountId, ...(cls ? { class: cls } : {}), limit: 200 } }),
      providesTags: ['GoogleIntelligence'],
    }),
    getGoogleCreativeIntelligenceView: builder.query({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-intelligence/creatives`, params: { adAccountId } }),
      providesTags: ['GoogleIntelligence'],
    }),
    getGoogleProposals: builder.query({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-intelligence/proposals`, params: { adAccountId } }),
      providesTags: ['GoogleIntelligence'],
    }),
    syncGoogleIntelligence: builder.mutation({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-intelligence/sync`, method: 'POST', body: { adAccountId } }),
      invalidatesTags: ['GoogleIntelligence'],
    }),
    generateGoogleProposals: builder.mutation({
      query: ({ organizationId, adAccountId }) => ({ url: `/organizations/${organizationId}/google-intelligence/proposals/generate`, method: 'POST', body: { adAccountId } }),
      invalidatesTags: ['GoogleIntelligence'],
    }),
    applyGoogleProposal: builder.mutation({
      query: ({ organizationId, proposalId }) => ({ url: `/organizations/${organizationId}/google-intelligence/proposals/${proposalId}/apply`, method: 'POST' }),
      invalidatesTags: ['GoogleIntelligence'],
    }),
    dismissGoogleProposal: builder.mutation({
      query: ({ organizationId, proposalId }) => ({ url: `/organizations/${organizationId}/google-intelligence/proposals/${proposalId}/dismiss`, method: 'POST' }),
      invalidatesTags: ['GoogleIntelligence'],
    }),
  }),
});

export const {
  useGetGoogleIntelligenceOverviewQuery,
  useGetGoogleSearchTermsQuery,
  useGetGoogleCreativeIntelligenceViewQuery,
  useGetGoogleProposalsQuery,
  useSyncGoogleIntelligenceMutation,
  useGenerateGoogleProposalsMutation,
  useApplyGoogleProposalMutation,
  useDismissGoogleProposalMutation,
} = googleIntelligenceApi;
