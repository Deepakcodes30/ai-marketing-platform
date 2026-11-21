import { useState } from 'react';
import Link from 'next/link';
import { useGetHealthScoresQuery, useCalculateHealthScoreMutation } from '../../store/api/marketingHealthScoreApi';
import Section from '../home/Section';
import { healthWhy } from '../../utils/healthWhy';

const TONE = { good: 'text-emerald-600', fair: 'text-amber-600', poor: 'text-danger-500' };
const BAR = { good: 'bg-emerald-500', fair: 'bg-amber-500', poor: 'bg-danger-500' };

const Group = ({ id, title, empty, items, children }) => (
  <div id={id}>
    <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
    {items.length === 0 ? <p className="mt-1 text-sm text-gray-400">{empty}</p> : <ul className="mt-1 flex flex-col gap-1.5">{items.map(children)}</ul>}
  </div>
);

// "Marketing Health: 78/100" with a "Why?" that opens strengths, weaknesses, changes and recommendations in place. It lives on Analytics → Overview; there is no
// separate Health destination in the navigation (the full page still exists under More).
export default function HealthBlock({ organizationId }) {
  const state = useGetHealthScoresQuery(organizationId, { skip: !organizationId });
  const [calculate, { isLoading: calculating, isError: calcFailed }] = useCalculateHealthScoreMutation();
  const [open, setOpen] = useState(false);
  const w = healthWhy(state.data && state.data.scores);
  return (
    <Section id="health" title={w ? w.headline : 'Marketing Health'} state={state} lines={2} empty={!w ? 'No score yet. It is calculated from your real data once there is enough of it.' : null} emptyAction={{ label: calculating ? 'Calculating…' : 'Calculate now', onClick: () => calculate(organizationId), disabled: calculating }}>
      {w && (
        <>
          <div className="mb-3 h-2 max-w-sm overflow-hidden rounded-full bg-gray-100" role="meter" aria-label="Marketing Health score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={w.score}><div className={`h-full rounded-full transition-all ${BAR[w.tone]}`} style={{ width: `${Math.max(0, Math.min(100, w.score))}%` }} /></div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className={`text-sm font-medium ${TONE[w.tone]}`}>{w.toneWord}</span>
            {w.change !== null && w.change !== 0 && <span className={`text-xs ${w.change > 0 ? 'text-emerald-600' : 'text-danger-500'}`}>{w.change > 0 ? '▲' : '▼'} {Math.abs(w.change)} since last time</span>}
            <span className="text-xs text-gray-400">Based on {w.basedOn} of 6 areas with enough data{w.date ? ` · ${w.date}` : ''}</span>
            <button type="button" id="health-why-toggle" aria-expanded={open} aria-controls="health-why" onClick={() => setOpen((o) => !o)} className="text-sm font-medium text-primary-600 hover:underline">{open ? 'Hide' : 'Why?'}</button>
          </div>
          {open && (
            <div id="health-why" className="mt-4 flex flex-col gap-5 border-l-2 border-gray-100 pl-4">
              <Group id="health-strengths" title="Strengths" empty="No area is at 70 or more yet." items={w.strengths}>{(s) => <li key={s.key} className="text-sm text-ink-900">{s.text}</li>}</Group>
              <Group id="health-weaknesses" title="Weaknesses" empty="Nothing is holding the score back." items={w.weaknesses}>{(s) => <li key={s.key} className="text-sm text-ink-900">{s.text}</li>}</Group>
              <Group id="health-changes" title="What changed" empty="Nothing to compare with yet. Changes show once there are two scores." items={w.changes}>{(c) => <li key={c.key} className={`text-sm ${c.delta > 0 ? 'text-emerald-700' : c.delta < 0 ? 'text-danger-600' : 'text-ink-900'}`}>{c.text}</li>}</Group>
              <Group id="health-recommendations" title="What to do" empty="No specific action to suggest right now." items={w.recommendations}>
                {(r) => <li key={r.key} className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-ink-900"><span>{r.text}</span><Link href={r.href} className="shrink-0 text-xs font-medium text-primary-600 hover:underline">{r.cta} →</Link></li>}
              </Group>
              {!w.targetsKnown && <p id="health-recalc-note" className="text-xs text-gray-400">This score was saved before targets were recorded with it. Recalculate to see what each area is measured against.</p>}
              <div className="flex items-center gap-3 border-t border-gray-100 pt-3">
                <button type="button" id="health-recalculate" disabled={calculating} onClick={() => calculate(organizationId)} className="text-sm font-medium text-primary-600 hover:underline disabled:opacity-50">{calculating ? 'Recalculating…' : 'Recalculate now'}</button>
                {calcFailed && <span className="text-xs text-danger-500">Could not recalculate. Try again.</span>}
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
