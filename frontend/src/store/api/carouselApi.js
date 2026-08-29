import { baseApi } from './baseApi';

export const carouselApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCarousels: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/carousels`,
      providesTags: ['Carousel'],
    }),
    generateCarousel: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/carousels/generate`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Carousel'],
    }),
    deleteCarousel: builder.mutation({
      query: ({ organizationId, carouselId }) => ({
        url: `/organizations/${organizationId}/carousels/${carouselId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Carousel'],
    }),
  }),
});

export const { useGetCarouselsQuery, useGenerateCarouselMutation, useDeleteCarouselMutation } = carouselApi;
