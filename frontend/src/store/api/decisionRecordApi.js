import { baseApi } from './baseApi';

// "Why did the AI make this recommendation?" - the record saved with every generated campaign draft, for Meta and for Google.
export const decisionRecordApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMetaDecisionRecord: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/campaign-drafts/${draftId}/decision-record`,
      providesTags: ['CampaignDraft'],
    }),
    getGoogleDecisionRecord: builder.query({
      query: ({ organizationId, draftId }) => `/organizations/${organizationId}/google-campaign-drafts/${draftId}/decision-record`,
      providesTags: ['GoogleCampaignDraft'],
    }),
  }),
});

export const { useGetMetaDecisionRecordQuery, useGetGoogleDecisionRecordQuery } = decisionRecordApi;
