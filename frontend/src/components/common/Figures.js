// A handful of numbers shown as numbers: a label, a large value, nothing around them. No box per figure - the figures are one group, so the group is the only
// thing that is set apart (by whitespace). A value that is not known says "Not yet" in quiet type instead of a zero.
export default function Figures({ items, id, className = 'grid-cols-2 sm:grid-cols-4', attr = 'data-tile' }) {
  return (
    <dl id={id} className={`grid gap-x-6 gap-y-5 ${className}`}>
      {items.map((t) => (
        <div key={t.key} {...{ [attr]: t.key }}>
          <dt className="text-sm text-gray-500">{t.label}</dt>
          <dd className="tabular mt-1 font-display text-3xl font-bold tracking-tight text-ink-900">{t.value === null || t.value === undefined ? <span className="text-sm font-normal text-gray-400">Not yet</span> : t.value}</dd>
        </div>
      ))}
    </dl>
  );
}
