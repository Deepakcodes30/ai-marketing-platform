import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetProductsQuery } from '../../store/api/productApi';
import { useGetOrganizationQuery } from '../../store/api/organizationApi';
import AppLayout from '../../components/layout/AppLayout';
import ProductImportPanel from '../../components/products/ProductImportPanel';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

export default function ProductsPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: productsLoading } = useGetProductsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (authLoading || workspaceLoading || productsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const products = data?.products || [];
  const currency = orgData?.organization?.currency || '';

  return (
    <AppLayout workspaceName={orgData?.organization?.name}>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Products</h1>
          <p className="mt-1 text-sm text-gray-500">
            Your product catalogue — {products.length} product{products.length !== 1 ? 's' : ''}.
          </p>
        </div>
        <Link
          href="/products/new"
          className="shrink-0 rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-600"
        >
          + Add product
        </Link>
      </div>

      <div className="mt-8">
        <ProductImportPanel organizationId={activeOrganizationId} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.length === 0 && (
          <p className="col-span-full text-sm text-gray-400">
            No products yet — add one manually or import from your website above.
          </p>
        )}
        {products.map((product) => (
          <Link
            key={product.id}
            href={`/products/${product.id}/edit`}
            className="rounded-2xl border border-gray-200 bg-white p-4 transition hover:border-primary-300"
          >
            <div className="mb-3 flex h-32 w-full items-center justify-center overflow-hidden rounded-lg bg-gray-50">
              {product.images?.[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={product.images[0]} alt={product.name} className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-gray-400">No image</span>
              )}
            </div>
            <p className="font-display text-sm font-semibold text-ink-900">{product.name}</p>
            <p className="text-xs text-gray-500">{product.category || 'Uncategorized'}</p>
            {product.price != null && (
              <p className="mt-1 text-sm font-medium text-primary-600">
                {currency} {product.price}
              </p>
            )}
            {product.variants?.length > 0 && (
              <p className="mt-1 text-xs text-gray-400">
                {product.variants.length} variant{product.variants.length > 1 ? 's' : ''}
              </p>
            )}
          </Link>
        ))}
      </div>
    </AppLayout>
  );
}
