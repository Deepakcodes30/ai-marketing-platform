export default function MultiSelectChips({
  label,
  options,
  value = [],
  onChange,
  max = 6,
  disabled = false,
}) {
  const toggle = (option) => {
    if (disabled) return;
    if (value.includes(option)) {
      onChange(value.filter((v) => v !== option));
    } else if (value.length < max) {
      onChange([...value, option]);
    }
  };

  const visibleOptions = disabled
    ? options.filter((option) => value.includes(option))
    : options;

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">{label}</label>
      <div className="flex flex-wrap gap-2">
        {visibleOptions.map((option) => {
          const selected = value.includes(option);
          return (
            <button
              type="button"
              key={option}
              onClick={() => toggle(option)}
              disabled={disabled}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                selected
                  ? "border-primary-500 bg-primary-500 text-white"
                  : "border-gray-300 bg-white text-gray-600 hover:border-primary-300"
              } ${disabled ? "cursor-default" : ""}`}>
              {option}
            </button>
          );
        })}
        {disabled && value.length === 0 && (
          <span className="text-sm text-gray-400">—</span>
        )}
      </div>
      {!disabled && <p className="text-xs text-gray-400">Choose up to {max}</p>}
    </div>
  );
}
