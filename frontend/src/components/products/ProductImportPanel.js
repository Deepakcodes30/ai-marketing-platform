import { useState } from 'react';
import { usePreviewProductImportMutation, useBulkCreateProductsMutation } from '../../store/api/productApi';
import TextField from '../common/TextField';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';

export default function ProductImportPanel({ organizationId, defaultUrl }) {
  const [url, setUrl] = useState(defaultUrl || '');
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [preview, { data: previewData, isLoading: previewing, error: previewError }] =
    usePreviewProductImportMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreateProductsMutation();

  const products = previewData?.products || [];

  const handlePreview = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    await preview({ organizationId, websiteUrl: url });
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
        url: p.sourceUrl,
        variants: (p.variants || []).map((v) => ({ name: v.name, price: v.price })),
      };
    });
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, products: selected });
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Import products from your website</h2>
      <p className="mb-4 text-xs text-gray-400">
        Finds your product pages and reads the details with AI — up to 5 products per run for now.
      </p>

      <form onSubmit={handlePreview} className="flex items-end gap-3">
        <div className="flex-1">
          <TextField
            id="importProductsUrl"
            label="Website URL"
            placeholder="example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={previewing}
            required
          />
        </div>
        <Button type="submit" isLoading={previewing} className="mb-0.5">
          Find products
        </Button>
      </form>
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
              <label key={p.sourceUrl} className="flex items-start gap-3 rounded-lg border border-gray-200 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedIndexes.includes(index)}
                  onChange={() => toggle(index)}
                />
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{p.name}</span>
                  {p.price != null && <span className="text-gray-500"> — {p.price}</span>}
                  {p.description && <span className="block text-xs text-gray-500">{p.description}</span>}
                  {p.variants?.length > 0 && (
                    <span className="mt-1 block text-xs text-gray-400">
                      {p.variants.length} variant(s): {p.variants.map((v) => v.name).join(', ')}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {created && (
            <div className="mt-4">
              <Notice message="Products added to your catalogue." />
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
