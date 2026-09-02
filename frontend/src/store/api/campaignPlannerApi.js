import { baseApi } from './baseApi';

export const campaignPlannerApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCampaignPlans: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/campaign-plans`,
      providesTags: ['CampaignPlan'],
    }),
    getCampaignPlan: builder.query({
      query: ({ organizationId, planId }) => `/organizations/${organizationId}/campaign-plans/${planId}`,
      providesTags: ['CampaignPlan'],
    }),
    generateCampaignPlan: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/campaign-plans/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CampaignPlan'],
    }),
    deleteCampaignPlan: builder.mutation({
      query: ({ organizationId, planId }) => ({
        url: `/organizations/${organizationId}/campaign-plans/${planId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['CampaignPlan'],
    }),
  }),
});

export const {
  useGetCampaignPlansQuery,
  useGetCampaignPlanQuery,
  useGenerateCampaignPlanMutation,
  useDeleteCampaignPlanMutation,
} = campaignPlannerApi;
