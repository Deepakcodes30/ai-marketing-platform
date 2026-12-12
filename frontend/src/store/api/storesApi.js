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
    setStoreGoogleSending: builder.mutation({
      query: ({ organizationId, connectionId, sendToGoogle }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/google-sending`, method: 'PATCH', body: { sendToGoogle } }),
      invalidatesTags: ['Stores'],
    }),
    // Finds or creates the Google Ads conversion action the store's sales go into (owner only).
    setupStoreGoogle: builder.mutation({
      query: ({ organizationId, connectionId, adAccountId, makePrimary }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/google-setup`, method: 'POST', body: { adAccountId: adAccountId || null, makePrimary: !!makePrimary } }),
      invalidatesTags: ['Stores'],
    }),
    disconnectStore: builder.mutation({
      query: ({ organizationId, connectionId }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}`, method: 'DELETE' }),
      invalidatesTags: ['Stores'],
    }),
  }),
});

export const { useGetStoresQuery, useGetStoreConnectUrlMutation, useSetStoreSendingMutation, useSetStoreGoogleSendingMutation, useSetupStoreGoogleMutation, useDisconnectStoreMutation } = storesApi;
