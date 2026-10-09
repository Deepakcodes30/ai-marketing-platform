import { baseApi } from './baseApi';

export const personaApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPersonas: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/personas`,
      providesTags: ['Persona'],
    }),
    getPersona: builder.query({
      query: ({ organizationId, personaId }) => `/organizations/${organizationId}/personas/${personaId}`,
      providesTags: (result, error, { personaId }) => [{ type: 'Persona', id: personaId }],
    }),
    createPersona: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/personas`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Persona', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    updatePersona: builder.mutation({
      query: ({ organizationId, personaId, ...body }) => ({
        url: `/organizations/${organizationId}/personas/${personaId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (result, error, { personaId }) => [{ type: 'Persona', id: personaId }, 'Persona', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    deletePersona: builder.mutation({
      query: ({ organizationId, personaId }) => ({
        url: `/organizations/${organizationId}/personas/${personaId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Persona', 'BrandSetup', 'BusinessBrainVersions'],
    }),
    generatePersonas: builder.mutation({
      query: (organizationId) => ({
        url: `/organizations/${organizationId}/personas/generate`,
        method: 'POST',
      }),
    }),
    bulkCreatePersonas: builder.mutation({
      query: ({ organizationId, personas }) => ({
        url: `/organizations/${organizationId}/personas/bulk-create`,
        method: 'POST',
        body: { personas },
      }),
      invalidatesTags: ['Persona', 'BrandSetup', 'BusinessBrainVersions'],
    }),
  }),
});

export const {
  useGetPersonasQuery,
  useGetPersonaQuery,
  useCreatePersonaMutation,
  useUpdatePersonaMutation,
  useDeletePersonaMutation,
  useGeneratePersonasMutation,
  useBulkCreatePersonasMutation,
} = personaApi;
