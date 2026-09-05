import { baseApi } from './baseApi';

export const optimizationApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getOptimizationSettings: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/optimization/settings`,
      providesTags: ['OptimizationSetting'],
    }),
    updateOptimizationSetting: builder.mutation({
      query: ({ organizationId, actionType, approvalLevel }) => ({
        url: `/organizations/${organizationId}/optimization/settings/${actionType}`,
        method: 'PATCH',
        body: { approvalLevel },
      }),
      invalidatesTags: ['OptimizationSetting'],
    }),
    getOptimizationActions: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/optimization/actions`,
      providesTags: ['OptimizationAction'],
    }),
    approveOptimizationAction: builder.mutation({
      query: ({ organizationId, actionId }) => ({
        url: `/organizations/${organizationId}/optimization/actions/${actionId}/approve`,
        method: 'POST',
      }),
      invalidatesTags: ['OptimizationAction'],
    }),
    rejectOptimizationAction: builder.mutation({
      query: ({ organizationId, actionId }) => ({
        url: `/organizations/${organizationId}/optimization/actions/${actionId}/reject`,
        method: 'POST',
      }),
      invalidatesTags: ['OptimizationAction'],
    }),
  }),
});

export const {
  useGetOptimizationSettingsQuery,
  useUpdateOptimizationSettingMutation,
  useGetOptimizationActionsQuery,
  useApproveOptimizationActionMutation,
  useRejectOptimizationActionMutation,
} = optimizationApi;
