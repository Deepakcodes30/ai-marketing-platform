import { baseApi } from './baseApi';

export const experimentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getExperiments: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/experiments`,
      providesTags: ['Experiment'],
    }),
    getExperimentSuggestions: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/experiments/suggestions`,
      providesTags: ['Experiment', 'Learning'],
    }),
    createExperiment: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/organizations/${organizationId}/experiments`, method: 'POST', body }),
      invalidatesTags: ['Experiment'],
    }),
    startExperiment: builder.mutation({
      query: ({ organizationId, experimentId }) => ({ url: `/organizations/${organizationId}/experiments/${experimentId}/start`, method: 'POST' }),
      invalidatesTags: ['Experiment'],
    }),
    stopExperiment: builder.mutation({
      query: ({ organizationId, experimentId }) => ({ url: `/organizations/${organizationId}/experiments/${experimentId}/stop`, method: 'POST' }),
      invalidatesTags: ['Experiment'],
    }),
    evaluateExperiment: builder.mutation({
      query: ({ organizationId, experimentId }) => ({ url: `/organizations/${organizationId}/experiments/${experimentId}/evaluate`, method: 'POST' }),
      invalidatesTags: ['Experiment', 'Learning'],
    }),
  }),
});

export const {
  useGetExperimentsQuery,
  useGetExperimentSuggestionsQuery,
  useCreateExperimentMutation,
  useStartExperimentMutation,
  useStopExperimentMutation,
  useEvaluateExperimentMutation,
} = experimentApi;
