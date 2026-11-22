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
import PageHeader from '../../../components/common/PageHeader';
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
    router.push('/settings?view=products');
  };

  return (
    <AppLayout>
      <PageHeader title={product.name} description={product.source === 'website_import' ? 'Imported from your website' : 'Added manually'} secondary={[{ label: 'Delete product', onClick: handleDelete, disabled: deleting }]} />

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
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
