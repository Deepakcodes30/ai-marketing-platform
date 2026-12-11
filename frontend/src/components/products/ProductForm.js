import { useState, useEffect } from 'react';
import TextField from '../common/TextField';
import TextArea from '../common/TextArea';
import TagInput from '../common/TagInput';
import Button from '../common/Button';
import FormError from '../common/FormError';
import VariantEditor from './VariantEditor';
import StagedImages from './StagedImages';
import { variantPayload, withoutFiles } from '../../utils/productImages';

const emptyForm = {
  name: '',
  description: '',
  price: '',
  cost: '',
  category: '',
  features: [],
  benefits: [],
  usp: '',
  targetAudience: '',
  inventory: '',
  url: '',
  variants: [],
};

export default function ProductForm({ initialValues, onSubmit, isSaving, error, submitLabel = 'Save product', stageImages = false }) {
  const [form, setForm] = useState(emptyForm);
  const [stagedFiles, setStagedFiles] = useState([]);

  useEffect(() => {
    if (initialValues) {
      setForm({
        name: initialValues.name || '',
        description: initialValues.description || '',
        price: initialValues.price ?? '',
        cost: initialValues.cost ?? '',
        category: initialValues.category || '',
        features: initialValues.features || [],
        benefits: initialValues.benefits || [],
        usp: initialValues.usp || '',
        targetAudience: initialValues.targetAudience || '',
        inventory: initialValues.inventory ?? '',
        url: initialValues.url || '',
        variants: (initialValues.variants || []).map((v) => ({
          id: v.id,
          name: v.name,
          price: v.price ?? '',
          inventory: v.inventory ?? '',
          imageUrl: v.imageUrl || '',
          imageFile: null,
        })),
      });
    }
  }, [initialValues]);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const setField = (field, val) => setForm({ ...form, [field]: val });

  const handleSubmit = (e) => {
    e.preventDefault();
    const payload = {
      ...form,
      price: form.price === '' ? null : Number(form.price),
      cost: form.cost === '' ? null : Number(form.cost),
      inventory: form.inventory === '' ? null : Number(form.inventory),
      variants: [],
    };
    const sent = variantPayload(form.variants); // with each variant's chosen picture file
    payload.variants = withoutFiles(sent);
    onSubmit(payload, { sent, images: stagedFiles });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <FormError message={error?.data?.message} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Basics</h2>
          <div className="flex flex-col gap-4">
            <TextField id="name" label="Product name" value={form.name} onChange={handleChange} required />
            <TextArea id="description" label="Description" rows={3} value={form.description} onChange={handleChange} />
            <TextField id="category" label="Category" placeholder="e.g. Backpacks" value={form.category} onChange={handleChange} />
            <TextField
              id="url"
              label="Product page URL"
              placeholder="example.com/products/..."
              value={form.url}
              onChange={handleChange}
            />
          </div>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Pricing &amp; inventory</h2>
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <TextField id="price" type="number" step="0.01" label="Price" value={form.price} onChange={handleChange} />
              <TextField id="cost" type="number" step="0.01" label="Cost" value={form.cost} onChange={handleChange} />
            </div>
            <TextField
              id="inventory"
              type="number"
              label="Inventory (leave blank if not tracked)"
              value={form.inventory}
              onChange={handleChange}
            />
          </div>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Positioning</h2>
          <div className="flex flex-col gap-4">
            <TagInput
              label="Features"
              value={form.features}
              onChange={(v) => setField('features', v)}
              placeholder="Type a feature and press Enter"
            />
            <TagInput
              label="Benefits"
              value={form.benefits}
              onChange={(v) => setField('benefits', v)}
              placeholder="Type a benefit and press Enter"
            />
            <TextArea id="usp" label="Unique selling proposition" rows={2} value={form.usp} onChange={handleChange} />
            <TextArea
              id="targetAudience"
              label="Target audience"
              rows={2}
              value={form.targetAudience}
              onChange={handleChange}
            />
          </div>
        </section>

        {stageImages && (
          <section className="rounded-2xl bg-white p-6 shadow-sm lg:col-span-2">
            <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Pictures</h2>
            <StagedImages files={stagedFiles} onChange={setStagedFiles} />
          </section>
        )}

        <section className="rounded-2xl bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="mb-4 font-display text-lg font-semibold text-ink-900">Variants</h2>
          <VariantEditor variants={form.variants} onChange={(v) => setField('variants', v)} />
        </section>
      </div>

      <Button type="submit" isLoading={isSaving} className="w-fit">
        {submitLabel}
      </Button>
    </form>
  );
}
