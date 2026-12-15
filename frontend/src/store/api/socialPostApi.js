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
      // With the person's own files (or an existing creative/carousel/video) it is sent as a form; otherwise as before
      query: ({ organizationId, captionId, socialAccountId, scheduledAt, files, sourceType, sourceId }) => {
        const url = `/organizations/${organizationId}/social-posts/from-caption/${captionId}`;
        if ((files && files.length) || sourceId) {
          const body = new FormData();
          body.append('socialAccountId', String(socialAccountId));
          if (scheduledAt) body.append('scheduledAt', scheduledAt);
          if (sourceId) { body.append('sourceType', sourceType); body.append('sourceId', String(sourceId)); } else files.forEach((f) => body.append('media', f));
          return { url, method: 'POST', body };
        }
        return { url, method: 'POST', body: { socialAccountId, scheduledAt } };
      },
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    // A finished picture, carousel or video posted to the chosen accounts now (no scheduledAt) or at a time: one request makes, approves and publishes or schedules. The answer is one result per account.
    publishFromSource: builder.mutation({
      query: ({ organizationId, body }) => ({ url: `/organizations/${organizationId}/social-posts/publish-source`, method: 'POST', body }),
      invalidatesTags: ['SocialPost', 'HomeSummary'],
    }),
    // A planned calendar entry becomes a draft post: its text comes from the plan, its picture from the entry or the person's own upload
    createSocialPostFromCalendar: builder.mutation({
      query: ({ organizationId, entryId, socialAccountId, scheduledAt, files }) => {
        const body = new FormData();
        body.append('socialAccountId', String(socialAccountId));
        if (scheduledAt) body.append('scheduledAt', scheduledAt);
        (files || []).forEach((f) => body.append('media', f));
        return { url: `/organizations/${organizationId}/social-posts/from-calendar/${entryId}`, method: 'POST', body };
      },
      invalidatesTags: ['SocialPost', 'CalendarEntry', 'HomeSummary'],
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
    // The person's answer when the platform could not say whether a post went out: 'published' or 'not_published'.
    resolveSocialPostPublish: builder.mutation({
      query: ({ organizationId, postId, outcome }) => ({
        url: `/organizations/${organizationId}/social-posts/${postId}/resolve-publish`,
        method: 'POST',
        body: { outcome },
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
  useCreateSocialPostFromCalendarMutation,
  usePublishFromSourceMutation,
  useUpdateSocialPostMutation,
  useApproveSocialPostMutation,
  useRejectSocialPostMutation,
  usePublishSocialPostNowMutation,
  useResolveSocialPostPublishMutation,
  useDeleteSocialPostMutation,
} = socialPostApi;
