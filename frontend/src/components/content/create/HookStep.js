import { useState } from 'react';
import Part from './Part';
import { Notes } from '../QualityBadge';

// Social posts start from a hook: the generator offers several opening lines, the person picks one and can reword it, and the caption is written around it.
export default function HookStep({ options, notes, busy, error, onUse, onBack, onRegenerate }) {
  const [picked, setPicked] = useState(0);
  const [edits, setEdits] = useState({});
  const text = (i) => (edits[i] !== undefined ? edits[i] : options[i].text);
  return (
    <section aria-label="Choose a hook">
      <button type="button" onClick={onBack} className="text-sm text-primary-600 hover:underline">← Change the brief</button>
      <h2 className="mt-3 font-display text-lg font-semibold text-ink-900">Pick an opening line</h2>
      <p className="mt-1 text-sm text-gray-500">The caption will be written around it. You can reword it first.</p>
      <Notes notes={notes} />
      <ul className="mt-4 flex flex-col gap-2" id="hooks" role="radiogroup" aria-label="Hooks">
        {options.map((o, i) => (
          <li key={i}>
            <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm ${picked === i ? 'border-primary-300 bg-primary-50' : 'border-gray-100 bg-white'}`}>
              <input type="radio" name="hook" checked={picked === i} onChange={() => setPicked(i)} className="mt-1" />
              <span className="min-w-0 flex-1"><span className="text-xs uppercase tracking-wide text-gray-400">{o.type}{o.repeatsRecent ? ' · similar to a recent hook' : ''}</span><span className="mt-0.5 block text-ink-900">{text(i)}</span>{o.unsupportedClaims?.length > 0 && text(i) === o.text && <span data-unsupported className="mt-1 block text-xs text-amber-700">Mentions {o.unsupportedClaims.map((c) => `"${c.text}"`).join(', ')}, which is not in your product facts. Reword it before using it.</span>}</span>
            </label>
          </li>
        ))}
      </ul>
      <Part id="hook" label="Hook" hint="Edit it if you like" value={text(picked)} rows={2} max={500} onChange={(v) => setEdits((e) => ({ ...e, [picked]: v }))} />
      {error && <p role="alert" className="mt-3 text-sm text-danger-500">{error}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="button" disabled={busy || !text(picked).trim()} onClick={() => onUse(options[picked], text(picked))} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-medium text-white hover:bg-primary-600 disabled:opacity-50">{busy ? 'Writing the caption…' : 'Use this hook'}</button>
        <button type="button" disabled={busy} onClick={onRegenerate} className="text-sm font-medium text-primary-600 hover:underline">Show different hooks</button>
      </div>
    </section>
  );
}
