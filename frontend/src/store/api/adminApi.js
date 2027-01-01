import { baseApi } from './baseApi';

// Every endpoint name starts with "admin": that is how baseApi knows to send the admin session with it (and nothing else).
export const adminApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    adminMe: builder.query({ query: () => '/admin/me', providesTags: ['AdminMe'] }),
    adminInvitationPreview: builder.query({ query: (token) => ({ url: '/admin/invitations/preview', method: 'POST', body: { token } }) }),
    adminAcceptInvitation: builder.mutation({ query: (token) => ({ url: '/admin/invitations/accept', method: 'POST', body: { token } }), invalidatesTags: ['AdminMe'] }),
    adminMfaSetup: builder.mutation({ query: (body) => ({ url: '/admin/mfa/setup', method: 'POST', body }) }),
    adminMfaEnable: builder.mutation({ query: (body) => ({ url: '/admin/mfa/enable', method: 'POST', body }) }),
    adminSignIn: builder.mutation({ query: (body) => ({ url: '/admin/session', method: 'POST', body }) }),
    adminSignOut: builder.mutation({ query: () => ({ url: '/admin/session', method: 'DELETE' }) }),
    adminMembers: builder.query({ query: () => '/admin/members', providesTags: ['AdminTeam'], keepUnusedDataFor: 0 }),
    adminInvite: builder.mutation({ query: (body) => ({ url: '/admin/invitations', method: 'POST', body }), invalidatesTags: ['AdminTeam', 'AdminAudit'] }),
    adminRevokeInvitation: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/invitations/${id}/revoke`, method: 'POST', body }), invalidatesTags: ['AdminTeam', 'AdminAudit'] }),
    adminUpdateMember: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/members/${id}`, method: 'PATCH', body }), invalidatesTags: ['AdminTeam', 'AdminAudit'] }),
    adminResetMfa: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/members/${id}/reset-mfa`, method: 'POST', body }), invalidatesTags: ['AdminTeam', 'AdminAudit'] }),
    adminPlans: builder.query({ query: () => '/admin/pricing/plans', providesTags: ['AdminPricing'], keepUnusedDataFor: 0 }),
    adminPlanHistory: builder.query({ query: (id) => `/admin/pricing/plans/${id}/history`, providesTags: ['AdminPricing'], keepUnusedDataFor: 0 }),
    adminPlanPreview: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/pricing/plans/${id}/preview`, method: 'POST', body }) }),
    adminPlanPublish: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/pricing/plans/${id}/publish`, method: 'POST', body }), invalidatesTags: ['AdminPricing', 'AdminAudit'] }),
    adminCancelPlanChange: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/pricing/versions/${id}/cancel`, method: 'POST', body }), invalidatesTags: ['AdminPricing', 'AdminAudit'] }),
    adminAuditLog: builder.query({ query: (before) => `/admin/audit-log?limit=50${before ? `&before=${before}` : ''}`, providesTags: ['AdminAudit'], keepUnusedDataFor: 0 }),
  }),
});

export const {
  useAdminMeQuery, useAdminInvitationPreviewQuery, useAdminAcceptInvitationMutation, useAdminMfaSetupMutation, useAdminMfaEnableMutation, useAdminSignInMutation,
  useAdminSignOutMutation, useAdminMembersQuery, useAdminInviteMutation, useAdminRevokeInvitationMutation, useAdminUpdateMemberMutation, useAdminResetMfaMutation, useAdminAuditLogQuery,
  useAdminPlansQuery, useAdminPlanHistoryQuery, useAdminPlanPreviewMutation, useAdminPlanPublishMutation, useAdminCancelPlanChangeMutation,
} = adminApi;
