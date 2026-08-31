import { baseApi } from './baseApi';

export const inboxApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getInboxItems: builder.query({
      query: ({ organizationId, type, status, classification }) => {
        const params = new URLSearchParams();
        if (type) params.set('type', type);
        if (status) params.set('status', status);
        if (classification) params.set('classification', classification);
        const qs = params.toString();
        return `/organizations/${organizationId}/inbox${qs ? `?${qs}` : ''}`;
      },
      providesTags: ['InboxItem'],
    }),
    importInboxToLanguageIntel: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/inbox/import-to-language-intel`,
        method: 'POST',
      }),
    }),
    syncInboxNow: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/inbox/sync-now`,
        method: 'POST',
      }),
      invalidatesTags: ['InboxItem'],
    }),
    suggestReply: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/inbox/${itemId}/suggest-reply`,
        method: 'POST',
      }),
      invalidatesTags: ['InboxItem'],
    }),
    sendReply: builder.mutation({
      query: ({ organizationId, itemId, reply }) => ({
        url: `/organizations/${organizationId}/inbox/${itemId}/send-reply`,
        method: 'POST',
        body: { reply },
      }),
      invalidatesTags: ['InboxItem'],
    }),
    escalateInboxItem: builder.mutation({
      query: ({ organizationId, itemId }) => ({
        url: `/organizations/${organizationId}/inbox/${itemId}/escalate`,
        method: 'PATCH',
      }),
      invalidatesTags: ['InboxItem'],
    }),
    updateInboxItemStatus: builder.mutation({
      query: ({ organizationId, itemId, status }) => ({
        url: `/organizations/${organizationId}/inbox/${itemId}/status`,
        method: 'PATCH',
        body: { status },
      }),
      invalidatesTags: ['InboxItem'],
    }),
  }),
});

export const {
  useGetInboxItemsQuery,
  useSyncInboxNowMutation,
  useUpdateInboxItemStatusMutation,
  useSuggestReplyMutation,
  useSendReplyMutation,
  useEscalateInboxItemMutation,
  useImportInboxToLanguageIntelMutation,
} = inboxApi;
