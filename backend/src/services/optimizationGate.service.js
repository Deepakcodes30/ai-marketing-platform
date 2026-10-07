const { OptimizationAction, CampaignAnomaly } = require('../models');

// WHEN may the optimizer change a campaign? Not whenever a number moves.
// A campaign that is changed on day 2, day 3 and day 4 never produces stable data, so the optimizer is judging the effect of its own last change, not the campaign.
// Two ideas, enforced here in plain code the AI cannot talk its way past:
//   OBSERVATION WINDOW  after launch (the learning period) and after every change, the campaign is left alone and only observed. Evidence is counted from the end of
//                       the last disturbance, never from before it.
//   MINIMUM EVIDENCE    each kind of change needs enough undisturbed data first: days, spend, impressions, clicks, conversions, and, for a change made because a number
//                       moved, a statistical test showing the move is unlikely to be chance.
const DAY_MS = 86400000;
const LEARNING_PERIOD_DAYS = 7; // Meta's own learning phase is about a week or ~50 optimisation events; a new campaign is only observed for this long
const SIGNIFICANCE_ALPHA = 0.05;

// cooldownDays: undisturbed time required after the last change before another change of this kind. minSpendBudgets: spend since the last disturbance, as a multiple of
// the daily budget (so it scales with the account's currency and size). requiresSignificance: the change is a reaction to a detected movement, so the movement must be real.
const THRESHOLDS = {
  any_change: { label: 'Any change', cooldownDays: 3, minDays: 5, minImpressions: 3000, minClicks: 100, minSpendBudgets: 3, minConversions: 0, requiresSignificance: false },
  pause_ad: { label: 'Pause an ad', cooldownDays: 3, minDays: 5, minImpressions: 3000, minClicks: 100, minSpendBudgets: 3, minConversions: 0, requiresSignificance: true },
  refresh_creative: { label: 'Refresh creative', cooldownDays: 5, minDays: 7, minImpressions: 5000, minClicks: 100, minSpendBudgets: 3, minConversions: 0, requiresSignificance: true },
  launch_replacement: { label: 'Replace an ad', cooldownDays: 5, minDays: 7, minImpressions: 5000, minClicks: 100, minSpendBudgets: 3, minConversions: 0, requiresSignificance: true },
  increase_budget: { label: 'Increase budget', cooldownDays: 7, minDays: 7, minImpressions: 5000, minClicks: 200, minSpendBudgets: 5, minConversions: 30, requiresSignificance: false },
  decrease_budget: { label: 'Decrease budget', cooldownDays: 7, minDays: 7, minImpressions: 5000, minClicks: 100, minSpendBudgets: 5, minConversions: 15, requiresSignificance: false },
  shift_budget: { label: 'Shift budget', cooldownDays: 7, minDays: 7, minImpressions: 5000, minClicks: 200, minSpendBudgets: 5, minConversions: 30, requiresSignificance: false },
};
// Checking tracking or doing nothing changes nothing, so nothing is required first.
const UNGATED = ['investigate_tracking', 'no_action_needed'];

const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const dateText = (d) => new Date(d).toISOString().slice(0, 10);

// ---------------------------------------------------------------- statistics

// Standard normal CDF (Abramowitz-Stegun 7.1.26 erf approximation, error < 1.5e-7).
const normalCdf = (z) => {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
};
const twoSidedP = (z) => 2 * (1 - normalCdf(Math.abs(z)));

// Did a rate (successes per trials) really change between two periods? Two-proportion z-test.
const twoProportionTest = (x1, n1, x2, n2) => {
  if (!(n1 > 0) || !(n2 > 0) || x1 + x2 < 5) return { testable: false };
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return { testable: false };
  const z = (x2 / n2 - x1 / n1) / se;
  return { testable: true, z, p: twoSidedP(z), previousRate: x1 / n1, currentRate: x2 / n2 };
};

// Did the rate of events per unit of exposure (conversions per unit of spend) really change? Conditional test: given the total events, the share that fell in the
// second period is binomial under "no change".
const poissonRateTest = (c1, e1, c2, e2) => {
  const n = c1 + c2;
  if (!(e1 > 0) || !(e2 > 0) || n < 10) return { testable: false };
  const p0 = e2 / (e1 + e2);
  const sd = Math.sqrt(n * p0 * (1 - p0));
  if (!(sd > 0)) return { testable: false };
  const z = (c2 - n * p0) / sd;
  return { testable: true, z, p: twoSidedP(z), previousRate: c1 / e1, currentRate: c2 / e2 };
};

const sumOf = (rows) => rows.reduce((a, r) => ({ spend: a.spend + r.spend, impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks, conversions: a.conversions + r.conversions, revenue: a.revenue + (r.revenue || 0) }), { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 });

// The same first-half / second-half split the monitoring comparison uses.
const splitHalves = (series) => {
  const mid = Math.floor(series.length / 2);
  return { previous: sumOf(series.slice(0, mid)), current: sumOf(series.slice(mid)) };
};

// Is the movement that raised this anomaly statistically real? null when the anomaly type is not a movement (budget pacing, tracking).
const significanceFor = (anomalyType, series) => {
  const { previous: a, current: b } = splitHalves(series || []);
  let test = null;
  let label = null;
  if (anomalyType === 'ctr_drop' || anomalyType === 'creative_fatigue') { test = twoProportionTest(a.clicks, a.impressions, b.clicks, b.impressions); label = 'click-through rate'; }
  else if (anomalyType === 'conversion_drop') { test = twoProportionTest(a.conversions, a.clicks, b.conversions, b.clicks); label = 'conversion rate'; }
  else if (anomalyType === 'cpa_spike') { test = poissonRateTest(a.conversions, a.spend, b.conversions, b.spend); label = 'conversions per unit of spend'; }
  if (!test) return null;
  if (!test.testable) return { label, testable: false, significant: false, note: `Too few events to tell a real change in ${label} from chance.` };
  // The anomaly describes a worsening, so only a move in the worsening direction counts.
  const worsened = test.z < 0;
  const significant = worsened && test.p < SIGNIFICANCE_ALPHA;
  return {
    label, testable: true, z: Number(test.z.toFixed(2)), p: Number(test.p.toFixed(4)), significant,
    note: significant ? `Statistically significant (p = ${test.p.toFixed(3)}): the change in ${label} is very unlikely to be chance.` : `Could easily be chance (p = ${test.p.toFixed(2)}): the change in ${label} is not strong enough to act on.`,
  };
};

// ---------------------------------------------------------------- what has already been done to the campaign

// launchAt: when it started delivering (the earliest of its start time, when we first saw it, and its first recorded data). lastChange: the latest change the optimizer made.
const loadChangeHistory = async (campaign, platform, series) => {
  const candidates = [campaign.startTime, campaign.createdAt, series?.[0]?.at].filter(Boolean).map((d) => new Date(d).getTime()).filter((n) => !Number.isNaN(n));
  const launchAt = candidates.length ? new Date(Math.min(...candidates)) : null;
  const filter = platform === 'google' ? { googleCampaignId: campaign.id } : { campaignId: campaign.id };
  const last = await OptimizationAction.findOne({
    where: { organizationId: campaign.organizationId, platform, status: 'executed' },
    include: [{ model: CampaignAnomaly, as: 'anomaly', required: true, where: filter, attributes: ['id'] }],
    order: [['executedAt', 'DESC']],
  });
  return { launchAt, lastChange: last?.executedAt ? { at: new Date(last.executedAt), actionType: last.actionType, actionId: last.id } : null };
};

// Only data collected AFTER the last disturbance counts as evidence.
const measureStable = (series, since) => {
  const rows = (series || []).filter((r) => !since || new Date(r.at).getTime() >= since.getTime());
  return { days: rows.length, ...sumOf(rows) };
};

// ---------------------------------------------------------------- the gate

// action: a key of THRESHOLDS (or an ungated action). Returns whether a change of that kind may be recommended or executed now, and why not.
//   state: allowed | observing (inside an observation window) | insufficient (not enough evidence yet) | not_significant (the movement may be chance)
const evaluateGate = ({ action = 'any_change', anomalyType = null, now = new Date(), history, series, configuredBudget = 0 }) => {
  if (UNGATED.includes(action)) return { action, state: 'allowed', allowed: true, checks: [], reasons: [], summary: 'This does not change the campaign, so nothing is required first.' };
  const t = THRESHOLDS[action] || THRESHOLDS.any_change;
  const launchAt = history?.launchAt || null;
  const lastChange = history?.lastChange || null;
  const reasons = [];

  // observation window: the later of "learning period over" and "cooldown after the last change is over"
  const learningEnds = launchAt ? new Date(launchAt.getTime() + LEARNING_PERIOD_DAYS * DAY_MS) : null;
  const cooldownEnds = lastChange ? new Date(lastChange.at.getTime() + t.cooldownDays * DAY_MS) : null;
  const candidates = [learningEnds, cooldownEnds].filter(Boolean);
  const observingUntil = candidates.length ? new Date(Math.max(...candidates.map((d) => d.getTime()))) : null;
  const observing = observingUntil && observingUntil.getTime() > now.getTime();
  if (observing) {
    const why = cooldownEnds && cooldownEnds.getTime() === observingUntil.getTime()
      ? `The last change (${(THRESHOLDS[lastChange.actionType]?.label || lastChange.actionType).toLowerCase()}) was made on ${dateText(lastChange.at)}, and a change like this needs ${t.cooldownDays} undisturbed days before the next one`
      : `The campaign launched on ${dateText(launchAt)} and is still in its ${LEARNING_PERIOD_DAYS}-day learning period`;
    reasons.push(`${why}. It is only being observed until ${dateText(observingUntil)}.`);
  }

  // minimum evidence, counted from the end of the last disturbance
  const since = [launchAt, lastChange?.at].filter(Boolean).sort((a, b) => b - a)[0] || null;
  const stable = measureStable(series, since);
  const budgetSpend = configuredBudget > 0 ? configuredBudget * t.minSpendBudgets : null;
  const checks = [
    { key: 'days', label: 'Days of undisturbed data', have: stable.days, need: t.minDays, met: stable.days >= t.minDays },
    { key: 'impressions', label: 'Impressions', have: stable.impressions, need: t.minImpressions, met: stable.impressions >= t.minImpressions },
    { key: 'clicks', label: 'Clicks', have: stable.clicks, need: t.minClicks, met: stable.clicks >= t.minClicks },
    { key: 'spend', label: `Spend (${t.minSpendBudgets}x the daily budget)`, have: Math.round(stable.spend * 100) / 100, need: budgetSpend, met: budgetSpend == null ? null : stable.spend >= budgetSpend },
    ...(t.minConversions ? [{ key: 'conversions', label: 'Conversions', have: stable.conversions, need: t.minConversions, met: stable.conversions >= t.minConversions }] : []),
  ];
  const unmet = checks.filter((c) => c.met === false);
  if (unmet.length) reasons.push(`Not enough undisturbed evidence yet: ${unmet.map((c) => `${c.label.toLowerCase()} ${fmt(c.have)} of ${fmt(c.need)}`).join(', ')}.`);

  // significance, only for a change that reacts to a detected movement
  const significance = t.requiresSignificance && anomalyType ? significanceFor(anomalyType, series) : null;
  const notSignificant = Boolean(significance) && !significance.significant;
  if (notSignificant && !observing && !unmet.length) reasons.push(significance.note);

  const state = observing ? 'observing' : unmet.length ? 'insufficient' : notSignificant ? 'not_significant' : 'allowed';
  return {
    action, label: t.label, state, allowed: state === 'allowed', checks, significance, reasons,
    observingUntil: observing ? observingUntil : null, stableSince: since, lastChange,
    summary: state === 'allowed' ? `${t.label}: the evidence threshold is met.` : reasons.join(' '),
  };
};

// Everything the gate needs for one campaign, read fresh.
const gateForCampaign = async ({ campaign, platform, action, anomalyType, monitoring, evaluation, now }) => {
  // evidence is counted on real days (see dailySeries); a campaign with no daily data yet has no evidence yet
  const series = evaluation?.daily || monitoring?.daily || evaluation?.series || monitoring?.series || [];
  const history = await loadChangeHistory(campaign, platform, series);
  const configuredBudget = evaluation?.configuredBudget ?? 0;
  const gate = evaluateGate({ action, anomalyType, now, history, series, configuredBudget });
  if (UNGATED.includes(action)) return gate;
  // A running experiment owns its campaign: changing the budget or pausing an ad mid-test would invalidate the result, so nothing is changed until it finishes.
  const experiment = await require('./experiment.service').runningForCampaign(platform === 'google' ? 'google' : 'meta', campaign.id);
  if (!experiment) return gate;
  const why = `The experiment "${experiment.name}" is running in this campaign (since ${dateText(experiment.startedAt)}). Changing the campaign now would invalidate its result, so nothing is changed until it concludes (at the latest ${dateText(experiment.endsBy)}).`;
  return { ...gate, state: 'observing', allowed: false, experiment, observingUntil: experiment.endsBy, reasons: [why, ...gate.reasons], summary: why, checks: [{ key: 'experiment', label: 'No experiment running', have: 1, need: 0, met: false }, ...gate.checks] };
};

// A compact copy for storing and showing.
const summariseGate = (gate) => ({
  action: gate.action, label: gate.label, state: gate.state, allowed: gate.allowed, summary: gate.summary,
  observingUntil: gate.observingUntil || null, experiment: gate.experiment || null, stableSince: gate.stableSince || null, lastChange: gate.lastChange || null, checks: gate.checks, significance: gate.significance || null,
});

module.exports = { THRESHOLDS, UNGATED, LEARNING_PERIOD_DAYS, SIGNIFICANCE_ALPHA, normalCdf, twoSidedP, twoProportionTest, poissonRateTest, splitHalves, significanceFor, loadChangeHistory, measureStable, evaluateGate, gateForCampaign, summariseGate };
