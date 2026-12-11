import { useState } from 'react';
import { usePreviewProductImportMutation, usePreviewProductImportTextMutation, useBulkCreateProductsMutation } from '../../store/api/productApi';
import TextField from '../common/TextField';
import TextArea from '../common/TextArea';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import CreditCost from '../common/CreditCost';
import CreateForLinks from '../common/CreateForLinks';

export default function ProductImportPanel({ organizationId, defaultUrl }) {
  const [url, setUrl] = useState(defaultUrl || '');
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [preview, { data: linkData, isLoading: previewingLink, error: linkError, reset: resetLink }] =
    usePreviewProductImportMutation();
  const [previewText, { data: textData, isLoading: previewingText, error: textError, reset: resetText }] =
    usePreviewProductImportTextMutation();
  const previewData = pasting ? textData : linkData;
  const previewing = previewingLink || previewingText;
  const previewError = pasting ? textError : linkError;
  const [bulkCreate, { data: createdData, isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreateProductsMutation();

  const products = previewData?.products || [];

  const handlePreview = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    if (pasting) await previewText({ organizationId, text: pasted });
    else await preview({ organizationId, websiteUrl: url });
  };

  const switchMode = (toPaste) => {
    setPasting(toPaste);
    setSelectedIndexes([]);
    resetLink();
    resetText();
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleCreate = async () => {
    const selected = selectedIndexes.map((i) => {
      const p = products[i];
      return {
        name: p.name,
        description: p.description,
        price: p.price,
        category: p.category,
        features: p.features || [],
        benefits: p.benefits || [],
        usp: p.usp,
        targetAudience: p.targetAudience,
        url: p.sourceUrl || undefined,
        images: p.images || [],
        variants: (p.variants || []).map((v) => ({ name: v.name, price: v.price, imageUrl: v.imageUrl || undefined })),
      };
    });
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, products: selected });
  };

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Import products from your website</h2>
      <p className="mb-4 text-xs text-gray-400">
        {pasting
          ? 'Paste the product details (from a supplier sheet, a page you copied, a message) and AI will fill in the fields for you to check.'
          : 'Paste one product\'s link to import just that product, a brand or collection link to import its products, or your website address to find your products (up to 5 per run).'}
      </p>

      <form onSubmit={handlePreview} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          {pasting ? (
            <TextArea
              id="importProductsText"
              label="Product details"
              rows={4}
              placeholder="Name, price, sizes or colours, what it is, who it's for..."
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              disabled={previewing}
              required
            />
          ) : (
            <TextField
              id="importProductsUrl"
              label="Product, brand or website link"
              placeholder="example.com/products/blue-backpack"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={previewing}
              required
            />
          )}
        </div>
        <Button type="submit" isLoading={previewing} className="mb-0.5">
          {pasting ? 'Read details' : 'Find products'}
        </Button>
        <CreditCost action="product_import" className="mb-3" />
      </form>
      <button type="button" onClick={() => switchMode(!pasting)} className="mt-2 text-xs font-medium text-primary-600 hover:text-primary-700">
        {pasting ? 'Use a link instead' : "Link not working? Paste product details instead"}
      </button>
      <FormError message={previewError?.data?.message} />
      {previewing && (
        <p className="mt-3 text-xs text-gray-400">
          Looking for product pages and reading each one — this can take a minute for several products.
        </p>
      )}

      {products.length > 0 && (
        <div className="mt-6 border-t border-gray-100 pt-5">
          <p className="mb-3 text-sm font-medium text-ink-900">
            Found {products.length} product{products.length > 1 ? 's' : ''} — check which to add:
          </p>
          <div className="flex flex-col gap-3">
            {products.map((p, index) => (
              <label key={`${p.sourceUrl || 'pasted'}-${index}`} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedIndexes.includes(index)}
                  onChange={() => toggle(index)}
                />
                {p.images?.[0] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.images[0]} alt="" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-md border border-gray-200 object-cover" />
                )}
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{p.name}</span>
                  {p.price != null && <span className="text-gray-500"> — {p.price}</span>}
                  {p.description && <span className="block text-xs text-gray-500">{p.description}</span>}
                  {p.variants?.length > 0 && (
                    <span className="mt-1 block text-xs text-gray-400">
                      {p.variants.length} variant(s): {p.variants.map((v) => v.name).join(', ')}
                      {p.variants.some((v) => v.imageUrl) ? ' (with pictures)' : ''}
                    </span>
                  )}
                  {p.images?.length > 1 && <span className="block text-xs text-gray-400">{p.images.length} pictures</span>}
                </span>
              </label>
            ))}
          </div>

          {created && (
            <div className="mt-4">
              <Notice message="Products added to your catalogue." />
              {(createdData?.products || []).slice(0, 3).map((p) => (
                <div key={p.id} data-created-product={p.id} className="mt-2 text-sm text-gray-600"><span className="font-medium text-ink-900">{p.name}</span> <CreateForLinks productId={p.id} label="Create content" className="mt-0.5" /></div>
              ))}
              {(createdData?.products || []).length > 3 && <p className="mt-2 text-xs text-gray-500">The rest are in your catalogue below; each has its own create links.</p>}
            </div>
          )}
          <FormError message={createError?.data?.message} />

          <Button
            type="button"
            onClick={handleCreate}
            isLoading={creating}
            disabled={selectedIndexes.length === 0}
            className="mt-4 w-fit"
          >
            Add selected ({selectedIndexes.length})
          </Button>
        </div>
      )}
    </section>
  );
}
