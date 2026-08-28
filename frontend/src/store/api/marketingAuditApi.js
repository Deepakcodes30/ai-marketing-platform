import { baseApi } from './baseApi';

export const marketingAuditApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    generateMarketingAudit: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/marketing-audit/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['MarketingAudit'],
    }),
    getMarketingAudits: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/marketing-audit/reports`,
      providesTags: ['MarketingAudit'],
    }),
  }),
});

export const { useGenerateMarketingAuditMutation, useGetMarketingAuditsQuery } = marketingAuditApi;
