import { baseApi } from './baseApi';

export const brandProfileApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBrandProfileOptions: builder.query({
      query: () => '/brand-profile/options',
    }),
    getBrandProfile: builder.query({
      query: (organizationId) => `/brand-profile/${organizationId}`,
      providesTags: (result, error, organizationId) => [{ type: 'BrandProfile', id: organizationId }],
    }),
    updateBrandProfile: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/brand-profile/${organizationId}`,
        method: 'PUT',
        body,
      }),
      // the website is one setting shared with Business details, so that is refreshed too
      invalidatesTags: (result, error, { organizationId }) => [{ type: 'BrandProfile', id: organizationId }, 'Organization', 'HomeSummary', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    uploadBrandLogo: builder.mutation({
      query: ({ organizationId, formData }) => ({
        url: `/brand-profile/${organizationId}/logo`,
        method: 'POST',
        body: formData, // fetchBaseQuery passes FormData through untouched
      }),
      invalidatesTags: (result, error, { organizationId }) => [{ type: 'BrandProfile', id: organizationId }, 'HomeSummary', 'BrandSetup', 'BusinessBrainVersions'],
    }),
  }),
});

export const {
  useGetBrandProfileOptionsQuery,
  useGetBrandProfileQuery,
  useUpdateBrandProfileMutation,
  useUploadBrandLogoMutation,
} = brandProfileApi;
