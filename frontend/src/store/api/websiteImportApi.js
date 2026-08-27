import { baseApi } from './baseApi';

export const websiteImportApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    createWebsiteImport: builder.mutation({
      query: ({ organizationId, websiteUrl }) => ({
        url: `/organizations/${organizationId}/website-imports`,
        method: 'POST',
        body: { websiteUrl },
      }),
    }),
    applyWebsiteImport: builder.mutation({
      query: ({ organizationId, importId, fields }) => ({
        url: `/organizations/${organizationId}/website-imports/${importId}/apply`,
        method: 'POST',
        body: { fields },
      }),
      invalidatesTags: (result, error, { organizationId }) => [{ type: 'BrandProfile', id: organizationId }],
    }),
  }),
});

export const { useCreateWebsiteImportMutation, useApplyWebsiteImportMutation } = websiteImportApi;
