import { useState } from 'react';
import ImagePick from './ImagePick';

// Each variant row: its picture, name, price, stock. A variant's picture is its own (the red one shows red); rows are saved with the product.
export default function VariantEditor({ variants = [], onChange, disabled }) {
  const [problem, setProblem] = useState('');

  const addVariant = () => {
    onChange([...variants, { name: '', price: '', inventory: '', imageUrl: '', imageFile: null }]);
  };

  const updateVariant = (index, patch) => {
    const next = [...variants];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  };

  const removeVariant = (index) => {
    onChange(variants.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">Variants</label>
      <p className="text-xs text-gray-400">Add a picture to each variant (its colour, size or style) so posts can show the right one.</p>
      <div className="flex flex-col gap-2">
        {variants.map((variant, index) => (
          <div key={variant.id || `new-${index}`} data-testid="variant-row" className="grid grid-cols-[auto_1fr_auto] items-center gap-2 rounded-lg bg-gray-50 p-2 sm:flex">
            <ImagePick
              url={variant.imageUrl}
              file={variant.imageFile}
              label={variant.name ? `${variant.name} picture` : 'Variant picture'}
              disabled={disabled}
              onError={setProblem}
              onPick={(file) => updateVariant(index, { imageFile: file })}
              onClear={() => updateVariant(index, { imageFile: null, imageUrl: '' })}
            />
            <input
              placeholder="e.g. Large / Blue"
              aria-label="Variant name"
              value={variant.name}
              onChange={(e) => updateVariant(index, { name: e.target.value })}
              disabled={disabled}
              className="min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400"
            />
            {!disabled && (
              <button
                type="button"
                onClick={() => removeVariant(index)}
                className="px-1 text-gray-400 hover:text-danger-500 sm:order-last"
                aria-label="Remove variant"
              >
                ×
              </button>
            )}
            <div className="col-start-2 col-span-2 flex gap-2 sm:contents">
              <input
                type="number"
                step="0.01"
                placeholder="Price"
                aria-label="Variant price"
                value={variant.price ?? ''}
                onChange={(e) => updateVariant(index, { price: e.target.value })}
                disabled={disabled}
                className="w-full min-w-0 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400 sm:w-24"
              />
              <input
                type="number"
                placeholder="Stock"
                aria-label="Variant stock"
                value={variant.inventory ?? ''}
                onChange={(e) => updateVariant(index, { inventory: e.target.value })}
                disabled={disabled}
                className="w-full min-w-0 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400 sm:w-20"
              />
            </div>
          </div>
        ))}
      </div>
      {problem && <p role="alert" className="text-xs text-danger-600">{problem}</p>}
      {!disabled && (
        <button
          type="button"
          onClick={addVariant}
          className="mt-1 w-fit text-xs font-medium text-primary-600 hover:text-primary-700"
        >
          + Add variant
        </button>
      )}
    </div>
  );
}
