import { useState } from "react";

export default function ColorSwatchInput({
  label,
  value = [],
  onChange,
  max = 6,
  disabled = false,
}) {
  const [draft, setDraft] = useState("#5B4FE5");

  const addColor = () => {
    if (disabled || value.length >= max || value.includes(draft)) return;
    onChange([...value, draft]);
  };

  const removeColor = (color) => {
    if (disabled) return;
    onChange(value.filter((c) => c !== color));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((color) => (
          <button
            type="button"
            key={color}
            onClick={() => removeColor(color)}
            disabled={disabled}
            title={disabled ? color : `${color} — click to remove`}
            className={`h-9 w-9 rounded-lg border border-gray-200 ${
              disabled ? "cursor-default" : ""
            }`}
            style={{ backgroundColor: color }}
          />
        ))}
        {!disabled && value.length < max && (
          <div className="flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 p-1.5">
            <input
              type="color"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="h-7 w-7 cursor-pointer border-none bg-transparent p-0"
              aria-label="Pick a color"
            />
            <button
              type="button"
              onClick={addColor}
              className="px-1.5 text-xs font-medium text-primary-600 hover:text-primary-700">
              Add
            </button>
          </div>
        )}
        {disabled && value.length === 0 && (
          <span className="text-sm text-gray-400">—</span>
        )}
      </div>
      {!disabled && (
        <p className="text-xs text-gray-400">
          {value.length}/{max} colours
        </p>
      )}
    </div>
  );
}
