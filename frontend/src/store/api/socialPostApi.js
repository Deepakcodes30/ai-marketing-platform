import { baseApi } from './baseApi';

export const socialPostApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSocialPosts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/social-posts`,
      providesTags: ['SocialPost'],
    }),
    createSocialPost: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/social-posts`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['SocialPost'],
    }),
    updateSocialPost: builder.mutation({
      query: ({ organizationId, postId, ...body }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['SocialPost'],
    }),
    approveSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/approve`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialPost'],
    }),
    rejectSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/reject`,
        method: 'PATCH',
      }),
      invalidatesTags: ['SocialPost'],
    }),
    publishSocialPostNow: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/publish-now`,
        method: 'POST',
      }),
      invalidatesTags: ['SocialPost'],
    }),
    deleteSocialPost: builder.mutation({
      query: ({ organizationId, postId }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['SocialPost'],
    }),
  }),
});

export const {
  useGetSocialPostsQuery,
  useCreateSocialPostMutation,
  useUpdateSocialPostMutation,
  useApproveSocialPostMutation,
  useRejectSocialPostMutation,
  usePublishSocialPostNowMutation,
  useDeleteSocialPostMutation,
} = socialPostApi;
