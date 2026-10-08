import { baseApi } from './baseApi';

export const contentDnaApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getContentDna: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-dna`,
      providesTags: ['ContentDna'],
    }),
    getContentDnaPosts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-dna/posts`,
      providesTags: ['ContentDna'],
    }),
    refreshContentDna: builder.mutation({
      query: ({ organizationId }) => ({ url: `/organizations/${organizationId}/content-dna/refresh`, method: 'POST' }),
      invalidatesTags: ['ContentDna', 'Learning'],
    }),
  }),
});

export const { useGetContentDnaQuery, useGetContentDnaPostsQuery, useRefreshContentDnaMutation } = contentDnaApi;
