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
      // The Analytics page, the home summary and the health score are all worked out from this synced data, so they refresh too.
      invalidatesTags: ['GoogleCampaign', 'GoogleAdAccount', 'MarketingDashboard', 'HomeSummary', 'HealthScore'],
    }),
    // The overview totals and the daily spend chart on the Manage page (the same two the Meta page has).
    getGoogleAdsDashboard: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-ads/dashboard`,
      providesTags: ['GoogleCampaign'],
    }),
    getGoogleAdsSpendTrend: builder.query({
      query: ({ organizationId, days = 30 }) => `/organizations/${organizationId}/google-ads/spend-trend?days=${days}`,
      providesTags: ['GoogleCampaign'],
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
  useGetGoogleAdsDashboardQuery,
  useGetGoogleAdsSpendTrendQuery,
  useGetGoogleCampaignAdGroupsQuery,
} = googleAdsApi;
