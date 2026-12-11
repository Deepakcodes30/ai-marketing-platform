import { useState } from 'react';
import { useGeneratePersonasMutation, useBulkCreatePersonasMutation } from '../../store/api/personaApi';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import CreditCost from '../common/CreditCost';

export default function PersonaGenerationPanel({ organizationId }) {
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [generate, { data: generateData, isLoading: generating, error: generateError }] =
    useGeneratePersonasMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreatePersonasMutation();

  const personas = generateData?.personas || [];

  const handleGenerate = async () => {
    setSelectedIndexes([]);
    await generate(organizationId);
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => personas[i]);
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, personas: selected });
  };

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">Generate personas</h2>
      <p className="mb-4 text-xs text-gray-400">
        Uses your brand profile, products, and positioning to create grounded personas — one AI request
        generates a batch of 3.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={handleGenerate} isLoading={generating} className="w-fit">
          Generate personas
        </Button>
        <CreditCost action="persona_generate" />
      </div>
      <FormError message={generateError?.data?.message} />

      {personas.length > 0 && (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <div className="flex flex-col gap-3">
            {personas.map((p, index) => (
              <label key={`${p.name}-${index}`} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedIndexes.includes(index)}
                  onChange={() => toggle(index)}
                />
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{p.name}</span>
                  {p.demographics && (
                    <span className="block text-xs text-gray-500">
                      {[p.demographics.ageRange, p.demographics.occupation, p.demographics.location]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {p.goals?.length > 0 && (
                    <span className="mt-1 block text-xs text-gray-500">Goals: {p.goals.join(', ')}</span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {created && (
            <div className="mt-4">
              <Notice message="Personas added." />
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
