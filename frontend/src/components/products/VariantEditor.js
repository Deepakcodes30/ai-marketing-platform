export default function VariantEditor({ variants = [], onChange, disabled }) {
  const addVariant = () => {
    onChange([...variants, { name: '', price: '', inventory: '' }]);
  };

  const updateVariant = (index, field, value) => {
    const next = [...variants];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const removeVariant = (index) => {
    onChange(variants.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">Variants</label>
      <div className="flex flex-col gap-2">
        {variants.map((variant, index) => (
          <div key={variant.id || index} className="flex items-center gap-2 rounded-lg border border-gray-200 p-2">
            <input
              placeholder="e.g. Large / Blue"
              value={variant.name}
              onChange={(e) => updateVariant(index, 'name', e.target.value)}
              disabled={disabled}
              className="flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Price"
              value={variant.price ?? ''}
              onChange={(e) => updateVariant(index, 'price', e.target.value)}
              disabled={disabled}
              className="w-24 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400"
            />
            <input
              type="number"
              placeholder="Stock"
              value={variant.inventory ?? ''}
              onChange={(e) => updateVariant(index, 'inventory', e.target.value)}
              disabled={disabled}
              className="w-20 rounded-md border border-gray-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-400"
            />
            {!disabled && (
              <button
                type="button"
                onClick={() => removeVariant(index)}
                className="px-1 text-gray-400 hover:text-danger-500"
                aria-label="Remove variant"
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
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
