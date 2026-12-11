import { useState } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useCreateProductMutation, useUploadProductImageMutation, useUploadVariantImageMutation } from '../../store/api/productApi';
import { planVariantUploads } from '../../utils/productImages';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/common/PageHeader';
import ProductForm from '../../components/products/ProductForm';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function NewProductPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [createProduct, { isLoading: createSaving, error }] = useCreateProductMutation();
  const [uploadImage] = useUploadProductImageMutation();
  const [uploadVariantImage] = useUploadVariantImageMutation();
  const [uploading, setUploading] = useState(false);
  const saving = createSaving || uploading;

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  // Save the product first, then send the chosen pictures (each variant's picture needs the variant to exist). A picture that fails to upload doesn't lose the
  // product: the edit page opens next and shows what was saved.
  const handleSubmit = async (payload, extras = {}) => {
    let data;
    try {
      data = await createProduct({ organizationId: activeOrganizationId, ...payload }).unwrap();
    } catch {
      return; // surfaced via error
    }
    const productId = data.product.id;
    const jobs = [
      ...(extras.images || []).map((file) => () => { const formData = new FormData(); formData.append('image', file); return uploadImage({ organizationId: activeOrganizationId, productId, formData }).unwrap(); }),
      ...planVariantUploads(extras.sent || [], [], data.product.variants).map(({ variantId, file }) => () => { const formData = new FormData(); formData.append('image', file); return uploadVariantImage({ organizationId: activeOrganizationId, productId, variantId, formData }).unwrap(); }),
    ];
    if (jobs.length) {
      setUploading(true);
      for (const job of jobs) { try { await job(); } catch { /* the edit page shows what saved; the picture can be added there */ } }
      setUploading(false);
    }
    router.push(`/products/${productId}/edit`);
  };

  return (
    <AppLayout>
      <PageHeader title="Add product" description="Add the details, pictures, and a picture for each variant if it comes in several versions." />
      <div className="mt-8">
        <ProductForm onSubmit={handleSubmit} isSaving={saving} error={error} submitLabel="Create product" stageImages />
      </div>
    </AppLayout>
  );
}
