import { baseApi } from './baseApi';

const filled = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));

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
    // AI Provider & Cost
    adminCostOverview: builder.query({ query: (month) => ({ url: '/admin/providers/overview', params: month ? { month } : {} }), providesTags: ['AdminCosts'], keepUnusedDataFor: 0 }),
    adminCostActions: builder.query({ query: (month) => ({ url: '/admin/providers/actions', params: month ? { month } : {} }), providesTags: ['AdminCosts'], keepUnusedDataFor: 0 }),
    adminProviderPrices: builder.query({ query: () => '/admin/providers/prices', providesTags: ['AdminCosts'], keepUnusedDataFor: 0 }),
    adminPublishProviderPrice: builder.mutation({ query: ({ kind, ...body }) => ({ url: `/admin/providers/${kind === 'fx' ? 'fx' : 'rates'}`, method: 'POST', body }), invalidatesTags: ['AdminCosts', 'AdminAudit'] }),
    adminWithdrawProviderPrice: builder.mutation({ query: ({ kind, id, ...body }) => ({ url: `/admin/providers/versions/${kind}/${id}/withdraw`, method: 'POST', body }), invalidatesTags: ['AdminCosts', 'AdminAudit'] }),
    adminRecalculatePreview: builder.mutation({ query: (body) => ({ url: '/admin/providers/recalculate/preview', method: 'POST', body }) }),
    adminRecalculate: builder.mutation({ query: (body) => ({ url: '/admin/providers/recalculate', method: 'POST', body }), invalidatesTags: ['AdminCosts', 'AdminAudit'] }),
    adminInvoices: builder.query({ query: () => '/admin/providers/invoices', providesTags: ['AdminCosts'], keepUnusedDataFor: 0 }),
    adminAddInvoice: builder.mutation({ query: (body) => ({ url: '/admin/providers/invoices', method: 'POST', body }), invalidatesTags: ['AdminCosts', 'AdminAudit'] }),
    adminRemoveInvoice: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/providers/invoices/${id}/remove`, method: 'POST', body }), invalidatesTags: ['AdminCosts', 'AdminAudit'] }),
    // Users & Businesses. `kind` is users or businesses.
    adminCustomers: builder.query({ query: ({ kind, ...params }) => ({ url: `/admin/customers/${kind}`, params: filled(params) }), providesTags: ['AdminCustomers'], keepUnusedDataFor: 0 }),
    adminCustomer: builder.query({ query: ({ kind, id }) => `/admin/customers/${kind}/${id}`, providesTags: ['AdminCustomers'], keepUnusedDataFor: 0 }),
    adminSetStatus: builder.mutation({ query: ({ kind, id, to, ...body }) => ({ url: `/admin/customers/${kind}/${id}/${to}`, method: 'POST', body }), invalidatesTags: ['AdminCustomers', 'AdminAudit', 'Organization'] }),
    adminGiveFreeAccess: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/customers/businesses/${id}/free-access`, method: 'POST', body }), invalidatesTags: ['AdminCustomers', 'AdminCredits', 'AdminAudit'] }),
    adminEndFreeAccess: builder.mutation({ query: ({ id, ...body }) => ({ url: `/admin/customers/businesses/${id}/free-access/end`, method: 'POST', body }), invalidatesTags: ['AdminCustomers', 'AdminCredits', 'AdminAudit'] }),
    adminDashboard: builder.query({ query: () => '/admin/dashboard', keepUnusedDataFor: 0 }),
    adminChecks: builder.query({ query: () => '/admin/checks', providesTags: ['AdminChecks'], keepUnusedDataFor: 0 }),
    adminConfirmPrices: builder.mutation({ query: (body) => ({ url: '/admin/checks/confirm-prices', method: 'POST', body }), invalidatesTags: ['AdminChecks', 'AdminCredits', 'AdminAudit'] }),
    adminPayments: builder.query({ query: (params) => ({ url: '/admin/transactions/payments', params: filled(params) }), keepUnusedDataFor: 0 }),
    adminCreditMovements: builder.query({ query: (params) => ({ url: '/admin/transactions/credits', params: filled(params) }), keepUnusedDataFor: 0 }),
    adminAuditLog: builder.query({ query: (params) => ({ url: '/admin/audit-log', params: filled({ limit: 50, ...params }) }), providesTags: ['AdminAudit'], keepUnusedDataFor: 0 }),
  }),
});

export const {
  useAdminMeQuery, useAdminInvitationPreviewQuery, useAdminAcceptInvitationMutation, useAdminMfaSetupMutation, useAdminMfaEnableMutation, useAdminSignInMutation,
  useAdminSignOutMutation, useAdminMembersQuery, useAdminInviteMutation, useAdminRevokeInvitationMutation, useAdminUpdateMemberMutation, useAdminResetMfaMutation, useAdminAuditLogQuery,
  useAdminPlansQuery, useAdminPlanHistoryQuery, useAdminPlanPreviewMutation, useAdminPlanPublishMutation, useAdminCancelPlanChangeMutation,
  useAdminCreditCatalogQuery, useAdminCreditHistoryQuery, useAdminCreditPreviewMutation, useAdminCreditPublishMutation, useAdminCreatePackMutation,
  useAdminCancelCreditChangeMutation, useAdminBusinessesQuery, useAdminBusinessQuery, useAdminAdjustCreditsMutation, useAdminCreditCheckQuery,
  useAdminDashboardQuery, useAdminChecksQuery, useAdminConfirmPricesMutation,
  useAdminCustomersQuery, useAdminCustomerQuery, useAdminSetStatusMutation, useAdminGiveFreeAccessMutation, useAdminEndFreeAccessMutation, useAdminPaymentsQuery, useAdminCreditMovementsQuery,
  useAdminCostOverviewQuery, useAdminCostActionsQuery, useAdminProviderPricesQuery, useAdminPublishProviderPriceMutation, useAdminWithdrawProviderPriceMutation,
  useAdminRecalculatePreviewMutation, useAdminRecalculateMutation, useAdminInvoicesQuery, useAdminAddInvoiceMutation, useAdminRemoveInvoiceMutation,
} = adminApi;
