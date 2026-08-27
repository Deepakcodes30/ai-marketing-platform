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
  useAskBusinessBrainMutation,
} = businessBrainApi;
