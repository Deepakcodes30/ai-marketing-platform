// What each slide will be, before any picture is made.
const label = (v) => String(v || '').replace(/_/g, ' ');
const ROLE = { product_identity: 'product', model_identity: 'model', brand_style: 'style', scene: 'scene', layout: 'layout' };

export default function StoryboardStep({ plan, busy, error, onGenerate, onAgain, onBack }) {
  const perSlide = plan.slideImagery === 'per_slide';
  const pictures = perSlide ? plan.storyboard.reduce((n, s) => n + (s.needsImage ? s.pictures || 1 : 0), 0) : null;
  return (
    <section aria-label="Storyboard">
      <h2 className="font-display text-lg font-semibold text-ink-900">Storyboard</h2>
      <p className="mt-1 text-sm text-gray-500">{plan.concept} {perSlide ? `${pictures} separate pictures will be made.` : 'The slides share one continuous design.'}</p>
      {(plan.warnings || []).filter((w) => /reference|artwork/.test(w)).map((w) => <p key={w} className="mt-2 text-xs text-amber-700">{w}</p>)}
      <ol className="mt-4 space-y-2">
        {plan.slides.map((s, i) => {
          const shot = perSlide ? plan.storyboard[i] : null;
          return (
            <li key={i} className="rounded-xl border border-gray-200 p-3">
              <p className="text-xs font-medium uppercase text-gray-500">{i + 1}. {label(s.role)} · {label(s.layout)}{shot && !shot.needsImage ? ' (drawn, no picture)' : ''}</p>
              <p className="text-sm font-medium text-ink-900">{s.headline}</p>
              <p className="text-xs text-gray-600">{s.visual}</p>
              {shot?.needsImage && <p className="mt-1 text-xs text-gray-500">Product: {label(shot.placement)}. Camera: {shot.view}.{shot.why?.length > 0 && ` Why: ${shot.why.join(', ')}.`}</p>}
              {shot?.composite && <p className="text-xs text-green-800">Your exact product artwork is placed into a generated scene.</p>}
              {shot?.uses && !shot.composite && <p className="text-xs text-gray-500">References used: {shot.uses.map((r) => ROLE[r]).join(', ')}.{shot.leftOut.length > 0 && ` Did not fit (limit of 3): ${shot.leftOut.map((x) => ROLE[x.role]).join(', ')}.`}</p>}
            </li>
          );
        })}
      </ol>
      {error && <p role="alert" className="mt-3 text-sm text-danger-700">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onGenerate} className="rounded-full bg-primary-500 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Working…' : 'Generate these slides'}</button>
        <button type="button" disabled={busy} onClick={onAgain} className="rounded-full border border-gray-300 px-4 py-2 text-sm">Plan again</button>
        <button type="button" disabled={busy} onClick={onBack} className="rounded-full px-4 py-2 text-sm text-gray-500">Back</button>
      </div>
    </section>
  );
}
