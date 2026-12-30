import { baseApi } from './baseApi';

export const carouselApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCarousels: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/carousels`,
      providesTags: ['Carousel'],
    }),
    generateCarousel: builder.mutation({
      // `files`: the person's reference image(s). With them the request is multipart (the first image is the photo the slides are designed around); without, plain JSON.
      query: ({ organizationId, files, ...body }) => {
        let payload = body;
        if (files && files.length) {
          payload = new FormData();
          Object.entries(body).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') payload.append(k, String(v)); });
          files.forEach((f) => payload.append('referenceImages', f));
        }
        return { url: `/organizations/${organizationId}/carousels/generate`, method: 'POST', body: payload };
      },
      invalidatesTags: ['Carousel'],
    }),
    previewStoryboard: builder.mutation({
      query: ({ organizationId, files, ...body }) => {
        let payload = body;
        if (files && files.length) {
          payload = new FormData();
          Object.entries(body).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') payload.append(k, String(v)); });
          files.forEach((f) => payload.append('referenceImages', f));
        }
        return { url: `/organizations/${organizationId}/carousels/storyboard`, method: 'POST', body: payload };
      },
    }),
    regenerateSlide: builder.mutation({
      query: ({ organizationId, carouselId, slideKey, instruction }) => ({
        url: `/organizations/${organizationId}/carousels/${carouselId}/slides/${slideKey}/regenerate`, method: 'POST', body: { instruction },
      }),
      invalidatesTags: ['Carousel', 'AssetReview'],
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

export const { useGetCarouselsQuery, useGenerateCarouselMutation, usePreviewStoryboardMutation, useRegenerateSlideMutation, useDeleteCarouselMutation } = carouselApi;
