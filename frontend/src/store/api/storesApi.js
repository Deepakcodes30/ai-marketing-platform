import { baseApi } from './baseApi';

// The online stores a business has connected (Shopify first) and the purchases they report to Meta.
export const storesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getStores: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/stores`,
      providesTags: ['Stores'],
    }),
    // A GET that returns where to send the browser; a mutation so it runs only when the person clicks.
    getStoreConnectUrl: builder.mutation({
      query: ({ organizationId, provider, shop }) => `/organizations/${organizationId}/stores/connect-url?provider=${encodeURIComponent(provider)}&shop=${encodeURIComponent(shop)}`,
    }),
    setStoreSending: builder.mutation({
      query: ({ organizationId, connectionId, sendToMeta }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/sending`, method: 'PATCH', body: { sendToMeta } }),
      invalidatesTags: ['Stores'],
    }),
    disconnectStore: builder.mutation({
      query: ({ organizationId, connectionId }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}`, method: 'DELETE' }),
      invalidatesTags: ['Stores'],
    }),
  }),
});

export const { useGetStoresQuery, useGetStoreConnectUrlMutation, useSetStoreSendingMutation, useDisconnectStoreMutation } = storesApi;
