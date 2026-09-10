import { baseApi } from './baseApi';

export const brandSetupApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBrandSetupStatus: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/brand-setup`,
      providesTags: ['BrandSetup'],
    }),
  }),
});

export const { useGetBrandSetupStatusQuery } = brandSetupApi;
