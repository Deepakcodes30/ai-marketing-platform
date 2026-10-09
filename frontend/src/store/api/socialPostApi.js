import { baseApi } from './baseApi';

export const socialPostApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSocialPosts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/social-posts`,
      providesTags: ['SocialPost'],
    }),
    createSocialPost: builder.mutation({
      query: ({ organizationId, formData }) => ({
        url: `/organizations/${organizationId}/social-posts`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    createSocialPostFromCaption: builder.mutation({
      query: ({ organizationId, captionId, socialAccountId, scheduledAt }) => ({
        url: `/organizations/${organizationId}/social-posts/from-caption/${captionId}`,
        method: 'POST',
        body: { socialAccountId, scheduledAt },
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    updateSocialPost: builder.mutation({
      query: ({ organizationId, postId, formData }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}`,
        method: 'PATCH',
        body: formData,
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    approveSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/approve`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    rejectSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/reject`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    publishSocialPostNow: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/publish-now`,
        method: 'POST',
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    deleteSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
  }),
});

export const {
  useGetSocialPostsQuery,
  useCreateSocialPostMutation,
  useCreateSocialPostFromCaptionMutation,
  useUpdateSocialPostMutation,
  useApproveSocialPostMutation,
  useRejectSocialPostMutation,
  usePublishSocialPostNowMutation,
  useDeleteSocialPostMutation,
} = socialPostApi;
