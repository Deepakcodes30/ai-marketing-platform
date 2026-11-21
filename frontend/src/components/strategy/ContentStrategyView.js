const Block = ({ title, children, wide }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <p className="text-sm font-medium text-ink-900">{title}</p>
    {children}
  </div>
);

// The content section of a Strategy version.
export default function ContentStrategyView({ strategy: s }) {
  if (!s) return null;
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <Block title="Content mix">
        <div className="mt-2 flex flex-col gap-1.5">
          {(s.contentMix || []).map((m, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary-500" style={{ width: `${m.percentage}%` }} /></div>
              <span className="w-32 shrink-0 text-xs text-gray-600">{m.pillar} ({m.percentage}%)</span>
            </div>
          ))}
        </div>
      </Block>
      <Block title="Frequency"><p className="mt-1 text-sm text-gray-600">{s.frequency}</p></Block>
      <Block title="Platform plans">
        <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
          {(s.platformPlans || []).map((p, i) => <li key={i}><span className="font-medium text-ink-900">{p.platform}:</span> {p.plan}</li>)}
        </ul>
      </Block>
      <Block title="Best times to post">
        <ul className="mt-1 flex flex-col gap-1.5 text-sm text-gray-600">
          {(s.bestTimesToPost || []).map((t, i) => <li key={i}><span className="font-medium text-ink-900">{t.platform}:</span> {t.times}</li>)}
        </ul>
        <p className="mt-1.5 text-xs text-gray-400">General best-practice unless your own post results say otherwise.</p>
      </Block>
      <Block title="Format types by pillar" wide>
        <div className="mt-1 flex flex-wrap gap-2">
          {(s.formatTypes || []).map((f, i) => (
            <span key={i} className="rounded-lg bg-gray-50 px-3 py-1.5 text-xs text-gray-600"><span className="font-medium text-ink-900">{f.pillar}:</span> {(f.formats || []).join(', ')}</span>
          ))}
        </div>
      </Block>
      <Block title="Repurposing plan" wide><p className="mt-1 text-sm text-gray-600">{s.repurposingPlan}</p></Block>
    </div>
  );
}
