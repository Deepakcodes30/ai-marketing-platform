import { baseApi } from './baseApi';

export const contentStrategyApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    generateContentStrategy: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/content-strategy/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentStrategy'],
    }),
    getContentStrategies: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-strategy`,
      providesTags: ['ContentStrategy'],
    }),
    deleteContentStrategy: builder.mutation({
      query: ({ organizationId, strategyId }) => ({
        url: `/organizations/${organizationId}/content-strategy/${strategyId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['ContentStrategy'],
    }),
  }),
});

export const {
  useGenerateContentStrategyMutation,
  useGetContentStrategiesQuery,
  useDeleteContentStrategyMutation,
} = contentStrategyApi;
