import { baseApi } from './baseApi';

// The online stores a business has connected (Shopify first) and the purchases they report to Meta.
export const storesApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getStores: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/stores`,
      providesTags: ['Stores'],
    }),
    // Requests a store platform passed on from shoppers or the merchant (see their data / erase it / erase the shop). Owner only.
    getStorePrivacyRequests: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/stores/privacy-requests`,
      providesTags: ['Stores'],
    }),
    // The data held about a shopper, to save as a file. A mutation (it runs only on a click, and downloading completes the request).
    downloadStorePrivacyData: builder.mutation({
      query: ({ organizationId, requestId }) => ({ url: `/organizations/${organizationId}/stores/privacy-requests/${requestId}/data`, method: 'GET' }),
      invalidatesTags: ['Stores'],
    }),
    // A GET that returns where to send the browser; a mutation so it runs only when the person clicks.
    getStoreConnectUrl: builder.mutation({
      query: ({ organizationId, provider, shop }) => `/organizations/${organizationId}/stores/connect-url?provider=${encodeURIComponent(provider)}&shop=${encodeURIComponent(shop)}`,
    }),
    setStoreSending: builder.mutation({
      query: ({ organizationId, connectionId, sendToMeta, confirmed }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/sending`, method: 'PATCH', body: confirmed ? { sendToMeta, confirmed: true } : { sendToMeta } }),
      invalidatesTags: ['Stores'],
    }),
    setStoreGoogleSending: builder.mutation({
      query: ({ organizationId, connectionId, sendToGoogle, confirmed }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/google-sending`, method: 'PATCH', body: confirmed ? { sendToGoogle, confirmed: true } : { sendToGoogle } }),
      invalidatesTags: ['Stores'],
    }),
    // Which Meta ad account and Pixel this store's purchases go to (one explicit choice per store).
    setupStoreMeta: builder.mutation({
      query: ({ organizationId, connectionId, adAccountId, pixelId }) => ({ url: `/organizations/${organizationId}/stores/${connectionId}/meta-setup`, method: 'POST', body: { adAccountId, pixelId } }),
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

export const { useGetStorePrivacyRequestsQuery, useDownloadStorePrivacyDataMutation, useGetStoresQuery, useGetStoreConnectUrlMutation, useSetStoreSendingMutation, useSetStoreGoogleSendingMutation, useSetupStoreMetaMutation, useSetupStoreGoogleMutation, useDisconnectStoreMutation } = storesApi;
