import { baseApi } from './baseApi';

export const userApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMe: builder.query({
      query: () => '/users/me',
      providesTags: ['User'],
    }),
    updateProfile: builder.mutation({
      query: (body) => ({ url: '/users/me', method: 'PATCH', body }),
      invalidatesTags: ['User'],
    }),
    changePassword: builder.mutation({
      query: (body) => ({ url: '/users/me/password', method: 'PATCH', body }),
    }),
    setActiveOrganization: builder.mutation({
      query: (body) => ({ url: '/users/me/active-organization', method: 'PATCH', body }),
      invalidatesTags: ['User'],
    }),
  }),
});

export const {
  useGetMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
  useSetActiveOrganizationMutation,
} = userApi;
