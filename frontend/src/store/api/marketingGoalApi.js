import { baseApi } from './baseApi';

export const marketingGoalApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMarketingGoals: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/marketing-goals`,
      providesTags: ['MarketingGoal'],
    }),
    getMarketingGoal: builder.query({
      query: ({ organizationId, goalId }) => `/organizations/${organizationId}/marketing-goals/${goalId}`,
      providesTags: (result, error, { goalId }) => [{ type: 'MarketingGoal', id: goalId }],
    }),
    createMarketingGoal: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/marketing-goals`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['MarketingGoal'],
    }),
    // Change a goal's status (active, paused, completed, archived) or its target value or dates.
    updateMarketingGoal: builder.mutation({
      query: ({ organizationId, goalId, ...body }) => ({
        url: `/organizations/${organizationId}/marketing-goals/${goalId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (result, error, { goalId }) => [{ type: 'MarketingGoal', id: goalId }, 'MarketingGoal'],
    }),
    deleteMarketingGoal: builder.mutation({
      query: ({ organizationId, goalId }) => ({
        url: `/organizations/${organizationId}/marketing-goals/${goalId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['MarketingGoal'],
    }),
    addGoalCheckin: builder.mutation({
      query: ({ organizationId, goalId, ...body }) => ({
        url: `/organizations/${organizationId}/marketing-goals/${goalId}/checkins`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (result, error, { goalId }) => [{ type: 'MarketingGoal', id: goalId }, 'MarketingGoal'],
    }),
    addAutoGoalCheckin: builder.mutation({
      query: ({ organizationId, goalId, periodDays }) => ({
        url: `/organizations/${organizationId}/marketing-goals/${goalId}/auto-checkin`,
        method: 'POST',
        body: { periodDays },
      }),
      invalidatesTags: (result, error, { goalId }) => [{ type: 'MarketingGoal', id: goalId }, 'MarketingGoal'],
    }),
  }),
});

export const {
  useGetMarketingGoalsQuery,
  useGetMarketingGoalQuery,
  useCreateMarketingGoalMutation,
  useUpdateMarketingGoalMutation,
  useDeleteMarketingGoalMutation,
  useAddGoalCheckinMutation,
  useAddAutoGoalCheckinMutation,
} = marketingGoalApi;
