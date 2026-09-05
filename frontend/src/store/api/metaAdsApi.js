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
    syncMetaAdsNow: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/meta-ads/sync-now`,
        method: 'POST',
      }),
      invalidatesTags: ['MetaCampaign', 'MetaAdAccount'],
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
  useSyncMetaAdsNowMutation,
  useGetMetaCampaignsQuery,
  useGetMetaCampaignQuery,
  useGetMetaAudiencesQuery,
  useGetMetaAdsDashboardQuery,
  useGetMetaAdsSpendTrendQuery,
  useGetCampaignMonitoringQuery,
} = metaAdsApi;
