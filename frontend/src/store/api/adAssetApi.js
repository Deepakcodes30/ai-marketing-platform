import { baseApi } from './baseApi';

// Whether each generated asset may be used in a paid ad, and a person's approve / reject decision. Re-read whenever an asset is made, revised or deleted
// (the Creative / Carousel / Video tags), because a new picture starts with no decision.
export const adAssetApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAdAssets: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/ad-assets`,
      providesTags: ['AdAsset', 'Creative', 'Carousel', 'Video'],
    }),
    setAdAssetApproval: builder.mutation({
      query: ({ organizationId, assetType, assetId, status }) => ({
        url: `/organizations/${organizationId}/ad-assets/${assetType}/${assetId}/approval`,
        method: 'PATCH',
        body: { status },
      }),
      // campaign pickers show each asset's standing too
      invalidatesTags: ['AdAsset', 'CampaignDraft'],
    }),
  }),
});

export const { useGetAdAssetsQuery, useSetAdAssetApprovalMutation } = adAssetApi;
