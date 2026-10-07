import { baseApi } from './baseApi';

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
    }),
    refreshLearningLedger: builder.mutation({
      query: (organizationId) => ({ url: `/organizations/${organizationId}/learning/refresh`, method: 'POST' }),
      invalidatesTags: ['Learning'],
    }),
    // Judges launched Google AND Meta campaigns; only fails if both fail.
    assessCampaigns: builder.mutation({
      async queryFn(organizationId, _api, _extra, fetchWithBQ) {
        const url = `/organizations/${organizationId}/learning/assess`;
        const google = await fetchWithBQ({ url, method: 'POST', body: { platform: 'google' } });
        const meta = await fetchWithBQ({ url, method: 'POST', body: { platform: 'meta' } });
        if (google.error && meta.error) return { error: google.error };
        return { data: { google: google.data, meta: meta.data } };
      },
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
} = learningApi;
