import { baseApi } from './baseApi';

export const productApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getProducts: builder.query({
      query: (organizationId) => `/organizations/${organizationId}/products`,
      providesTags: (result) =>
        result?.products
          ? [...result.products.map((p) => ({ type: 'Product', id: p.id })), 'Product']
          : ['Product'],
    }),
    getProduct: builder.query({
      query: ({ organizationId, productId }) => `/organizations/${organizationId}/products/${productId}`,
      providesTags: (result, error, { productId }) => [{ type: 'Product', id: productId }],
    }),
    createProduct: builder.mutation({
      query: ({ organizationId, ...body }) => ({
        url: `/organizations/${organizationId}/products`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Product'],
    }),
    updateProduct: builder.mutation({
      query: ({ organizationId, productId, ...body }) => ({
        url: `/organizations/${organizationId}/products/${productId}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: (result, error, { productId }) => [{ type: 'Product', id: productId }, 'Product'],
    }),
    deleteProduct: builder.mutation({
      query: ({ organizationId, productId }) => ({
        url: `/organizations/${organizationId}/products/${productId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Product'],
    }),
    uploadProductImage: builder.mutation({
      query: ({ organizationId, productId, formData }) => ({
        url: `/organizations/${organizationId}/products/${productId}/images`,
        method: 'POST',
        body: formData,
      }),
      invalidatesTags: (result, error, { productId }) => [{ type: 'Product', id: productId }],
    }),
    removeProductImage: builder.mutation({
      query: ({ organizationId, productId, url }) => ({
        url: `/organizations/${organizationId}/products/${productId}/images`,
        method: 'DELETE',
        body: { url },
      }),
      invalidatesTags: (result, error, { productId }) => [{ type: 'Product', id: productId }],
    }),
    previewProductImport: builder.mutation({
      query: ({ organizationId, websiteUrl }) => ({
        url: `/organizations/${organizationId}/products/import-from-website`,
        method: 'POST',
        body: { websiteUrl },
      }),
    }),
    bulkCreateProducts: builder.mutation({
      query: ({ organizationId, products }) => ({
        url: `/organizations/${organizationId}/products/bulk-create`,
        method: 'POST',
        body: { products },
      }),
      invalidatesTags: ['Product'],
    }),
  }),
});

export const {
  useGetProductsQuery,
  useGetProductQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useDeleteProductMutation,
  useUploadProductImageMutation,
  useRemoveProductImageMutation,
  usePreviewProductImportMutation,
  useBulkCreateProductsMutation,
} = productApi;
