import { baseApi } from './baseApi';

// Credits: what a workspace can still spend, what it spent it on, and what each action costs. Reading is open to every member.
export const creditsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCredits: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/credits`,
      providesTags: ['Credits'],
    }),
    getCreditTransactions: builder.query({
      query: ({ organizationId, limit = 50, before }) => ({ url: `/organizations/${organizationId}/credits/transactions`, params: { limit, ...(before ? { before } : {}) } }),
      providesTags: ['Credits'],
    }),
    getCreditPrices: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/credits/prices`,
    }),
  }),
});

export const { useGetCreditsQuery, useGetCreditTransactionsQuery, useGetCreditPricesQuery } = creditsApi;
