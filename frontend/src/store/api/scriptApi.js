import { baseApi } from './baseApi';

export const scriptApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getScripts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/scripts`,
      providesTags: ['Script'],
    }),
    createScript: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/scripts`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Script'],
    }),
    updateScript: builder.mutation({
      query: ({ organizationId, scriptId, ...body }) => ({ url: `/organizations/${organizationId}/scripts/${scriptId}`, method: 'PATCH', body }),
      invalidatesTags: ['Script'],
    }),
    deleteScript: builder.mutation({
      query: ({ organizationId, scriptId }) => ({
        url: `/organizations/${organizationId}/scripts/${scriptId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Script'],
    }),
    generateScript: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/scripts/generate`,
        method: 'POST',
        body,
      }),
    }),
  }),
});

export const {
  useGetScriptsQuery,
  useCreateScriptMutation,
  useUpdateScriptMutation,
  useDeleteScriptMutation,
  useGenerateScriptMutation,
} = scriptApi;
