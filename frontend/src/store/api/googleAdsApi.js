import { baseApi } from './baseApi';

export const googleAdsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getGoogleAdsConnectUrl: builder.mutation({
      query: (organizationId) => `/organizations/${organizationId}/google-ads/connect-url`,
    }),
    getGoogleAdAccounts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-ads/ad-accounts`,
      providesTags: ['GoogleAdAccount'],
    }),
    disconnectGoogleAdAccount: builder.mutation({
      query: ({ organizationId, adAccountId }) => ({
        url: `/organizations/${organizationId}/google-ads/ad-accounts/${adAccountId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['GoogleAdAccount'],
    }),
    syncGoogleAdsNow: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/google-ads/sync-now`,
        method: 'POST',
      }),
      invalidatesTags: ['GoogleCampaign', 'GoogleAdAccount'],
    }),
    getGoogleCampaignAdGroups: builder.query({
      query: ({ organizationId, campaignId }) => `/organizations/${organizationId}/google-ads/campaigns/${campaignId}/ad-groups`,
      providesTags: ['GoogleCampaign'],
    }),
    getGoogleCampaigns: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-ads/campaigns`,
      providesTags: ['GoogleCampaign'],
    }),
  }),
});

export const {
  useGetGoogleAdsConnectUrlMutation,
  useGetGoogleAdAccountsQuery,
  useDisconnectGoogleAdAccountMutation,
  useSyncGoogleAdsNowMutation,
  useGetGoogleCampaignsQuery,
  useGetGoogleCampaignAdGroupsQuery,
} = googleAdsApi;
