// Moved here from its own page (/products): the Products view of Settings > Brand & Business. The page body is unchanged apart from the page frame (its header buttons are kept in PanelHeader), so nothing it did is lost.
import Link from 'next/link';
import { useSelector } from 'react-redux';
import { useGetProductsQuery } from '../../../store/api/productApi';
import { useGetOrganizationQuery } from '../../../store/api/organizationApi';
import PanelHeader from '../../common/PanelHeader';
import ProductImportPanel from '../../products/ProductImportPanel';
import Spinner from '../../common/Spinner';
import CreateForLinks from '../../common/CreateForLinks';

export default function ProductsPanel() {
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const { data, isLoading: productsLoading } = useGetProductsQuery(activeOrganizationId, {
    skip: !activeOrganizationId,
  });
  const { data: orgData } = useGetOrganizationQuery(activeOrganizationId, { skip: !activeOrganizationId });

  if (productsLoading) return <div className="flex justify-center py-12"><Spinner /></div>;

  const products = data?.products || [];
  const currency = orgData?.organization?.currency || '';

  return (
    <>
      <PanelHeader title="Products" description={`Your product catalogue — ${products.length} product${products.length !== 1 ? 's' : ''}.`} primary={{ label: '+ Add product', href: '/products/new' }} />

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
          <div key={product.id} data-product={product.id} className="rounded-2xl bg-white p-4 shadow-sm transition hover:border-primary-300">
          <Link href={`/products/${product.id}/edit`} className="block">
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
          <CreateForLinks productId={product.id} className="mt-3 border-t border-gray-100 pt-2" />
          </div>
        ))}
      </div>
    </>
  );
}
