import { baseApi } from './baseApi';

export const contentBatchApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    generateContentBatch: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/content-batches`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    retryBatchItem: builder.mutation({
      query: ({ organizationId, itemId }) => ({ url: `/organizations/${organizationId}/content-batch-items/${itemId}/retry`, method: 'POST' }),
      invalidatesTags: ['ContentBatch'],
    }),
    getContentBatches: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-batches`,
      providesTags: ['ContentBatch'],
    }),
    getContentBatch: builder.query({
      query: ({ organizationId, batchId }) => `/organizations/${organizationId}/content-batches/${batchId}`,
      providesTags: ['ContentBatch'],
    }),
    regenerateBatchItemHook: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-hook`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    regenerateBatchItemCaptions: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-captions`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    regenerateBatchItemCreative: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-creative`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    regenerateBatchItemVideo: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-video`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    regenerateBatchItemCarousel: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-carousel`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    switchBatchItemContentType: builder.mutation({
      query: ({ organizationId, itemId, ...body }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/switch-type`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    regenerateBatchItemAudio: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/regenerate-audio`,
        method: 'POST',
      }),
      invalidatesTags: ['ContentBatch'],
    }),
    pauseContentBatch: builder.mutation({
      query: ({ organizationId, batchId }) => ({ url: `/organizations/${organizationId}/content-batches/${batchId}/pause`, method: 'POST' }),
      invalidatesTags: ['ContentBatch'],
    }),
    resumeContentBatch: builder.mutation({
      query: ({ organizationId, batchId }) => ({ url: `/organizations/${organizationId}/content-batches/${batchId}/resume`, method: 'POST' }),
      invalidatesTags: ['ContentBatch'],
    }),
    // removes the batch, its posts that are not scheduled, and the planned days made for them (what is scheduled stays)
    deleteContentBatch: builder.mutation({
      query: ({ organizationId, batchId }) => ({ url: `/organizations/${organizationId}/content-batches/${batchId}`, method: 'DELETE' }),
      invalidatesTags: ['ContentBatch', 'CalendarEntry', 'HomeSummary'],
    }),
    // posts the batches have made that wait for a person (Content > Drafts)
    getReadyBatchItems: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-batch-items/ready`,
      providesTags: ['ContentBatch'],
    }),
    approveBatchItem: builder.mutation({
      query: ({ organizationId, itemId, ...body }) => ({
        url: `/organizations/${organizationId}/content-batch-items/${itemId}/approve`,
        method: 'POST',
        body,
      }),
      // the posts it made appear in Drafts/Scheduled and on the Calendar, and Home counts change
      invalidatesTags: ['ContentBatch', 'SocialPost', 'CalendarEntry', 'HomeSummary'],
    }),
    autoScheduleContentBatch: builder.mutation({
      query: ({ organizationId, batchId, ...body }) => ({
        url: `/organizations/${organizationId}/content-batches/${batchId}/auto-schedule`,
        method: 'POST',
        body,
      }),
      // the posts it made appear in Drafts/Scheduled and on the Calendar, and Home counts change
      invalidatesTags: ['ContentBatch', 'SocialPost', 'CalendarEntry', 'HomeSummary'],
    }),
  }),
});

export const {
  useGenerateContentBatchMutation,
  useRetryBatchItemMutation,
  useGetContentBatchesQuery,
  usePauseContentBatchMutation,
  useResumeContentBatchMutation,
  useDeleteContentBatchMutation,
  useGetReadyBatchItemsQuery,
  useGetContentBatchQuery,
  useRegenerateBatchItemHookMutation,
  useRegenerateBatchItemCaptionsMutation,
  useRegenerateBatchItemCreativeMutation,
  useRegenerateBatchItemVideoMutation,
  useRegenerateBatchItemCarouselMutation,
  useSwitchBatchItemContentTypeMutation,
  useRegenerateBatchItemAudioMutation,
  useApproveBatchItemMutation,
  useAutoScheduleContentBatchMutation,
} = contentBatchApi;
