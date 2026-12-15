// AI Insights as plain functions: the conclusions of the Learning Loop and Content DNA, each with what the AI learned, the evidence, and one recommended
// action. Everything is read from what those systems already measured (the ledger, the scorecard, Content DNA); no sentence is made up and no number
// is projected. A seen-once idea is shown only as something worth testing, and a reversed or stale one is not shown at all.
import { platformFrom } from './ads';

const STATUS_RANK = { confirmed: 0, supported: 1 };
const when = (v) => { const t = new Date(v || 0).getTime(); return Number.isFinite(t) ? t : 0; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const pretty = (v) => { const s = String(v == null ? '' : v).replace(/[_-]+/g, ' ').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; };

export const DIMENSION_LABELS = { pillar: 'Content pillar', format: 'Format', hook: 'Hook', cta: 'Call to action', tone: 'Tone', topic: 'Topic', postingTime: 'Posting time', length: 'Length' };

// ------------------------------------------------------------------ content (Content DNA)
export const contentInsights = (dna) => {
  const claims = new Map(((dna && dna.learnings) || []).filter(Boolean).map((l) => [`${l.dimension}|${l.value}`, l]));
  return ((dna && dna.recommendations) || []).filter((r) => r && r.text).map((r) => {
    const l = claims.get(`${r.dimension}|${r.value}`);
    const ratio = num(r.versusRest); const n = num(r.n);
    const learned = (l && l.claim) || `${DIMENSION_LABELS[r.dimension] || pretty(r.dimension)}: ${pretty(r.value)} ${r.type === 'lean_into' ? 'performs better' : 'performs worse'} than your other posts.`;
    const evidence = [n !== null && `${plural(n, 'post', 'posts')} measured`, ratio !== null && `${ratio}x your other posts`].filter(Boolean).join(', ');
    return {
      id: `content:${r.dimension}:${r.value}`, area: 'Content', kind: r.type === 'lean_into' ? 'worked' : 'failed', learned, evidence: evidence || null,
      action: r.text, href: r.type === 'lean_into' ? '/content/create' : null, ctaLabel: r.type === 'lean_into' ? 'Create content' : null,
      note: r.steering ? 'New content already follows this.' : 'Not steering new content yet: it has to hold up in a later period.', steering: !!r.steering, rank: r.steering ? 0 : 2,
    };
  });
};

// ------------------------------------------------------------------ ads (Learning ledger)
const adsGoal = (claim) => `Use what has worked for me: ${claim}`.slice(0, 1000);
export const adsInsights = (ledger) => ((ledger && ledger.learnings) || [])
  .filter((l) => l && l.claim && STATUS_RANK[l.status] !== undefined && ['WORKED', 'FAILED'].includes(l.kind))
  .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || when(b.lastObservedAt) - when(a.lastObservedAt))
  .map((l) => {
    const platform = platformFrom(l.platform); const worked = l.kind === 'WORKED'; const periods = num(l.observations);
    const q = new URLSearchParams({ platform, goal: adsGoal(l.claim) });
    return {
      id: `ads:${l.id}`, area: platform === 'google' ? 'Google ads' : 'Meta ads', kind: worked ? 'worked' : 'failed', learned: l.claim,
      evidence: periods === null ? null : `Seen in ${plural(periods, 'independent 30-day period', 'independent 30-day periods')}${l.status === 'confirmed' ? ', and again later' : ''}`,
      action: worked ? 'Use this in your next campaign' : 'Avoid this in your next campaign',
      href: worked ? `/ads/campaigns?view=drafts&${q.toString()}` : null, ctaLabel: worked ? 'Create a campaign' : null,
      note: worked ? 'New campaigns already lean toward this.' : 'New campaigns are already told to avoid or downplay this.', steering: true, rank: l.status === 'confirmed' ? 0 : 1,
      source: l.source === 'experiment' ? 'Measured in a controlled test' : null,
    };
  });

// Seen once: not guidance, so never presented as learned. The honest action is to test it.
export const testIdeas = (ledger) => ((ledger && ledger.learnings) || []).filter((l) => l && l.claim && l.status === 'hypothesis').slice(0, 5).map((l) => ({
  id: `idea:${l.id}`, area: platformFrom(l.platform) === 'google' ? 'Google ads' : 'Meta ads', learned: l.claim, action: 'Worth testing before you rely on it', href: '/analytics/experiments', ctaLabel: 'Run an experiment',
}));

// ------------------------------------------------------------------ is it working
export const loopStatements = (score, dna) => [...((score && score.statements) || []), dna && dna.loop && dna.loop.statement].filter((s) => typeof s === 'string' && s.trim());

export const overview = ({ ledger, dna, score } = {}, { max = 10 } = {}) => {
  const all = [...adsInsights(ledger), ...contentInsights(dna)].sort((a, b) => a.rank - b.rank);
  return { items: all.slice(0, max), hidden: Math.max(0, all.length - max), ideas: testIdeas(ledger), statements: loopStatements(score, dna), headline: (dna && dna.headline) || null };
};
// The few insights Home shows: strongest first.
export const topInsights = (data, n = 3) => overview(data, { max: n }).items;

export const emptyText = 'Nothing learned yet. Insights appear once your posts and campaigns have enough real results behind them.';
