import { baseApi } from './baseApi';

// Reads the plan an organization is on, from the existing GET /plans/:planId. Nothing is created or changed from here.
export const planApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPlan: builder.query({
      query: (planId) => `/plans/${planId}`,
    }),
  }),
});

export const { useGetPlanQuery } = planApi;
