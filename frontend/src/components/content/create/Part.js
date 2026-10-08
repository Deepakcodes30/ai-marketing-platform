// One labelled part of the generated content. Editable parts are plain text boxes; read-only parts say why.
export default function Part({ id, label, hint, value, onChange, rows = 2, max, readOnly, children }) {
  return (
    <div className="mt-4" data-part={id}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`part-${id}`} className="font-display text-sm font-semibold text-ink-900">{label}</label>
        {hint && <span className="text-xs text-gray-400">{hint}</span>}
      </div>
      {children || (
        <textarea id={`part-${id}`} rows={rows} value={value} maxLength={max} readOnly={readOnly} onChange={(e) => onChange && onChange(e.target.value)}
          className={`mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-ink-900 outline-none focus:ring-2 focus:ring-primary-400 ${readOnly ? 'border-gray-100 bg-gray-50' : 'border-gray-200 bg-white'}`} />
      )}
    </div>
  );
}
