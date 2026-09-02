import { useState } from 'react';
import { useSelector } from 'react-redux';
import {
  useGetAdCopiesQuery,
  useUpdateAdCopyMutation,
  useDeleteAdCopyMutation,
  useGenerateAdCopyMutation,
  useGenerateVariantSetMutation,
  useBulkCreateAdCopiesMutation,
} from '../../store/api/adCopyApi';
import { useGetHooksQuery } from '../../store/api/hookApi';
import { useGetProductsQuery } from '../../store/api/productApi';
import AppLayout from '../../components/layout/AppLayout';
import TextField from '../../components/common/TextField';
import SelectField from '../../components/common/SelectField';
import Button from '../../components/common/Button';
import FormError from '../../components/common/FormError';
import Notice from '../../components/common/Notice';
import Spinner from '../../components/common/Spinner';
import { useAuthGuard } from '../../hooks/useAuthGuard';
import { useWorkspaceGuard } from '../../hooks/useWorkspaceGuard';

const HOOK_TYPES = ['curiosity', 'pain', 'desire', 'contrarian', 'story', 'problem', 'benefit', 'social_proof', 'fear', 'education'];
const HOOK_TYPE_LABELS = {
  curiosity: 'Curiosity', pain: 'Pain point', desire: 'Desire', contrarian: 'Contrarian', story: 'Story',
  problem: 'Problem', benefit: 'Benefit', social_proof: 'Social proof', fear: 'Fear', education: 'Education',
};

function AdCopyCard({ adCopy, organizationId }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    primaryText: adCopy.primaryText,
    headline: adCopy.headline,
    description: adCopy.description || '',
    cta: adCopy.cta || '',
  });
  const [updateAdCopy, { isLoading: saving }] = useUpdateAdCopyMutation();
  const [deleteAdCopy, { isLoading: deleting }] = useDeleteAdCopyMutation();

  const handleSave = async () => {
    await updateAdCopy({ organizationId, adCopyId: adCopy.id, ...form });
    setEditing(false);
  };

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        {adCopy.productName && (
          <span className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-600">
            {adCopy.productName}
          </span>
        )}
        {adCopy.id && !editing && (
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-primary-600">
              Edit
            </button>
            <button
              type="button"
              onClick={() => deleteAdCopy({ organizationId, adCopyId: adCopy.id })}
              disabled={deleting}
              className="text-xs text-gray-400 hover:text-danger-500"
            >
              Delete
            </button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="mt-3 flex flex-col gap-2">
          <textarea
            value={form.primaryText}
            onChange={(e) => setForm({ ...form, primaryText: e.target.value })}
            rows={2}
            placeholder="Primary text"
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <input
            value={form.headline}
            onChange={(e) => setForm({ ...form, headline: e.target.value })}
            placeholder="Headline"
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Description"
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <input
            value={form.cta}
            onChange={(e) => setForm({ ...form, cta: e.target.value })}
            placeholder="CTA"
            className="w-full rounded-md border border-gray-300 p-2 text-sm outline-none focus:ring-2 focus:ring-primary-400"
          />
          <div className="flex gap-2">
            <Button type="button" onClick={handleSave} isLoading={saving} className="text-xs">
              Save
            </Button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-400 hover:text-gray-600">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          {adCopy.hook && (
            <p className="mb-1.5 text-xs italic text-gray-400">Inspired by hook: &ldquo;{adCopy.hook.text}&rdquo;</p>
          )}
          <p className="text-sm text-gray-700">{adCopy.primaryText}</p>
          <p className="mt-2 font-display text-sm font-semibold text-ink-900">{adCopy.headline}</p>
          {adCopy.description && <p className="text-xs text-gray-500">{adCopy.description}</p>}
          {adCopy.cta && (
            <span className="mt-2 inline-block rounded-lg bg-primary-500 px-3 py-1.5 text-xs font-semibold text-white">
              {adCopy.cta}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function AdCopyPage() {
  const { isLoading: authLoading } = useAuthGuard();
  const { isLoading: workspaceLoading } = useWorkspaceGuard();
  const activeOrganizationId = useSelector((state) => state.workspace.activeOrganizationId);

  const [topic, setTopic] = useState('');
  const [productName, setProductName] = useState('');
  const [hookId, setHookId] = useState('');
  const [count, setCount] = useState(3);
  const [selectedIndexes, setSelectedIndexes] = useState([]);
  const [mode, setMode] = useState('single'); // 'single' | 'variantSet'
  const [selectedHookTypes, setSelectedHookTypes] = useState(['curiosity', 'pain', 'social_proof']);

  const { data, isLoading: adCopiesLoading } = useGetAdCopiesQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: hooksData } = useGetHooksQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const { data: productsData } = useGetProductsQuery(activeOrganizationId, { skip: !activeOrganizationId });
  const [generate, { data: generateData, isLoading: generating, error: generateError }] = useGenerateAdCopyMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] = useBulkCreateAdCopiesMutation();
  const [generateVariantSet, { isLoading: generatingSet, isSuccess: setCreated, error: variantSetError }] =
    useGenerateVariantSetMutation();

  if (authLoading || workspaceLoading || adCopiesLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner />
      </div>
    );
  }

  const adCopies = data?.adCopies || [];
  const hooks = hooksData?.hooks || [];
  const products = productsData?.products || [];
  const variations = generateData?.variations || [];

  const handleGenerate = async (e) => {
    e.preventDefault();
    setSelectedIndexes([]);
    await generate({
      organizationId: activeOrganizationId,
      topic,
      productName: productName || undefined,
      hookId: hookId || undefined,
      count: Number(count),
    });
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => ({
      ...variations[i],
      topic,
      productName: productName || undefined,
    }));
    if (selected.length === 0) return;
    await bulkCreate({ organizationId: activeOrganizationId, adCopies: selected });
  };

  const toggleHookType = (type) => {
    setSelectedHookTypes((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
  };

  const handleGenerateVariantSet = async (e) => {
    e.preventDefault();
    await generateVariantSet({
      organizationId: activeOrganizationId,
      topic,
      productName: productName || undefined,
      hookTypes: selectedHookTypes,
    });
  };

  return (
    <AppLayout>
      <h1 className="font-display text-2xl font-bold text-ink-900">Ad copy generator</h1>
      <p className="mt-1 text-base text-gray-500">
        Generates genuinely distinct variations — primary text, headline, description, and CTA per set.
      </p>

      <div className="mt-8 rounded-2xl bg-white p-6 shadow-sm">
        <div className="mb-4 flex gap-2">
          <button
            type="button"
            onClick={() => setMode('single')}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${mode === 'single' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
          >
            Single generation
          </button>
          <button
            type="button"
            onClick={() => setMode('variantSet')}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${mode === 'variantSet' ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-500'}`}
          >
            Variant set (test multiple angles)
          </button>
        </div>

        {mode === 'variantSet' ? (
          <form onSubmit={handleGenerateVariantSet} className="flex flex-col gap-4">
            <Notice message="Generates one ad copy per selected angle, each genuinely anchored to a different hook — for testing which message performs best, not just similar rewordings." />
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex-1 min-w-[220px]">
                <TextField
                  id="variantTopic"
                  label="Topic"
                  placeholder="e.g. Why premium backpacks are worth it"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  required
                />
              </div>
              {products.length > 0 && (
                <div className="w-64">
                  <SelectField
                    id="variantProductName"
                    label="Product (optional)"
                    options={['None', ...products.map((p) => p.name)]}
                    value={productName || 'None'}
                    onChange={(e) => setProductName(e.target.value === 'None' ? '' : e.target.value)}
                  />
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">Angles to test (pick at least 2)</p>
              <div className="flex flex-wrap gap-2">
                {HOOK_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => toggleHookType(type)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${selectedHookTypes.includes(type) ? 'bg-primary-500 text-white' : 'bg-gray-100 text-gray-600'}`}
                  >
                    {HOOK_TYPE_LABELS[type]}
                  </button>
                ))}
              </div>
            </div>

            <FormError message={variantSetError?.data?.message} />
            {setCreated && <Notice message="Variant set generated and added to your library below." />}
            <Button type="submit" isLoading={generatingSet} disabled={selectedHookTypes.length < 2} className="w-fit">
              Generate variant set
            </Button>
          </form>
        ) : (
        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-1 min-w-[220px]">
              <TextField
                id="topic"
                label="Topic"
                placeholder="e.g. Solar charging feature"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                required
              />
            </div>
            <div className="w-24">
              <TextField id="count" type="number" label="Variations" value={count} onChange={(e) => setCount(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-wrap gap-4">
            {products.length > 0 && (
              <div className="w-64">
                <SelectField
                  id="productName"
                  label="Product (optional)"
                  options={['None', ...products.map((p) => p.name)]}
                  value={productName || 'None'}
                  onChange={(e) => setProductName(e.target.value === 'None' ? '' : e.target.value)}
                />
              </div>
            )}
            {hooks.length > 0 && (
              <div className="w-72">
                <SelectField
                  id="hookId"
                  label="Inspired by a saved hook (optional)"
                  options={['None', ...hooks.map((h) => h.text.slice(0, 40))]}
                  value={hookId ? hooks.find((h) => String(h.id) === hookId)?.text.slice(0, 40) : 'None'}
                  onChange={(e) => {
                    if (e.target.value === 'None') {
                      setHookId('');
                    } else {
                      const match = hooks.find((h) => h.text.slice(0, 40) === e.target.value);
                      setHookId(match ? String(match.id) : '');
                    }
                  }}
                />
              </div>
            )}
          </div>

          <Button type="submit" isLoading={generating} className="w-fit">
            Generate ad copy
          </Button>
        </form>
        )}
        <FormError message={generateError?.data?.message} />

        {mode === 'single' && variations.length > 0 && (
          <div className="mt-5 border-t border-gray-100 pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {variations.map((v, index) => (
                <label key={index} className="flex items-start gap-3 rounded-xl bg-gray-50 p-3 shadow-sm">
                  <input type="checkbox" className="mt-0.5" checked={selectedIndexes.includes(index)} onChange={() => toggle(index)} />
                  <span className="text-sm">
                    <span className="block text-gray-700">{v.primaryText}</span>
                    <span className="mt-1 block font-medium text-ink-900">{v.headline}</span>
                    {v.description && <span className="block text-xs text-gray-500">{v.description}</span>}
                    {v.cta && <span className="mt-1 inline-block rounded-full bg-primary-100 px-2 py-0.5 text-xs text-primary-700">{v.cta}</span>}
                  </span>
                </label>
              ))}
            </div>
            {created && (
              <div className="mt-4">
                <Notice message="Ad copy added to your library." />
              </div>
            )}
            <FormError message={createError?.data?.message} />
            <Button type="button" onClick={handleAdd} isLoading={creating} disabled={selectedIndexes.length === 0} className="mt-4 w-fit">
              Add selected ({selectedIndexes.length})
            </Button>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-ink-900">Your ad copy library</h2>
        {adCopies.length === 0 ? (
          <p className="text-sm text-gray-400">No ad copy saved yet — generate some above or add your own.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {(() => {
              const batches = {};
              const standalone = [];
              adCopies.forEach((ac) => {
                if (ac.batchId) {
                  batches[ac.batchId] = batches[ac.batchId] || [];
                  batches[ac.batchId].push(ac);
                } else {
                  standalone.push(ac);
                }
              });
              return (
                <>
                  {Object.entries(batches).map(([batchId, items]) => (
                    <div key={batchId}>
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">
                        Variant set · {items.length} angles
                      </p>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {items.map((adCopy) => (
                          <AdCopyCard key={adCopy.id} adCopy={adCopy} organizationId={activeOrganizationId} />
                        ))}
                      </div>
                    </div>
                  ))}
                  {standalone.length > 0 && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {standalone.map((adCopy) => (
                        <AdCopyCard key={adCopy.id} adCopy={adCopy} organizationId={activeOrganizationId} />
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
