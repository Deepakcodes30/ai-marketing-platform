import { baseApi } from './baseApi';

export const contentMemoryApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getExternalPosts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/content-memory/external-posts`,
      providesTags: ['ExternalPost'],
    }),
    importExternalPosts: builder.mutation({
      query: ({ organizationId, posts }) => ({
        url: `/organizations/${organizationId}/content-memory/external-posts`,
        method: 'POST',
        body: { posts },
      }),
      invalidatesTags: ['ExternalPost'],
    }),
    syncExternalPosts: builder.mutation({
      query: ({ organizationId }) => ({ url: `/organizations/${organizationId}/content-memory/sync`, method: 'POST' }),
      invalidatesTags: ['ExternalPost'],
    }),
    deleteExternalPost: builder.mutation({
      query: ({ organizationId, postId }) => ({ url: `/organizations/${organizationId}/content-memory/external-posts/${postId}`, method: 'DELETE' }),
      invalidatesTags: ['ExternalPost'],
    }),
  }),
});

export const { useGetExternalPostsQuery, useImportExternalPostsMutation, useSyncExternalPostsMutation, useDeleteExternalPostMutation } = contentMemoryApi;
