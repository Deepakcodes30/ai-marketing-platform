import { baseApi } from './baseApi';

export const videoApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getVideos: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/videos`,
      providesTags: ['Video'],
    }),
    generateVideo: builder.mutation({
      query: ({ organizationId, formData }) => ({
        url: `/organizations/${organizationId}/videos/generate`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['Video'],
    }),
    deleteVideo: builder.mutation({
      query: ({ organizationId, videoId }) => ({
        url: `/organizations/${organizationId}/videos/${videoId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Video'],
    }),
  }),
});

export const { useGetVideosQuery, useGenerateVideoMutation, useDeleteVideoMutation } = videoApi;
