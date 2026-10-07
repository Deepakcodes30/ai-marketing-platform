// Was this campaign better than the ones before it? - answered fairly, and only when the data can support an answer.
//
// Fairness rules:
//   - Every campaign is compared over the SAME stretch of its life: its first 14 days of actually serving (the first day with impressions - a campaign created paused may not
//     serve for days). Comparing a mature campaign's lifetime to a brand-new one's first week would flatter or punish it for age alone.
//   - The baseline is the account's earlier campaigns of the same channel type. A campaign whose goal is KNOWN to differ is excluded; one whose goal is unknown is included and
//     the verdict says so.
//   - The metric follows the goal: sales -> return on ad spend (cost per conversion when there is no conversion value), leads -> cost per conversion, traffic -> cost per click.
//
// Honesty rules:
//   - A difference must beat NOISE. Each metric is a ratio built on a count of events (conversions or clicks), whose relative error is about 1/sqrt(count). The log of the ratio
//     of two such metrics has a standard error of sqrt(1/n1 + 1/n2); a verdict of BETTER or WORSE needs |z| >= 2 AND a 10% difference. Otherwise it is SIMILAR (both sides have
//     plenty of data and no real difference) or INCONCLUSIVE (too little data to say).
//   - Fewer than two comparable earlier campaigns, or too few events: INCONCLUSIVE - never a guess. Too early (under 14 serving days): PENDING.
//   - This is NOT a randomized test. Budget, season, competition and the account's own learning can all differ between campaigns, so the verdict carries those caveats and is never
//     a claim that anything CAUSED the result.
// Thresholds are this app's own judgement.

const THRESHOLDS = {
  WINDOW_DAYS: 14,
  LOOKBACK_DAYS: 120,
  MIN_BASELINES: 2,
  MAX_BASELINES: 5,
  MIN_CONVERSIONS: 10, // for metrics built on conversions
  MIN_CLICKS: 100, // for metrics built on clicks
  Z_CUTOFF: 2,
  MIN_REL_DIFF: 0.1,
};

const num = (v) => Number(v || 0);
const round = (v, d = 2) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const DAY = 864e5;
const addDays = (dateStr, n) => new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);

// Google's daily rows (campaign + segments.date) -> a clean, date-sorted series.
const parseDailyRows = (results) => {
  const by = new Map();
  for (const r of results || []) {
    const date = r.segments?.date;
    if (!date) continue;
    const t = by.get(date) || { date, impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 };
    t.impressions += num(r.metrics?.impressions);
    t.clicks += num(r.metrics?.clicks);
    t.cost += num(r.metrics?.costMicros) / 1e6;
    t.conversions += num(r.metrics?.conversions);
    t.value += num(r.metrics?.conversionsValue);
    by.set(date, t);
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
};

// The first day the campaign actually showed (impressions > 0).
const firstServingDate = (days) => days.find((d) => d.impressions > 0)?.date || null;

// The campaign's first N serving days. `daysAvailable` is how many of them have actually happened (data runs up to `lastDate`).
const windowMetrics = (days, n = THRESHOLDS.WINDOW_DAYS, lastDate = null) => {
  const start = firstServingDate(days);
  if (!start) return { start: null, end: null, daysAvailable: 0, impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 };
  const end = addDays(start, n - 1);
  const inside = days.filter((d) => d.date >= start && d.date <= end);
  const through = lastDate && lastDate < end ? lastDate : end;
  const daysAvailable = Math.max(0, Math.round((new Date(`${through}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / DAY) + 1);
  const sum = (k) => inside.reduce((t, d) => t + d[k], 0);
  return { start, end, daysAvailable: Math.min(daysAvailable, n), impressions: sum('impressions'), clicks: sum('clicks'), cost: sum('cost'), conversions: sum('conversions'), value: sum('value') };
};

const pool = (list) => list.reduce((t, m) => ({ impressions: t.impressions + m.impressions, clicks: t.clicks + m.clicks, cost: t.cost + m.cost, conversions: t.conversions + m.conversions, value: t.value + m.value }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 });

const METRICS = {
  roas: { name: 'roas', label: 'return on ad spend', higherIsBetter: true, countKey: 'conversions', minCount: THRESHOLDS.MIN_CONVERSIONS, value: (m) => (m.cost > 0 && m.value > 0 ? m.value / m.cost : null) },
  cpa: { name: 'cpa', label: 'cost per conversion', higherIsBetter: false, countKey: 'conversions', minCount: THRESHOLDS.MIN_CONVERSIONS, value: (m) => (m.conversions > 0 ? m.cost / m.conversions : null) },
  cpc: { name: 'cpc', label: 'cost per click', higherIsBetter: false, countKey: 'clicks', minCount: THRESHOLDS.MIN_CLICKS, value: (m) => (m.clicks > 0 ? m.cost / m.clicks : null) },
};

// The metric the goal is judged on. Sales prefer return on ad spend, but only if BOTH sides have conversion value - otherwise cost per conversion.
const chooseMetric = (goal, campaign, baseline) => {
  const g = String(goal || '').toUpperCase();
  if (g === 'SALES' && METRICS.roas.value(campaign) != null && METRICS.roas.value(baseline) != null) return METRICS.roas;
  if (g === 'SALES' || g === 'LEADS') return METRICS.cpa;
  if (g === 'TRAFFIC') return METRICS.cpc;
  return campaign.conversions > 0 && baseline.conversions > 0 ? METRICS.cpa : METRICS.cpc;
};

const CAVEATS = [
  'This is not a randomized test: budget, season, competition and the account\'s own learning can differ between campaigns, so it shows what happened - not what caused it.',
  `Every campaign is compared over its first ${THRESHOLDS.WINDOW_DAYS} days of actually serving.`,
];

// Which earlier campaigns make a fair baseline. `candidates`: [{ id, name, firstServing, goal|null, metrics }] (metrics = windowMetrics).
const selectBaselines = ({ candidates, campaign, goal }) => {
  const used = [];
  const excluded = [];
  for (const c of [...candidates].sort((a, b) => String(b.firstServing).localeCompare(String(a.firstServing)))) {
    if (!c.firstServing) excluded.push({ id: c.id, reason: 'never served' });
    else if (c.firstServing >= campaign.firstServing) excluded.push({ id: c.id, reason: 'started serving after this campaign' });
    else if (c.metrics.daysAvailable < THRESHOLDS.WINDOW_DAYS) excluded.push({ id: c.id, reason: `fewer than ${THRESHOLDS.WINDOW_DAYS} serving days` });
    else if (c.goal && goal && String(c.goal).toUpperCase() !== String(goal).toUpperCase()) excluded.push({ id: c.id, reason: `a different goal (${c.goal})` });
    else if (used.length >= THRESHOLDS.MAX_BASELINES) excluded.push({ id: c.id, reason: 'older than the five most recent' });
    else used.push(c);
  }
  return { used, excluded, goalUnknownCount: used.filter((c) => !c.goal).length };
};

// The verdict. `campaign` and each baseline are windowMetrics. Returns the numbers behind it, so a person can check.
const judge = ({ goal, campaign, baselines, goalUnknownCount = 0 }) => {
  const caveats = [...CAVEATS];
  const base = { goal: goal || null, window: { start: campaign.start, end: campaign.end, daysAvailable: campaign.daysAvailable }, baselines: baselines.length, caveats };
  if (!campaign.start) return { ...base, verdict: 'PENDING', reasons: ['The campaign has not started serving yet.'] };
  if (campaign.daysAvailable < THRESHOLDS.WINDOW_DAYS) return { ...base, verdict: 'PENDING', reasons: [`Only ${campaign.daysAvailable} of its first ${THRESHOLDS.WINDOW_DAYS} serving days have happened - too early to judge.`] };
  if (baselines.length < THRESHOLDS.MIN_BASELINES) return { ...base, verdict: 'INCONCLUSIVE', reasons: [`Only ${baselines.length} comparable earlier campaign${baselines.length === 1 ? '' : 's'} with ${THRESHOLDS.WINDOW_DAYS} serving days - at least ${THRESHOLDS.MIN_BASELINES} are needed for a fair baseline.`] };
  const pooled = pool(baselines);
  const metric = chooseMetric(goal, campaign, pooled);
  const cv = metric.value(campaign);
  const bv = metric.value(pooled);
  const nC = campaign[metric.countKey];
  const nB = pooled[metric.countKey];
  const detail = { metric: metric.name, metricLabel: metric.label, campaignValue: round(cv, 3), baselineValue: round(bv, 3), campaignEvents: round(nC, 1), baselineEvents: round(nB, 1) };
  if (goalUnknownCount > 0) caveats.push(`${goalUnknownCount} of the baseline campaigns have no recorded goal, so they may not be like-for-like.`);
  if (cv == null || bv == null) return { ...base, ...detail, verdict: 'INCONCLUSIVE', reasons: [`There is no ${metric.label} to compare yet.`] };
  if (nC < metric.minCount || nB < metric.minCount) return { ...base, ...detail, verdict: 'INCONCLUSIVE', reasons: [`Too few ${metric.countKey} to separate a real difference from chance: ${round(nC, 1)} here and ${round(nB, 1)} in the baseline; ${metric.minCount}+ are needed on each side.`] };
  const adj = metric.higherIsBetter ? cv / bv : bv / cv; // > 1 always means "better"
  const z = Math.log(adj) / Math.sqrt(1 / nC + 1 / nB);
  const relDiff = adj - 1;
  let verdict = 'SIMILAR';
  if (z >= THRESHOLDS.Z_CUTOFF && relDiff >= THRESHOLDS.MIN_REL_DIFF) verdict = 'BETTER';
  else if (z <= -THRESHOLDS.Z_CUTOFF && relDiff <= -THRESHOLDS.MIN_REL_DIFF / (1 + THRESHOLDS.MIN_REL_DIFF)) verdict = 'WORSE';
  const pct = Math.round(Math.abs(relDiff) * 100);
  const reasons = [verdict === 'SIMILAR'
    ? `${metric.label} was within the range chance alone could produce (${pct}% ${relDiff >= 0 ? 'better' : 'worse'}, z = ${round(z, 1)}).`
    : `${metric.label} was ${pct}% ${verdict === 'BETTER' ? 'better' : 'worse'} than the baseline, beyond what chance explains (z = ${round(z, 1)}).`];
  return { ...base, ...detail, verdict, z: round(z, 2), relDiff: round(relDiff, 3), reasons };
};

module.exports = { CAVEATS, THRESHOLDS, parseDailyRows, firstServingDate, windowMetrics, pool, chooseMetric, selectBaselines, judge, addDays };
