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
    // Credit Management. `path` is where the thing lives under /admin/credits: actions/<key>, packs/<id> or rules.
    adminCreditCatalog: builder.query({ query: () => '/admin/credits/catalog', providesTags: ['AdminCredits'], keepUnusedDataFor: 0 }),
    adminCreditHistory: builder.query({ query: (path) => `/admin/credits/${path}/history`, providesTags: ['AdminCredits'], keepUnusedDataFor: 0 }),
    adminCreditPreview: builder.mutation({ query: ({ path, ...body }) => ({ url: `/admin/credits/${path}/preview`, method: 'POST', body }) }),
    adminCreditPublish: builder.mutation({ query: ({ path, ...body }) => ({ url: `/admin/credits/${path}/publish`, method: 'POST', body }), invalidatesTags: ['AdminCredits', 'AdminAudit'] }),
    adminCreatePack: builder.mutation({ query: (body) => ({ url: '/admin/credits/packs', method: 'POST', body }), invalidatesTags: ['AdminCredits', 'AdminAudit'] }),
    adminCancelCreditChange: builder.mutation({ query: ({ kind, id, ...body }) => ({ url: `/admin/credits/versions/${kind}/${id}/cancel`, method: 'POST', body }), invalidatesTags: ['AdminCredits', 'AdminAudit'] }),
    adminBusinesses: builder.query({ query: (search) => ({ url: '/admin/credits/businesses', params: search ? { search } : {} }), providesTags: ['AdminCredits'], keepUnusedDataFor: 0 }),
    adminBusiness: builder.query({ query: (id) => `/admin/credits/businesses/${id}`, providesTags: ['AdminCredits'], keepUnusedDataFor: 0 }),
    adminAdjustCredits: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/credits/businesses/${id}/adjust`, method: 'POST', body }), invalidatesTags: ['AdminCredits', 'AdminAudit', 'Credits'] }),
    adminCreditCheck: builder.query({ query: () => '/admin/credits/check', keepUnusedDataFor: 0 }),
    adminAuditLog: builder.query({ query: (before) => `/admin/audit-log?limit=50${before ? `&before=${before}` : ''}`, providesTags: ['AdminAudit'], keepUnusedDataFor: 0 }),
  }),
});

export const {
  useAdminMeQuery, useAdminInvitationPreviewQuery, useAdminAcceptInvitationMutation, useAdminMfaSetupMutation, useAdminMfaEnableMutation, useAdminSignInMutation,
  useAdminSignOutMutation, useAdminMembersQuery, useAdminInviteMutation, useAdminRevokeInvitationMutation, useAdminUpdateMemberMutation, useAdminResetMfaMutation, useAdminAuditLogQuery,
  useAdminPlansQuery, useAdminPlanHistoryQuery, useAdminPlanPreviewMutation, useAdminPlanPublishMutation, useAdminCancelPlanChangeMutation,
  useAdminCreditCatalogQuery, useAdminCreditHistoryQuery, useAdminCreditPreviewMutation, useAdminCreditPublishMutation, useAdminCreatePackMutation,
  useAdminCancelCreditChangeMutation, useAdminBusinessesQuery, useAdminBusinessQuery, useAdminAdjustCreditsMutation, useAdminCreditCheckQuery,
} = adminApi;
