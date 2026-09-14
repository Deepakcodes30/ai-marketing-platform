import { baseApi } from './baseApi';

export const calendarEntryApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCalendarEntries: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/calendar-entries`,
      providesTags: ['CalendarEntry'],
    }),
    createCalendarEntry: builder.mutation({
      query: ({ organizationId, formData }) => ({
        url: `/organizations/${organizationId}/calendar-entries`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    updateCalendarEntry: builder.mutation({
      query: ({ organizationId, entryId, ...body }) => ({
        url: `/organizations/${organizationId}/calendar-entries/${entryId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    deleteCalendarEntry: builder.mutation({
      query: ({ organizationId, entryId }) => ({
        url: `/organizations/${organizationId}/calendar-entries/${entryId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    clearCalendarMonth: builder.mutation({
      query: ({ organizationId, from, to }) => ({
        url: `/organizations/${organizationId}/calendar-entries?from=${from}&to=${to}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    generateCalendarEntries: builder.mutation({
      query: ({ organizationId, startDate, days }) => ({
        url: `/organizations/${organizationId}/calendar-entries/generate`,
        method: 'POST',
        body: { startDate, days },
      }),
    }),
    bulkCreateCalendarEntries: builder.mutation({
      query: ({ organizationId, entries }) => ({
        url: `/organizations/${organizationId}/calendar-entries/bulk-create`,
        method: 'POST',
        body: { entries },
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    duplicateCalendarEntry: builder.mutation({
      query: ({ organizationId, entryId, scheduledDate }) => ({
        url: `/organizations/${organizationId}/calendar-entries/${entryId}/duplicate`,
        method: 'POST',
        body: scheduledDate ? { scheduledDate } : {},
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
    regenerateCalendarEntry: builder.mutation({
      query: ({ organizationId, entryId }) => ({
        url: `/organizations/${organizationId}/calendar-entries/${entryId}/regenerate`,
        method: 'POST',
      }),
      invalidatesTags: ['CalendarEntry'],
    }),
  }),
});

export const {
  useGetCalendarEntriesQuery,
  useCreateCalendarEntryMutation,
  useUpdateCalendarEntryMutation,
  useDeleteCalendarEntryMutation,
  useClearCalendarMonthMutation,
  useGenerateCalendarEntriesMutation,
  useBulkCreateCalendarEntriesMutation,
  useDuplicateCalendarEntryMutation,
  useRegenerateCalendarEntryMutation,
} = calendarEntryApi;
