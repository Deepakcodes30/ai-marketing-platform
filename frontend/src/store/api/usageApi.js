import { baseApi } from './baseApi';

// Step 25: what is used. Recording is fire-and-forget; the summary is for owners and admins.
export const usageApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    recordUsage: builder.mutation({
      query: ({ organizationId, events }) => ({ url: `/organizations/${organizationId}/usage-events`, method: 'POST', body: { events }, keepalive: true }), // keepalive: still delivered when the tab is closing
    }),
    getUsageSummary: builder.query({
      query: ({ organizationId, days }) => `/organizations/${organizationId}/usage-summary?days=${days || 30}`,
    }),
  }),
});

export const { useGetUsageSummaryQuery } = usageApi;
