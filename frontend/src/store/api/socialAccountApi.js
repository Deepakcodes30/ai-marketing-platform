import { baseApi } from './baseApi';

export const socialAccountApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSocialAccounts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/social-accounts`,
      providesTags: ['SocialAccount'],
    }),
    getConnectUrl: builder.mutation({
      query: (organizationId) => `/organizations/${organizationId}/social-accounts/connect-url`,
    }),
    pauseSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}/pause`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialAccount'],
    }),
    resumeSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}/resume`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialAccount'],
    }),
    disconnectSocialAccount: builder.mutation({
      query: ({ organizationId, accountId }) => ({
        url: `/organizations/${organizationId}/social-accounts/${accountId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['SocialAccount'],
    }),
  }),
});

export const {
  useGetSocialAccountsQuery,
  useGetConnectUrlMutation,
  usePauseSocialAccountMutation,
  useResumeSocialAccountMutation,
  useDisconnectSocialAccountMutation,
} = socialAccountApi;
