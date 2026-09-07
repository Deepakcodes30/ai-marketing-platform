import { baseApi } from './baseApi';

export const googleCampaignPlannerApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getGoogleCampaignPlans: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/google-campaign-plans`,
      providesTags: ['GoogleCampaignPlan'],
    }),
    generateGoogleCampaignPlan: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/google-campaign-plans/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['GoogleCampaignPlan'],
    }),
    deleteGoogleCampaignPlan: builder.mutation({
      query: ({ organizationId, planId }) => ({
        url: `/organizations/${organizationId}/google-campaign-plans/${planId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['GoogleCampaignPlan'],
    }),
  }),
});

export const {
  useGetGoogleCampaignPlansQuery,
  useGenerateGoogleCampaignPlanMutation,
  useDeleteGoogleCampaignPlanMutation,
} = googleCampaignPlannerApi;
