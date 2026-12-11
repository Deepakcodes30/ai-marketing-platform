import { baseApi } from './baseApi';

// The Content Opportunity Engine: ideas for what is worth saying next, each resting on facts from the business. Used as an optional first step in Create content.
export const contentOpportunityApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getContentOpportunities: builder.query({
      query: ({ organizationId, status } = {}) => ({ url: `/organizations/${organizationId}/content-opportunities`, params: status ? { status } : undefined }),
      providesTags: ['ContentOpportunity'],
    }),
    generateContentOpportunities: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/content-opportunities/generate`, method: 'POST', body }),
      invalidatesTags: ['ContentOpportunity', 'Credits'],
    }),
    updateContentOpportunityStatus: builder.mutation({
      query: ({ organizationId, opportunityId, status }) => ({ url: `/organizations/${organizationId}/content-opportunities/${opportunityId}/status`, method: 'PATCH', body: { status } }),
      invalidatesTags: ['ContentOpportunity'],
    }),
    deleteContentOpportunity: builder.mutation({
      query: ({ organizationId, opportunityId }) => ({ url: `/organizations/${organizationId}/content-opportunities/${opportunityId}`, method: 'DELETE' }),
      invalidatesTags: ['ContentOpportunity'],
    }),
  }),
});

export const { useGetContentOpportunitiesQuery, useGenerateContentOpportunitiesMutation, useUpdateContentOpportunityStatusMutation, useDeleteContentOpportunityMutation } = contentOpportunityApi;
