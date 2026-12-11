import { useState } from 'react';
import { useSuggestCompetitorsMutation, useBulkCreateCompetitorsMutation } from '../../store/api/competitorApi';
import Button from '../common/Button';
import FormError from '../common/FormError';
import Notice from '../common/Notice';
import CreditCost from '../common/CreditCost';

export default function CompetitorSuggestionPanel({ organizationId }) {
  const [selectedIndexes, setSelectedIndexes] = useState([]);

  const [suggest, { data: suggestData, isLoading: suggesting, error: suggestError }] =
    useSuggestCompetitorsMutation();
  const [bulkCreate, { isLoading: creating, isSuccess: created, error: createError }] =
    useBulkCreateCompetitorsMutation();

  const suggestions = suggestData?.suggestions || [];

  const handleSuggest = async () => {
    setSelectedIndexes([]);
    await suggest(organizationId);
  };

  const toggle = (index) => {
    setSelectedIndexes((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
  };

  const handleAdd = async () => {
    const selected = selectedIndexes.map((i) => suggestions[i]);
    if (selected.length === 0) return;
    await bulkCreate({ organizationId, competitors: selected });
  };

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="mb-1 font-display text-lg font-semibold text-ink-900">AI-suggested competitors</h2>
      <p className="mb-4 text-xs text-gray-400">
        Based on your business profile and general AI knowledge — not a live search. Treat these as a
        starting point to verify, not confirmed facts.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={handleSuggest} isLoading={suggesting} className="w-fit">
          Suggest competitors
        </Button>
        <CreditCost action="competitor_suggest" />
      </div>
      <FormError message={suggestError?.data?.message} />

      {suggestions.length > 0 && (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <div className="flex flex-col gap-3">
            {suggestions.map((s, index) => (
              <label key={`${s.name}-${index}`} className="flex items-start gap-3 rounded-lg bg-gray-50 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={selectedIndexes.includes(index)}
                  onChange={() => toggle(index)}
                />
                <span className="text-sm">
                  <span className="font-medium text-ink-900">{s.name}</span>
                  {s.website && <span className="text-gray-500"> — {s.website}</span>}
                  {s.reason && <span className="block text-xs text-gray-500">{s.reason}</span>}
                </span>
              </label>
            ))}
          </div>

          {created && (
            <div className="mt-4">
              <Notice message="Added to your competitor list." />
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
