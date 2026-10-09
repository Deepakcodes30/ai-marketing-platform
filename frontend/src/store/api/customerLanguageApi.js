import { baseApi } from './baseApi';

export const customerLanguageApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCustomerLanguageEntries: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/customer-language/entries`,
      providesTags: ['CustomerLanguageEntry'],
    }),
    createCustomerLanguageEntry: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/customer-language/entries`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CustomerLanguageEntry', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    bulkCreateCustomerLanguageEntries: builder.mutation({
      query: ({ organizationId, sourceType, contents }) => ({
        url: `/organizations/${organizationId}/customer-language/entries/bulk`,
        method: 'POST',
        body: { sourceType, contents },
      }),
      invalidatesTags: ['CustomerLanguageEntry', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    deleteCustomerLanguageEntry: builder.mutation({
      query: ({ organizationId, entryId }) => ({
        url: `/organizations/${organizationId}/customer-language/entries/${entryId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['CustomerLanguageEntry', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    analyzeCustomerLanguage: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/customer-language/analyze`,
        method: 'POST',
      }),
      invalidatesTags: ['CustomerLanguageReport'],
    }),
    getCustomerLanguageReports: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/customer-language/reports`,
      providesTags: ['CustomerLanguageReport'],
    }),
  }),
});

export const {
  useGetCustomerLanguageEntriesQuery,
  useCreateCustomerLanguageEntryMutation,
  useBulkCreateCustomerLanguageEntriesMutation,
  useDeleteCustomerLanguageEntryMutation,
  useAnalyzeCustomerLanguageMutation,
  useGetCustomerLanguageReportsQuery,
} = customerLanguageApi;
