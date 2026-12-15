// Ads -> Creative as plain functions. It turns the reports the Creative DNA, Creative Intelligence and Optimization pages already produce into sentences a
// person can act on. Nothing is invented: every sentence names a value the report found, and the evidence (average ROAS or CTR) is the report's own numbers.
// A comparison is only made when the report holds a group to compare with.
import { platformFrom } from './ads';

export const THEME_LABELS = { price_discount: 'Price and discount', urgency_scarcity: 'Urgency and scarcity', social_proof: 'Social proof', feature_benefit: 'Feature and benefit', question_curiosity: 'Question and curiosity', brand_authority: 'Brand and authority', direct_cta: 'Direct call to action' };
const pretty = (v) => { const s = String(v).replace(/[_-]+/g, ' ').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
const lower = (v) => pretty(v).toLowerCase();

// [attribute key, column on the Meta report, sentence for the winning value, label used in "create more like this"]
const META = [
  ['hook', 'winningHook', (v) => `${pretty(v)} hooks are outperforming your other hooks`, 'hook'],
  ['format', 'winningFormat', (v) => `${pretty(v)} creative is performing best`, 'format'],
  ['angle', null, (v) => `The ${lower(v)} message angle works best`, 'message angle'],
  ['emotion', 'winningEmotion', (v) => `${pretty(v)} messaging gets the strongest results`, 'emotion'],
  ['offer', null, (v) => (String(v) === 'none' ? 'Plain product ads are beating promotions' : `${pretty(v)} offers perform best`), 'offer'],
  ['placement', null, (v) => `${pretty(v)} placement performs best`, 'placement'],
  ['audience', 'winningAudience', (v) => `${pretty(v)} audiences respond best`, 'audience'],
  ['ctaCategory', 'winningCtaCategory', (v) => `${pretty(v)} calls to action work best`, 'call to action'],
  ['lengthCategory', 'winningLengthCategory', (v) => `${pretty(v)}-length ads work best`, 'length'],
  ['funnelStage', 'winningFunnelStage', (v) => `${pretty(v)}-stage ads perform best`, 'funnel stage'],
];
const GOOGLE = [
  ['headlineTheme', 'winningHeadlineTheme', (v) => `${THEME_LABELS[v] || pretty(v)} headlines perform best`, 'headline theme'],
  ['descriptionAngle', 'winningDescriptionAngle', (v) => `${pretty(v)} descriptions perform best`, 'description angle'],
  ['hasNumbers', 'winningHasNumbers', (v) => (String(v) === 'true' ? 'Headlines with numbers perform best' : 'Headlines without numbers perform best'), 'numbers in headlines'],
  ['hasPrice', 'winningHasPrice', (v) => (String(v) === 'true' ? 'Ads that show a price perform best' : 'Ads without a price perform best'), 'price in ads'],
  ['lengthCategory', 'winningLengthCategory', (v) => `${pretty(v)} headlines perform best`, 'headline length'],
];
const MAX_FINDINGS = 6;

const number = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const x2 = (n) => `${n.toFixed(2)}x`;
const pct = (n) => `${n.toFixed(2)}%`;
const weighted = (groups, key) => { let w = 0; let s = 0; for (const g of groups) { const v = number(g[key]); if (v === null) continue; const c = number(g.count) || 1; w += c; s += v * c; } return w > 0 ? s / w : null; };

// "average ROAS 3.2x against 1.4x for the rest" - only when the report has another group to compare with; otherwise just the winner's own figure.
export const evidenceFor = (stat, winnerValue) => {
  if (!stat || !Array.isArray(stat.groups)) return null;
  const win = stat.groups.find((g) => String(g.value) === String(winnerValue)); if (!win) return null;
  const rest = stat.groups.filter((g) => g !== win);
  for (const [key, label, fmt] of [['avgRoas', 'ROAS', x2], ['avgCtr', 'CTR', pct]]) {
    const own = number(win[key]); if (own === null) continue;
    const other = weighted(rest, key);
    return other !== null ? `Average ${label} ${fmt(own)}, against ${fmt(other)} for the rest` : `Average ${label} ${fmt(own)} across ${win.count} ads`;
  }
  return null;
};

const winnerOf = (stat) => { const w = stat && stat.winner; if (w === null || w === undefined || w === '') return null; return typeof w === 'object' ? (w.value ?? null) : w; };

// What the latest report says is working, as sentences, best-evidenced attributes first in a fixed, readable order.
export const findings = (platform, report) => {
  if (!report) return [];
  const defs = platformFrom(platform) === 'google' ? GOOGLE : META;
  const stats = report.supportingStats || {};
  const out = [];
  for (const [attr, column, sentence, label] of defs) {
    let value = winnerOf(stats[attr]);
    if ((value === null || value === undefined) && column && report[column] !== null && report[column] !== undefined && report[column] !== '') value = report[column];
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'boolean' || ['true', 'false'].includes(String(value))) { /* kept as a string for the sentence */ }
    out.push({ key: attr, value: String(value), label, text: sentence(value), evidence: evidenceFor(stats[attr], value) });
    if (out.length === MAX_FINDINGS) break;
  }
  return out;
};

export const reportLine = (report) => {
  if (!report) return null;
  const n = number(report.adsAnalyzedCount); const d = report.createdAt ? new Date(report.createdAt) : null;
  const when = d && !Number.isNaN(d.getTime()) ? ` Updated ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.` : '';
  return n === null ? null : `Based on ${n} ${n === 1 ? 'ad' : 'ads'} with real results.${when}`;
};

// ------------------------------------------------------------------ best ads (the insight layer)
const tags = (platform, a) => (platformFrom(platform) === 'google'
  ? [a.headlineTheme && (THEME_LABELS[a.headlineTheme] || pretty(a.headlineTheme)), a.hasPrice && 'Shows a price', a.hasNumbers && 'Has numbers']
  : [a.hook && pretty(a.hook), a.format && pretty(a.format), a.emotion && pretty(a.emotion)]).filter(Boolean);
export const topAds = (platform, rows, n = 3) => (Array.isArray(rows) ? rows : [])
  .filter((r) => r && r.performance && (number(r.performance.roas) !== null || number(r.performance.ctr) !== null))
  .map((r) => ({ name: r.adName || 'Ad', campaign: r.campaignName || null, roas: number(r.performance.roas), ctr: number(r.performance.ctr), tags: tags(platform, r.attributes || {}) }))
  .sort((a, b) => (b.roas ?? -1) - (a.roas ?? -1) || (b.ctr ?? -1) - (a.ctr ?? -1))
  .slice(0, n);
export const adMetrics = (a) => [a.roas !== null && `ROAS ${x2(a.roas)}`, a.ctr !== null && `CTR ${pct(a.ctr)}`].filter(Boolean).join(' · ');

// ------------------------------------------------------------------ create more like this
export const createMoreGoal = (platform, items) => {
  if (!items || items.length === 0) return null;
  const parts = items.map((f) => `${f.label}: ${f.key === 'offer' && f.value === 'none' ? 'no specific offer' : (THEME_LABELS[f.value] || lower(f.value))}`);
  return `Make more ads like my best performers (${parts.join(', ')})`.slice(0, 1000);
};
export const createMoreHref = (platform, items) => {
  const goal = createMoreGoal(platform, items); const q = new URLSearchParams({ platform: platformFrom(platform) });
  if (goal) q.set('goal', goal);
  return `/ads/campaigns?view=drafts&${q.toString()}`;
};

// ------------------------------------------------------------------ the action layer
export const proposedActions = (platform, actions) => (Array.isArray(actions) ? actions : [])
  .filter((a) => a && a.status === 'proposed' && (platformFrom(platform) === 'google' ? a.platform === 'google' : a.platform !== 'google'));

// What the page should say when there is nothing to show yet, and what the one button will do.
export const emptyState = ({ report, rows }) => {
  if (report) return null;
  const analyzed = Array.isArray(rows) ? rows.length : 0;
  return analyzed > 0
    ? `${analyzed} ${analyzed === 1 ? 'ad is' : 'ads are'} analyzed, but there is not enough real performance data for a clear pattern yet.`
    : 'Nothing learned yet. Once your campaigns have run, update this page and the AI will tell you what is working.';
};
