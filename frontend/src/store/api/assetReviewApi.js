import { baseApi } from './baseApi';

export const assetReviewApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getAssetReviews: builder.query({
      query: ({ organizationId, sourceType, sourceId }) => `/organizations/${organizationId}/asset-reviews?sourceType=${sourceType}&sourceId=${sourceId}`,
      transformResponse: (res) => res.data.assets,
      // a regenerated or revised picture is a new version, so creative / carousel changes refetch too
      providesTags: ['AssetReview', 'Creative', 'Carousel'],
    }),
    getHeldPosts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/asset-reviews/held-posts`,
      transformResponse: (res) => res.data.posts,
      providesTags: ['AssetReview', 'Creative', 'Carousel', 'SocialPost'],
    }),
    assetReviewAction: builder.mutation({
      query: ({ organizationId, versionId, action }) => ({ url: `/organizations/${organizationId}/asset-reviews/${versionId}/${action}`, method: 'POST' }),
      invalidatesTags: ['AssetReview'],
    }),
  }),
});

export const { useGetAssetReviewsQuery, useGetHeldPostsQuery, useAssetReviewActionMutation } = assetReviewApi;
