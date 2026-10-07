// The statistics behind an experiment. Pure functions - no database, no clock except what is passed in - so the rules for "who won" can be tested exhaustively.
//
// Design: variant 0 is the CONTROL. Every challenger is compared with it on ONE pre-declared metric (the metric is fixed when the experiment is created, never chosen after
// seeing the data). A challenger wins only if it is better than the control AND the difference is statistically real. Three protections against fooling ourselves:
//   1. Minimum evidence per variant (days, impressions, events) before anything may be called.
//   2. Several challengers = several comparisons, so the bar is split between them (Bonferroni): alpha / number of challengers.
//   3. Looking repeatedly at a running test inflates false winners, so before the planned end the bar is much stricter (EARLY_ALPHA); only at the end does the normal bar apply.
// A test that reaches its end without a real difference is INCONCLUSIVE - and that is a result, not a failure. Nothing is learned from it, and nothing is claimed.

const { twoProportionTest, poissonRateTest } = require('./optimizationGate.service');

const ALPHA = 0.05;
const EARLY_ALPHA = 0.01;
const METRICS = {
  ctr: { label: 'click-through rate', eventLabel: 'clicks', events: 'clicks' },
  cvr: { label: 'conversion rate', eventLabel: 'conversions', events: 'conversions' },
  cpa: { label: 'conversions per unit of spend', eventLabel: 'conversions', events: 'conversions' },
};
// Defaults, by metric: what a variant must have before the test is judged.
const DEFAULTS = {
  ctr: { minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 30 },
  cvr: { minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 20 },
  cpa: { minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 20 },
};

const num = (v) => Number(v || 0);
const fmtP = (p) => (p < 0.0001 ? 'p < 0.0001' : `p = ${p}`);
const rateOf = (metric, m) => {
  if (metric === 'ctr') return m.impressions > 0 ? m.clicks / m.impressions : 0;
  if (metric === 'cvr') return m.clicks > 0 ? m.conversions / m.clicks : 0;
  return m.spend > 0 ? m.conversions / m.spend : 0;
};
// A comparison of control (a) with challenger (b). z > 0 means the challenger is higher.
const compare = (metric, a, b) => {
  if (metric === 'ctr') return twoProportionTest(a.clicks, a.impressions, b.clicks, b.impressions);
  if (metric === 'cvr') return twoProportionTest(a.conversions, a.clicks, b.conversions, b.clicks);
  return poissonRateTest(a.conversions, a.spend, b.conversions, b.spend);
};

const daysBetween = (a, b) => (new Date(b).getTime() - new Date(a).getTime()) / 864e5;

// variants: [{ id, label, value, isControl, impressions, clicks, conversions, spend }] with the control first.
const evaluate = ({ metric, variants, startedAt, now = new Date(), minDays, maxDays, minImpressions, minEvents }) => {
  const def = METRICS[metric];
  if (!def) throw new Error(`Unknown metric "${metric}"`);
  const elapsed = Math.max(0, daysBetween(startedAt, now));
  const atEnd = elapsed >= maxDays;
  const control = variants.find((v) => v.isControl) || variants[0];
  const challengers = variants.filter((v) => v !== control);

  const perVariant = variants.map((v) => ({
    id: v.id, label: v.label, value: v.value, isControl: v === control,
    impressions: num(v.impressions), clicks: num(v.clicks), conversions: num(v.conversions), spend: num(v.spend),
    rate: rateOf(metric, { impressions: num(v.impressions), clicks: num(v.clicks), conversions: num(v.conversions), spend: num(v.spend) }),
  }));
  const needs = [
    { key: 'days', label: 'Days running', have: Math.floor(elapsed), need: minDays, met: elapsed >= minDays },
    ...perVariant.map((v) => ({ key: `impressions:${v.id}`, label: `${v.label}: impressions`, have: v.impressions, need: minImpressions, met: v.impressions >= minImpressions })),
    ...perVariant.map((v) => ({ key: `events:${v.id}`, label: `${v.label}: ${def.eventLabel}`, have: metric === 'ctr' ? v.clicks : v.conversions, need: minEvents, met: (metric === 'ctr' ? v.clicks : v.conversions) >= minEvents })),
  ];
  const unmet = needs.filter((n) => !n.met);
  const alpha = (atEnd ? ALPHA : EARLY_ALPHA) / Math.max(1, challengers.length);

  const base = { metric, metricLabel: def.label, alpha, atEnd, elapsedDays: Math.floor(elapsed), variants: perVariant, needs };
  const cmpFor = (ch) => {
    const c = perVariant.find((p) => p.id === control.id);
    const x = perVariant.find((p) => p.id === ch.id);
    const t = compare(metric, c, x);
    return { id: ch.id, label: ch.label, testable: Boolean(t.testable), z: t.testable ? Number(t.z.toFixed(2)) : null, p: t.testable ? Number(t.p.toFixed(4)) : null, lift: c.rate > 0 ? Number(((x.rate - c.rate) / c.rate).toFixed(4)) : null, better: t.testable && t.z > 0 && t.p < alpha, worse: t.testable && t.z < 0 && t.p < alpha };
  };

  // not enough evidence yet: keep running - unless time is up, which is itself a verdict
  if (unmet.length) {
    if (atEnd) return { ...base, state: 'concluded', outcome: 'inconclusive', comparisons: challengers.map(cmpFor), summary: `The test ran its full ${maxDays} days and never gathered enough data (${unmet.map((n) => `${n.label.toLowerCase()} ${n.have} of ${n.need}`).join(', ')}). No winner can be called.` };
    return { ...base, state: 'running', outcome: null, comparisons: [], summary: `Still gathering evidence: ${unmet.map((n) => `${n.label.toLowerCase()} ${n.have} of ${n.need}`).join(', ')}.` };
  }

  const comparisons = challengers.map(cmpFor);
  const winners = comparisons.filter((c) => c.better).sort((a, b) => b.lift - a.lift);
  if (winners.length) {
    const w = winners[0];
    return { ...base, state: 'concluded', outcome: 'winner', winnerId: w.id, comparisons, summary: `"${w.label}" beat the control on ${def.label} by ${(w.lift * 100).toFixed(1)}% (${fmtP(w.p)}, bar ${alpha.toFixed(4)}).` };
  }
  const beaten = comparisons.filter((c) => c.worse);
  if (beaten.length && beaten.length === comparisons.length) {
    return { ...base, state: 'concluded', outcome: 'control_holds', winnerId: control.id, comparisons, summary: `Every challenger did significantly worse than the control on ${def.label}. The control stays.` };
  }
  if (atEnd) return { ...base, state: 'concluded', outcome: 'inconclusive', comparisons, summary: `After ${maxDays} days there is no real difference in ${def.label} between the variants. Nothing is claimed.` };
  return { ...base, state: 'running', outcome: null, comparisons, summary: `Enough data to look, but no variant is clearly ahead yet (the bar before the planned end is deliberately strict: p < ${alpha.toFixed(4)}).` };
};

module.exports = { fmtP, ALPHA, EARLY_ALPHA, METRICS, DEFAULTS, rateOf, compare, evaluate };
