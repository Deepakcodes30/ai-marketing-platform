// The row of tabs at the top of an Admin section. `tabs` is [[key, label], ...].
export default function AdminTabs({ label, tabs, value, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex flex-wrap gap-2">
      {tabs.map(([key, words]) => (
        <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={value === key} onClick={() => onChange(key)}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${value === key ? 'border-primary-500 bg-primary-50 text-primary-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>{words}</button>
      ))}
    </div>
  );
}
