import { baseApi } from './baseApi';
import { platformOutcome, overallAssessment } from '../../utils/learning';

// The learning loop: what the business's real campaigns showed, what each new campaign was given, and whether it beat the ones before it.
export const learningApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getLearningScorecard: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/learning/scorecard`,
      providesTags: ['Learning'],
    }),
    getLearningLedger: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/learning/ledger`,
      providesTags: ['Learning'],
    }),
    getLearningApplications: builder.query({
      query: ({ organizationId, targetType, targetId }) => ({ url: `/organizations/${organizationId}/learning/applications`, params: { targetType, targetId } }),
      providesTags: ['Learning'],
    }),
    refreshLearningLedger: builder.mutation({
      query: (organizationId) => ({ url: `/organizations/${organizationId}/learning/refresh`, method: 'POST' }),
      invalidatesTags: ['Learning'],
    }),
    // Judges launched Google AND Meta campaigns, as two separate requests whose outcomes stay separate. The answer always carries `outcomes` for both
    // platforms (succeeded / partial / failed / none), so a success on one is never lost because the other failed, and a failure is never hidden by the other's
    // success. It is an error only when nothing succeeded and something failed; the error then still carries both outcomes. Scorecard and ledger refresh either way.
    assessCampaigns: builder.mutation({
      async queryFn(organizationId, _api, _extra, fetchWithBQ) {
        const url = `/organizations/${organizationId}/learning/assess`;
        const [google, meta] = await Promise.all([
          fetchWithBQ({ url, method: 'POST', body: { platform: 'google' } }),
          fetchWithBQ({ url, method: 'POST', body: { platform: 'meta' } }),
        ]);
        const outcomes = { google: platformOutcome('google', google), meta: platformOutcome('meta', meta) };
        const overall = overallAssessment(outcomes);
        if (overall.state === 'failed') return { error: { status: 'ASSESSMENT_FAILED', data: { message: overall.message, state: 'failed', outcomes } } };
        return { data: { google: google.data, meta: meta.data, outcomes, state: overall.state, message: overall.message } };
      },
      invalidatesTags: ['Learning'],
    }),
    // Re-writes the record of which learnings a campaign was given, when saving it failed the first time. Safe to repeat.
    retryLearningProvenance: builder.mutation({
      query: ({ organizationId, targetType, targetId }) => ({ url: `/organizations/${organizationId}/learning/provenance/retry`, method: 'POST', body: { targetType, targetId } }),
      invalidatesTags: ['Learning'],
    }),
  }),
});

export const {
  useGetLearningScorecardQuery,
  useGetLearningLedgerQuery,
  useGetLearningApplicationsQuery,
  useRefreshLearningLedgerMutation,
  useAssessCampaignsMutation,
  useRetryLearningProvenanceMutation,
} = learningApi;
