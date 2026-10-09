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
    }),
    getConnectUrl: builder.mutation({
      query: (organizationId) => `/organizations/${organizationId}/social-accounts/connect-url`,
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
  useCaptureFollowerSnapshotsMutation,
  useGetConnectUrlMutation,
  usePauseSocialAccountMutation,
  useResumeSocialAccountMutation,
  useDisconnectSocialAccountMutation,
} = socialAccountApi;
