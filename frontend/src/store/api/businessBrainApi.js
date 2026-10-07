import { baseApi } from './baseApi';

export const businessBrainApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBusinessContext: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/business-brain/context`,
    }),
    getBusinessBrainAnswers: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/business-brain/answers`,
      providesTags: ['BusinessBrainAnswers'],
    }),
    generateStandardAnswer: builder.mutation({
      query: ({ organizationId, questionKey }) => ({
        url: `/organizations/${organizationId}/business-brain/answers/${questionKey}/generate`,
        method: 'POST',
      }),
      invalidatesTags: ['BusinessBrainAnswers'],
    }),
    // Business Brain v1/v2/v3: a new version is saved only when what the AI would be told about the business has changed.
    getBusinessBrainVersions: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/business-brain/versions`,
      providesTags: ['BusinessBrainVersions'],
    }),
    getBusinessBrainVersion: builder.query({
      query: ({ organizationId, version }) => `/organizations/${organizationId}/business-brain/versions/${version}`,
    }),
    compareBusinessBrainVersions: builder.query({
      query: ({ organizationId, from, to }) => `/organizations/${organizationId}/business-brain/versions/compare?from=${from}&to=${to}`,
    }),
    askBusinessBrain: builder.mutation({
      query: ({ organizationId, question }) => ({
        url: `/organizations/${organizationId}/business-brain/ask`,
        method: 'POST',
        body: { question },
      }),
    }),
  }),
});

export const {
  useGetBusinessContextQuery,
  useGetBusinessBrainAnswersQuery,
  useGenerateStandardAnswerMutation,
  useGetBusinessBrainVersionsQuery,
  useGetBusinessBrainVersionQuery,
  useCompareBusinessBrainVersionsQuery,
  useAskBusinessBrainMutation,
} = businessBrainApi;
