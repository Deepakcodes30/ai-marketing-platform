import { baseApi } from './baseApi';

export const creativeTestingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    generateTestMatrix: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/creative-testing/generate-matrix`,
        method: 'POST',
        body,
      }),
    }),
    addSelectedTestVariations: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/creative-testing/add-selected`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CampaignDraft'],
    }),
  }),
});

export const { useGenerateTestMatrixMutation, useAddSelectedTestVariationsMutation } = creativeTestingApi;
