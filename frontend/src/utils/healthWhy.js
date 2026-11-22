// "Why is my Marketing Health this number?" as plain functions over the scores the existing health-scores endpoint already returns (newest first).
// Nothing is estimated and no scoring rule is copied here: every line is read from a stored score or its supportingData, and the targets (pillars, posts, ROAS,
// conversion, leads) are the ones the backend stored with that score (supportingData.targets). A score saved before targets were stored gets no target-based advice
// until it is recalculated. A dimension without enough data is said to be without data, never zero.
import { scoreTone } from './home';

const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const day = (v) => { const d = new Date(v || ''); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };

export const HEALTH_AREAS = [
  { key: 'content', field: 'contentScore', label: 'Content' },
  { key: 'ads', field: 'adsScore', label: 'Ads' },
  { key: 'conversion', field: 'conversionScore', label: 'Conversion' },
  { key: 'retention', field: 'retentionScore', label: 'Retention' },
  { key: 'brand', field: 'brandScore', label: 'Brand' },
  { key: 'acquisition', field: 'customerAcquisitionScore', label: 'Customer acquisition' },
];
export const TONE_WORD = { good: 'Healthy', fair: 'Fair', poor: 'Needs work' };
export const STRONG_AT = 70;

// What to do about one area, from its own numbers. Each item says what was measured and where to go to change it.
const adviceFor = (key, sd) => {
  const d = sd || {}; const out = []; const t = d.targets || null; const target = (k) => (t ? num(t[k]) : null);
  if (key === 'content') {
    const c = d.content || {}; const pillars = num(c.pillarCount); const posts = num(c.publishedCount);
    if (pillars !== null && target('pillars') !== null && pillars < target('pillars')) out.push({ text: `You have ${plural(pillars, 'content pillar', 'content pillars')}. ${target('pillars')} or more gives your content a clear shape.`, href: '/content-pillars', cta: 'Content pillars' });
    if (posts !== null && target('postsPerMonth') !== null && posts < target('postsPerMonth')) out.push({ text: `${plural(posts, 'post', 'posts')} published in the last 30 days. ${target('postsPerMonth')} or more counts as a steady rhythm.`, href: '/content/create', cta: 'Create content' });
  }
  if (key === 'ads') {
    const a = d.ads || {}; const roas = num(a.roas); const anomalies = (num(a.highAnomalies) || 0) + (num(a.mediumAnomalies) || 0);
    if (roas !== null && target('roas') !== null && roas < target('roas')) out.push({ text: `Return on ad spend is ${roas.toFixed(2)}x. ${target('roas')}x or more is treated as healthy.`, href: '/ads/insights', cta: 'Ad insights' });
    if (anomalies > 0) out.push({ text: `${plural(anomalies, 'unusual change in your ads is', 'unusual changes in your ads are')} still open and lowering this score.`, href: '/ads/insights', cta: 'Ad insights' });
    if (a.hasCreativeDna === false && a.hasGoogleAdDna === false) out.push({ text: 'The AI has not learned from your ads yet. Running Creative Insights adds to this score.', href: '/ads/creative', cta: 'Creative insights' });
  }
  if (key === 'conversion') {
    const c = d.conversion || {}; const r = num(c.conversionRate);
    if (r !== null && target('conversionRate') !== null && r < target('conversionRate')) out.push({ text: `Your ads convert ${r.toFixed(2)}% of clicks. ${target('conversionRate')}% or more is treated as healthy.`, href: '/analytics/ads', cta: 'Ads analytics' });
  }
  if (key === 'brand') {
    const b = d.brand || {}; const filled = num(b.filledFields); const total = num(b.totalFields);
    if (filled !== null && total !== null && filled < total) out.push({ text: `${filled} of ${total} brand details are filled in. Completing the rest tells the AI who you are.`, href: '/settings?view=brand', cta: 'Brand' });
  }
  if (key === 'acquisition') {
    const q = d.customerAcquisition || {}; const leads = num(q.leadCount);
    if (leads !== null && target('leadsPerMonth') !== null && leads < target('leadsPerMonth')) out.push({ text: `${plural(leads, 'lead', 'leads')} in the last 30 days. ${target('leadsPerMonth')} or more scores in full.`, href: '/inbox', cta: 'Inbox' });
    if (q.hasConversions === false) out.push({ text: 'No conversions are being recorded yet, so acquisition cannot be fully measured.', href: '/analytics/ads', cta: 'Ads analytics' });
  }
  return out;
};

const noDataReason = (key, sd) => {
  if (key === 'retention') return 'Retention cannot be measured yet. Its data source has not been built.';
  if (key === 'ads' || key === 'conversion') return 'Not enough data yet. This appears once an ad account has results.';
  return 'Not enough data yet.';
};

export const healthWhy = (scores) => {
  const list = Array.isArray(scores) ? scores : []; const latest = list[0];
  const overall = latest ? num(latest.overallScore) : null;
  if (overall === null) return null;
  const prev = list[1] || null; const prevOverall = prev ? num(prev.overallScore) : null;
  const sd = latest.supportingData || {};
  const areas = HEALTH_AREAS.map((a) => {
    const score = num(latest[a.field]); const before = prev ? num(prev[a.field]) : null;
    return { key: a.key, label: a.label, score, before, change: score !== null && before !== null ? score - before : null };
  });
  const known = areas.filter((a) => a.score !== null);
  const strengths = known.filter((a) => a.score >= STRONG_AT).sort((a, b) => b.score - a.score).map((a) => ({ key: a.key, label: a.label, score: a.score, text: `${a.label} is strong at ${a.score}.` }));
  const weak = known.filter((a) => a.score < STRONG_AT).sort((a, b) => a.score - b.score).map((a) => ({ key: a.key, label: a.label, score: a.score, text: `${a.label} is ${a.score < 40 ? 'low' : 'fair'} at ${a.score}.` }));
  const missing = areas.filter((a) => a.score === null).map((a) => ({ key: a.key, label: a.label, score: null, text: `${a.label}: ${noDataReason(a.key, sd)}` }));
  const changes = [];
  if (prevOverall !== null) {
    const diff = overall - prevOverall;
    changes.push({ key: 'overall', text: diff === 0 ? `Overall is unchanged at ${overall} since ${day(prev.createdAt) || 'the last score'}.` : `Overall ${diff > 0 ? 'rose' : 'fell'} ${Math.abs(diff)} (${prevOverall} to ${overall}) since ${day(prev.createdAt) || 'the last score'}.`, delta: diff });
    areas.filter((a) => a.change !== null && a.change !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).forEach((a) => changes.push({ key: a.key, text: `${a.label} ${a.change > 0 ? 'rose' : 'fell'} ${Math.abs(a.change)} (${a.before} to ${a.score}).`, delta: a.change }));
  }
  // Lowest areas first, so the first recommendation is about the weakest part.
  const order = [...known].sort((a, b) => a.score - b.score).map((a) => a.key); // areas without data are explained under weaknesses, not advised on
  const recommendations = order.flatMap((k) => adviceFor(k, sd).map((r, i) => ({ key: `${k}-${i}`, area: areas.find((a) => a.key === k).label, ...r }))).slice(0, 5);
  return {
    score: overall, tone: scoreTone(overall), toneWord: TONE_WORD[scoreTone(overall)], date: day(latest.createdAt), headline: `Marketing Health: ${overall}/100`,
    basedOn: sd.dimensionsIncludedInOverall != null ? sd.dimensionsIncludedInOverall : known.length,
    change: prevOverall === null ? null : overall - prevOverall,
    targetsKnown: !!(sd.targets && typeof sd.targets === 'object'),
    areas, strengths, weaknesses: [...weak, ...missing], changes, recommendations, hasPrevious: prevOverall !== null,
  };
};
