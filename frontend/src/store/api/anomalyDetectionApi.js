import { baseApi } from './baseApi';

export const anomalyDetectionApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAnomalies: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/anomalies`,
      providesTags: ['Anomaly'],
    }),
    detectAnomalies: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/anomalies/detect`,
        method: 'POST',
      }),
      invalidatesTags: ['Anomaly'],
    }),
    dismissAnomaly: builder.mutation({
      query: ({ organizationId, anomalyId }) => ({
        url: `/organizations/${organizationId}/anomalies/${anomalyId}/dismiss`,
        method: 'PATCH',
      }),
      invalidatesTags: ['Anomaly'],
    }),
    generateAnomalyRecommendation: builder.mutation({
      query: ({ organizationId, anomalyId }) => ({
        url: `/organizations/${organizationId}/anomalies/${anomalyId}/recommend`,
        method: 'POST',
      }),
      invalidatesTags: ['Anomaly'],
    }),
    generateMissingRecommendations: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/anomalies/generate-recommendations`,
        method: 'POST',
      }),
      invalidatesTags: ['Anomaly'],
    }),
  }),
});

export const {
  useGetAnomaliesQuery,
  useDetectAnomaliesMutation,
  useDismissAnomalyMutation,
  useGenerateAnomalyRecommendationMutation,
  useGenerateMissingRecommendationsMutation,
} = anomalyDetectionApi;
