import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import {
  useGetProductQuery,
  useUpdateProductMutation,
  useUploadProductImageMutation,
  useRemoveProductImageMutation,
  useDeleteProductMutation,
} from '../../../store/api/productApi';
import AppLayout from '../../../components/layout/AppLayout';
import ProductForm from '../../../components/products/ProductForm';
import MultiImageUploader from '../../../components/common/MultiImageUploader';
import Notice from '../../../components/common/Notice';
import FormError from '../../../components/common/FormError';
import Spinner from '../../../components/common/Spinner';
import { useAuthGuard } from '../../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../../hooks/useWorkspaceGuard';

export default function EditProductPage() {
  const router = useRouter();
  const { id } = router.query;
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: productLoading } = useGetProductQuery(
    { organizationId: activeOrganizationId, productId: id },
    { skip: !activeOrganizationId || !id }
  );
  const [updateProduct, { isLoading: saving, isSuccess: saved, error: saveError }] = useUpdateProductMutation();
  const [uploadImage, { isLoading: uploadingImage, error: imageError }] = useUploadProductImageMutation();
  const [removeImage] = useRemoveProductImageMutation();
  const [deleteProduct, { isLoading: deleting }] = useDeleteProductMutation();

  if (authLoading || workspaceLoading || productLoading || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const product = data.product;

  const handleSubmit = async (payload) => {
    await updateProduct({ organizationId: activeOrganizationId, productId: id, ...payload });
  };

  const handleImageUpload = async (file) => {
    const formData = new FormData();
    formData.append('image', file);
    await uploadImage({ organizationId: activeOrganizationId, productId: id, formData });
  };

  const handleImageRemove = async (url) => {
    await removeImage({ organizationId: activeOrganizationId, productId: id, url });
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this product? This cannot be undone.')) return;
    await deleteProduct({ organizationId: activeOrganizationId, productId: id });
    router.push('/products');
  };

  return (
    <AppLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">{product.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {product.source === 'website_import' ? 'Imported from your website' : 'Added manually'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="rounded-lg border border-danger-500 px-4 py-2 text-sm font-medium text-danger-500 transition hover:bg-danger-50"
        >
          Delete product
        </button>
      </div>

      <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-6">
        <MultiImageUploader
          images={product.images || []}
          onUpload={handleImageUpload}
          onRemove={handleImageRemove}
          isUploading={uploadingImage}
        />
        <FormError message={imageError?.data?.message} />
      </div>

      <div className="mt-8">
        {saved && <Notice message="Product updated." />}
        <ProductForm
          initialValues={product}
          onSubmit={handleSubmit}
          isSaving={saving}
          error={saveError}
          submitLabel="Save changes"
        />
      </div>
    </AppLayout>
  );
}
