import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { useCreateProductMutation } from '../../store/api/productApi';
import AppLayout from '../../components/layout/AppLayout';
import ProductForm from '../../components/products/ProductForm';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function NewProductPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);
  const [createProduct, { isLoading: saving, error }] = useCreateProductMutation();

  if (authLoading || workspaceLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const handleSubmit = async (payload) => {
    try {
      const data = await createProduct({ organizationId: activeOrganizationId, ...payload }).unwrap();
      router.push(`/products/${data.product.id}/edit`);
    } catch {
      // surfaced via error
    }
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Add product</h1>
      <p className="mt-1 text-sm text-gray-500">
        Save the basics first — you can add images once it&apos;s created.
      </p>
      <div className="mt-8">
        <ProductForm onSubmit={handleSubmit} isSaving={saving} error={error} submitLabel="Create product" />
      </div>
    </AppLayout>
  );
}
