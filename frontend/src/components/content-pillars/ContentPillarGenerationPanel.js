import { useState } from 'react';
import {
  useGenerateContentPillarsMutation,
  useBulkCreateContentPillarsMutation,
} from '../../store/api/contentPillarApi';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import CreditCost from '../common/CreditCost';

export default function ContentPillarGenerationPanel({ organizationId }) {
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [generate, { data: generateData, isLoading: generating, error: generateError }] =
    useGenerateContentPillarsMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreateContentPillarsMutation();

  const pillars = generateData?.pillars || [];

  const handleGenerate = async () => {
    setSelectedIndexes([]);
    await generate(organizationId);
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => pillars[i]);
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, pillars: selected });
  };

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Generate content pillars</h2>
      <p className="mb-4 text-xs text-gray-400">
        Uses your brand, personas, and customer feedback themes (wherever they exist) — one AI request
        generates a batch of 6-8.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={handleGenerate} isLoading={generating} className="w-fit">
          Generate pillars
        </Button>
        <CreditCost action="pillar_generate" />
      </div>
      <FormError message={generateError?.data?.message} />

      {pillars.length > 0 && (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <div className="flex flex-col gap-3">
            {pillars.map((p, index) => (
              <label key={`${p.name}-${index}`} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedIndexes.includes(index)}
                  onChange={() => toggle(index)}
                />
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{p.name}</span>
                  {p.objective && <span className="text-gray-500"> — {p.objective}</span>}
                  {p.description && <span className="block text-xs text-gray-500">{p.description}</span>}
                  {p.exampleTopics?.length > 0 && (
                    <span className="mt-1 block text-xs text-gray-400">e.g. {p.exampleTopics.join(', ')}</span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {created && (
            <div className="mt-4">
              <Notice message="Content pillars added." />
            </div>
          )}
          <FormError message={createError?.data?.message} />

          <Button
            type="button"
            onClick={handleAdd}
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
