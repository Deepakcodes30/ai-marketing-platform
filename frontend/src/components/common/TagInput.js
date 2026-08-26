import { useState } from "react";

export default function TagInput({
  label,
  value = [],
  onChange,
  placeholder,
  maxTags = 10,
  disabled = false,
}) {
  const [draft, setDraft] = useState("");

  const addTag = () => {
    const tag = draft.trim();
    if (!tag || value.includes(tag) || value.length >= maxTags) return;
    onChange([...value, tag]);
    setDraft("");
  };

  const removeTag = (tag) => onChange(value.filter((t) => t !== tag));

  const handleKeyDown = (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag();
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-gray-700">{label}</label>
      <div
        className={`flex flex-wrap gap-2 rounded-lg border border-gray-300 p-2 ${
          disabled ? "bg-gray-100" : ""
        }`}>
        {value.map((tag) => (
          <span
            key={tag}
            className="flex items-center gap-1 rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-700">
            {tag}
            {!disabled && (
              <button
                type="button"
                onClick={() => removeTag(tag)}
                className="text-primary-400 hover:text-primary-700"
                aria-label={`Remove ${tag}`}>
                ×
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={addTag}
            placeholder={value.length === 0 ? placeholder : ""}
            className="min-w-[120px] flex-1 border-none bg-transparent text-sm outline-none"
          />
        )}
        {disabled && value.length === 0 && (
          <span className="text-sm text-gray-400">—</span>
        )}
      </div>
      {!disabled && (
        <p className="text-xs text-gray-400">
          Press Enter to add ({value.length}/{maxTags})
        </p>
      )}
    </div>
  );
}
