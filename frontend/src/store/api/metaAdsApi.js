import { baseApi } from './baseApi';

export const metaAdsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMetaAdsConnectUrl: builder.mutation({
      query: (organizationId) => `/organizations/${organizationId}/meta-ads/connect-url`,
    }),
    getMetaAdAccounts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/meta-ads/ad-accounts`,
      providesTags: ['MetaAdAccount'],
    }),
    disconnectMetaAdAccount: builder.mutation({
      query: ({ organizationId, adAccountId }) => ({
        url: `/organizations/${organizationId}/meta-ads/ad-accounts/${adAccountId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['MetaAdAccount'],
    }),
    // Real Pixels Meta reports for this specific ad account - never a
    // flat, app-wide list. A serious advertiser can have several (an old
    // website's pixel, the current one, even another brand's pixel
    // sharing the same ad account).
    getMetaPixels: builder.query({
      query: ({ organizationId, adAccountId }) => `/organizations/${organizationId}/meta-ads/ad-accounts/${adAccountId}/pixels`,
      providesTags: ['MetaAdAccount'],
    }),
    setPrimaryMetaPixel: builder.mutation({
      query: ({ organizationId, adAccountId, pixelId }) => ({
        url: `/organizations/${organizationId}/meta-ads/ad-accounts/${adAccountId}/primary-pixel`,
        method: 'PATCH',
        body: { pixelId },
      }),
      invalidatesTags: ['MetaAdAccount'],
    }),
    syncMetaAdsNow: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/meta-ads/sync-now`,
        method: 'POST',
      }),
      // The Analytics page, the home summary and the health score are all worked out from this synced data, so they refresh too.
      invalidatesTags: ['MetaCampaign', 'MetaAdAccount', 'MarketingDashboard', 'HomeSummary', 'HealthScore'],
    }),
    getMetaCampaigns: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/meta-ads/campaigns`,
      providesTags: ['MetaCampaign'],
    }),
    getMetaCampaign: builder.query({
      query: ({ organizationId, campaignId }) => `/organizations/${organizationId}/meta-ads/campaigns/${campaignId}`,
      providesTags: ['MetaCampaign'],
    }),
    getMetaAudiences: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/meta-ads/audiences`,
      providesTags: ['MetaCampaign'], // a sync reads the audiences again, so the list refreshes with it
    }),
    getMetaAdsDashboard: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/meta-ads/dashboard`,
      providesTags: ['MetaCampaign'],
    }),
    getMetaAdsSpendTrend: builder.query({
      query: ({ organizationId, days }) => `/organizations/${organizationId}/meta-ads/spend-trend?days=${days || 30}`,
      providesTags: ['MetaCampaign'],
    }),
    getCampaignMonitoring: builder.query({
      query: ({ organizationId, campaignId, days }) => `/organizations/${organizationId}/meta-ads/campaigns/${campaignId}/monitoring?days=${days || 30}`,
      providesTags: ['MetaCampaign'],
    }),
  }),
});

export const {
  useGetMetaAdsConnectUrlMutation,
  useGetMetaAdAccountsQuery,
  useDisconnectMetaAdAccountMutation,
  useGetMetaPixelsQuery,
  useSetPrimaryMetaPixelMutation,
  useSyncMetaAdsNowMutation,
  useGetMetaCampaignsQuery,
  useGetMetaCampaignQuery,
  useGetMetaAudiencesQuery,
  useGetMetaAdsDashboardQuery,
  useGetMetaAdsSpendTrendQuery,
  useGetCampaignMonitoringQuery,
} = metaAdsApi;
