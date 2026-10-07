import { baseApi } from './baseApi';

export const cmoApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCmoPlan: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/cmo/plan`,
      providesTags: ['CmoPlan'],
    }),
    refreshCmoPlan: builder.mutation({
      query: (organizationId) => ({ url: `/organizations/${organizationId}/cmo/plan/refresh`, method: 'POST' }),
      invalidatesTags: ['CmoPlan'],
    }),
    getCmoPlans: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/cmo/plans`,
      providesTags: ['CmoPlan'],
    }),
  }),
});

export const { useGetCmoPlanQuery, useRefreshCmoPlanMutation, useGetCmoPlansQuery } = cmoApi;
