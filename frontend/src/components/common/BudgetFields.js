import TextField from './TextField';

// The person's budget decision, stated explicitly: a type and an amount. The AI never changes either - it only decides how the budget is shared
// between ad sets, as percentages. Nothing is preselected, so the type is always a deliberate choice.
export const BUDGET_TYPE_OPTIONS = [
  { value: 'DAILY', label: 'Daily', hint: 'Spend this amount each day, shared across all ad sets.' },
  { value: 'LIFETIME', label: 'Lifetime', hint: 'Spend this amount in total over the whole run, until the end date.' },
];

export function budgetAmountHint(budgetType, currency) {
  const unit = currency ? ` ${currency}` : '';
  if (budgetType === 'DAILY') return `Spent each day${unit}, shared across all ad sets.`;
  if (budgetType === 'LIFETIME') return `The total${unit} for the whole run, shared across all ad sets.`;
  return 'Choose a budget type first.';
}

// "₹2,000 per day" / "₹50,000 in total"
export function describeBudget(amount, budgetType, currency) {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : amount;
  return `${value} ${currency || ''} ${budgetType === 'LIFETIME' ? 'in total' : 'per day'}`.replace(/\s+/g, ' ').trim();
}

export default function BudgetFields({ idPrefix = 'budget', budgetType, onTypeChange, budgetAmount, onAmountChange, currency, disabled = false }) {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <fieldset className="min-w-[220px]" disabled={disabled}>
        <legend className="mb-1.5 text-sm font-medium text-gray-700">Budget type</legend>
        <div className="flex flex-col gap-1.5">
          {BUDGET_TYPE_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex cursor-pointer items-start gap-2 text-sm text-ink-900">
              <input
                type="radio"
                name={`${idPrefix}-type`}
                value={opt.value}
                className="mt-0.5"
                checked={budgetType === opt.value}
                onChange={() => onTypeChange(opt.value)}
                required
              />
              <span>
                {opt.label}
                <span className="block text-xs text-gray-400">{opt.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="w-48">
        <TextField
          id={`${idPrefix}-amount`}
          label={`Budget amount${currency ? ` (${currency})` : ''}`}
          type="number"
          min="0"
          step="0.01"
          value={budgetAmount}
          onChange={(e) => onAmountChange(e.target.value)}
          disabled={disabled}
          required
        />
        <p className="mt-1 text-xs text-gray-400">{budgetAmountHint(budgetType, null)}</p>
      </div>
    </div>
  );
}
