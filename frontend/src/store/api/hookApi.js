import { baseApi } from './baseApi';

export const hookApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getHooks: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/hooks`,
      providesTags: ['Hook'],
    }),
    createHook: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/hooks`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Hook'],
    }),
    updateHook: builder.mutation({
      query: ({ organizationId, hookId, text }) => ({
        url: `/organizations/${organizationId}/hooks/${hookId}`,
        method: 'PATCH',
        body: { text },
      }),
      invalidatesTags: ['Hook'],
    }),
    deleteHook: builder.mutation({
      query: ({ organizationId, hookId }) => ({
        url: `/organizations/${organizationId}/hooks/${hookId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Hook'],
    }),
    generateHooks: builder.mutation({
      query: ({ organizationId, topic, pillarName }) => ({
        url: `/organizations/${organizationId}/hooks/generate`,
        method: 'POST',
        body: { topic, pillarName },
      }),
    }),
    bulkCreateHooks: builder.mutation({
      query: ({ organizationId, hooks }) => ({
        url: `/organizations/${organizationId}/hooks/bulk-create`,
        method: 'POST',
        body: { hooks },
      }),
      invalidatesTags: ['Hook'],
    }),
  }),
});

export const {
  useGetHooksQuery,
  useCreateHookMutation,
  useUpdateHookMutation,
  useDeleteHookMutation,
  useGenerateHooksMutation,
  useBulkCreateHooksMutation,
} = hookApi;
