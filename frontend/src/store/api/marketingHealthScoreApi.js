import { baseApi } from './baseApi';

export const marketingHealthScoreApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getHealthScores: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/health-scores`,
      providesTags: ['HealthScore'],
    }),
    calculateHealthScore: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/health-scores/calculate`,
        method: 'POST',
      }),
      invalidatesTags: ['HealthScore'],
    }),
  }),
});

export const { useGetHealthScoresQuery, useCalculateHealthScoreMutation } = marketingHealthScoreApi;
