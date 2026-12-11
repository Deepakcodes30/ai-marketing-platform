import { baseApi } from './baseApi';

// The people in a business (Settings > Workspace > Team) and the link a person opens to join one.
export const teamApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMembers: builder.query({ query: (organizationId) => `/organizations/${organizationId}/members`, providesTags: ['Team'] }),
    getInvitations: builder.query({ query: (organizationId) => `/organizations/${organizationId}/invitations`, providesTags: ['Team'] }),
    inviteMember: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/invitations`, method: 'POST', body }),
      invalidatesTags: ['Team'],
    }),
    resendInvitation: builder.mutation({
      query: ({ organizationId, invitationId }) => ({ url: `/organizations/${organizationId}/invitations/${invitationId}/resend`, method: 'POST' }),
      invalidatesTags: ['Team'],
    }),
    revokeInvitation: builder.mutation({
      query: ({ organizationId, invitationId }) => ({ url: `/organizations/${organizationId}/invitations/${invitationId}`, method: 'DELETE' }),
      invalidatesTags: ['Team'],
    }),
    changeMemberRole: builder.mutation({
      query: ({ organizationId, userId, role }) => ({ url: `/organizations/${organizationId}/members/${userId}`, method: 'PATCH', body: { role } }),
      invalidatesTags: ['Team'],
    }),
    removeMember: builder.mutation({
      query: ({ organizationId, userId }) => ({ url: `/organizations/${organizationId}/members/${userId}`, method: 'DELETE' }),
      invalidatesTags: ['Team', 'Organization'],
    }),
    getInvitationPreview: builder.query({ query: (token) => `/invitations/preview?token=${encodeURIComponent(token)}` }),
    acceptInvitation: builder.mutation({
      query: (token) => ({ url: '/invitations/accept', method: 'POST', body: { token } }),
      invalidatesTags: ['Organization', 'Team'],
    }),
  }),
});

export const {
  useGetMembersQuery, useGetInvitationsQuery, useInviteMemberMutation, useResendInvitationMutation, useRevokeInvitationMutation,
  useChangeMemberRoleMutation, useRemoveMemberMutation, useGetInvitationPreviewQuery, useAcceptInvitationMutation,
} = teamApi;
