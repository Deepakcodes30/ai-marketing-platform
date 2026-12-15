import { baseApi } from './baseApi';

export const socialAccountApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSocialAccounts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/social-accounts`,
      providesTags: ['SocialAccount'],
    }),
    captureFollowerSnapshots: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/social-accounts/capture-snapshots`,
        method: 'POST',
      }),
      // the account cards and the growth numbers read the snapshots just saved
      invalidatesTags: ['SocialAccount', 'HomeSummary'],
    }),
    // The ways to connect (Facebook Pages, Instagram directly, later TikTok, LinkedIn ...), and whether the server has the keys for each.
    getSocialProviders: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/social-accounts/providers`,
    }),
    // Takes { organizationId, provider } (provider defaults to 'meta'); a bare organizationId still works.
    getConnectUrl: builder.mutation({
      query: (arg) => {
        const { organizationId, provider } = typeof arg === 'object' && arg !== null ? arg : { organizationId: arg };
        return `/organizations/${organizationId}/social-accounts/connect-url?provider=${encodeURIComponent(provider || 'meta')}`;
      },
    }),
    pauseSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}/pause`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialAccount', 'HomeSummary', 'BrandSetup'],
    }),
    resumeSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}/resume`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialAccount', 'HomeSummary', 'BrandSetup'],
    }),
    disconnectSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['SocialAccount', 'HomeSummary', 'BrandSetup'],
    }),
  }),
});

export const {
  useGetSocialAccountsQuery,
  useGetSocialProvidersQuery,
  useCaptureFollowerSnapshotsMutation,
  useGetConnectUrlMutation,
  usePauseSocialAccountMutation,
  useResumeSocialAccountMutation,
  useDisconnectSocialAccountMutation,
} = socialAccountApi;
