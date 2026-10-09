import Link from 'next/link';
import { useGetHealthScoresQuery } from '../../store/api/marketingHealthScoreApi';
import { healthSummary } from '../../utils/home';
import Section from './Section';

const TONE = { good: 'text-emerald-600', fair: 'text-amber-600', poor: 'text-danger-500' };
const TONE_WORD = { good: 'Healthy', fair: 'Fair', poor: 'Needs work' };

// A compact reading of the Marketing Health Score. "Why?" opens the full breakdown in Analytics.
export default function Health({ organizationId }) {
  const state = useGetHealthScoresQuery(organizationId, { skip: !organizationId });
  const h = healthSummary(state.currentData?.scores);
  return (
    <Section id="health" title="Marketing health" state={state} lines={2} empty={!h ? 'No score yet. It is calculated from your real data once there is enough of it.' : null}>
      {h && (
        <>
          <div className="flex items-baseline gap-2">
            <span className={`font-display text-4xl font-bold ${TONE[h.tone]}`}>{h.score}</span>
            <span className="text-sm text-gray-400">/ 100 · {TONE_WORD[h.tone]}</span>
            {h.change !== null && h.change !== 0 && <span className={`text-xs ${h.change > 0 ? 'text-emerald-600' : 'text-danger-500'}`}>{h.change > 0 ? '▲' : '▼'} {Math.abs(h.change)} since last time</span>}
          </div>
          {(h.weakest || h.strongest) && (
            <p className="mt-2 text-sm text-gray-500">
              {h.strongest && <>Strongest: {h.strongest.label} ({h.strongest.score}). </>}
              {h.weakest && <>Weakest: {h.weakest.label} ({h.weakest.score}).</>}
            </p>
          )}
          <p className="mt-1 text-xs text-gray-400">Based on {h.basedOn} of 6 areas with enough data.</p>
          <Link href="/analytics#health" className="mt-2 inline-block text-xs font-medium text-primary-600 hover:underline">Why? →</Link>
        </>
      )}
    </Section>
  );
}
