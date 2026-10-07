const { CampaignOptimizationReview, CampaignAnomaly, MetaCampaign, GoogleCampaign } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { fmt } = require('./recommendationEvidence.service');
const gates = require('./optimizationGate.service');

// An optimizer that always finds something to change is not trustworthy. Every reviewed campaign ends in exactly one recorded outcome:
//   no_action          the checks ran and nothing needs changing - shown WITH the numbers that say so
//   action_recommended at least one real issue needs a decision
//   observing          inside an observation window (the learning period after launch, or the cooldown after the last change). Nothing is recommended or changed; evidence is
//                      only being collected. This protects a campaign from being changed again and again before any change has had time to show its effect.
//   insufficient_data  the observation window is over but there is not yet enough undisturbed data to judge. Deliberately NOT "no action": a campaign nobody can judge
//                      yet must never be called healthy.
const OUTCOMES = ['no_action', 'action_recommended', 'observing', 'insufficient_data'];

const pct = (n) => `${n > 0 ? '+' : ''}${fmt(n, 0)}%`;
const num = (n, d = 2) => fmt(n, d);

const compare = (c, label, { unit = '', digits = 2 } = {}) => (c?.percentChange == null ? null : `${label} ${num(c.previous, digits)}${unit} to ${num(c.current, digits)}${unit} (${pct(c.percentChange)})`);
// "stable" only when it is; a large move in the GOOD direction is called improved, anything else inside the alert thresholds is within normal range.
const steadiness = (c, higherIsBetter) => {
  const change = c.percentChange;
  if (Math.abs(change) <= 10) return 'stable';
  return (higherIsBetter ? change > 0 : change < 0) ? 'improved' : 'within normal range';
};

// The same rules that detect anomalies, restated as visible checks. Statuses: ok, attention (an anomaly fired), watch (worth noting but not enough alone to act), unknown (not enough data to check).
const buildChecks = (evaluation, foundTypes) => {
  const found = new Set(foundTypes);
  const e = evaluation || {};
  const cmp = e.comparison || {};
  const checks = [];
  const add = (key, label, status, detail) => checks.push({ key, label, status, detail });

  const cpaText = compare(cmp.cpa, 'CPA');
  if (found.has('cpa_spike')) add('cpa', 'CPA', 'attention', `CPA rose: ${cpaText}.`);
  else if (cpaText) add('cpa', 'CPA', 'ok', `CPA ${steadiness(cmp.cpa, false)}: ${cpaText}.`);
  else add('cpa', 'CPA', 'unknown', 'Not enough conversions in both halves of the period to compare CPA.');

  const roasText = compare(cmp.roas, 'ROAS', { unit: 'x' });
  if (roasText) {
    if (cmp.roas.percentChange <= -25) add('roas', 'ROAS', 'watch', `ROAS fell: ${roasText}. Watching it; a fall alone is not yet a reason to change anything.`);
    else add('roas', 'ROAS', 'ok', `ROAS ${steadiness(cmp.roas, true)}: ${roasText}.`);
  }

  const ctrText = compare(cmp.ctr, 'CTR', { unit: '%' });
  if (found.has('ctr_drop')) add('ctr', 'CTR', 'attention', `CTR dropped: ${ctrText}.`);
  else if (ctrText) add('ctr', 'CTR', 'ok', `CTR ${steadiness(cmp.ctr, true)}: ${ctrText}.`);
  else add('ctr', 'CTR', 'unknown', 'Not enough data to compare CTR.');

  const crText = compare(cmp.conversionRate, 'Conversion rate', { unit: '%' });
  if (found.has('conversion_drop')) add('conversion_rate', 'Conversion rate', 'attention', `Conversion rate dropped: ${crText}.`);
  else if (crText) add('conversion_rate', 'Conversion rate', 'ok', `Conversion rate ${steadiness(cmp.conversionRate, true)}: ${crText}.`);

  if (cmp.frequency?.current != null) {
    if (found.has('creative_fatigue')) add('fatigue', 'Creative fatigue', 'attention', `Frequency ${num(cmp.frequency.current)} with CTR falling: the audience is seeing the same ads too often.`);
    else add('fatigue', 'Creative fatigue', 'ok', `No creative fatigue (frequency ${num(cmp.frequency.current)}).`);
  }

  if (found.has('tracking_problem')) add('tracking', 'Tracking', 'attention', `${fmt(e.clicks || 0)} clicks but no conversions recorded: possible tracking problem.`);
  else if ((e.conversions || 0) > 0) add('tracking', 'Tracking', 'ok', `Conversions are being recorded (${fmt(e.conversions)}).`);
  else add('tracking', 'Tracking', 'unknown', 'No conversions recorded yet, and too few clicks to say tracking is broken.');

  if (found.has('budget_underspend') || found.has('budget_capped')) {
    const ratio = e.configuredBudget > 0 ? e.avgDailySpend / e.configuredBudget : null;
    add('pacing', 'Budget pacing', 'attention', `Spending ${ratio != null ? fmt(ratio * 100, 0) : '?'}% of the daily budget (${num(e.avgDailySpend)} of ${num(e.configuredBudget)}).`);
  } else if (e.configuredBudget > 0 && e.avgDailySpend > 0) {
    add('pacing', 'Budget pacing', 'ok', `Budget pacing normal: spending ${fmt((e.avgDailySpend / e.configuredBudget) * 100, 0)}% of the daily budget.`);
  }

  add('anomalies', 'Anomalies', found.size ? 'attention' : 'ok', found.size ? `${found.size} anomal${found.size === 1 ? 'y' : 'ies'} detected.` : 'No significant anomaly.');
  return checks;
};

// activeAnomalies: this campaign's active anomaly rows. An anomaly the AI looked at and answered "no action needed" is reviewed, not outstanding.
const decideOutcome = ({ gate, checks, activeAnomalies }) => {
  if (gate?.state === 'observing') {
    const held = activeAnomalies.length;
    return {
      outcome: 'observing',
      headline: `Observing. No changes will be recommended until ${new Date(gate.observingUntil).toISOString().slice(0, 10)}.`,
      reason: `${gate.summary}${held ? ` ${held} signal${held === 1 ? ' was' : 's were'} noticed and are being held until the window ends, because acting on them now would disturb the data they need.` : ''}`,
    };
  }
  if (gate?.state === 'insufficient') {
    return {
      outcome: 'insufficient_data',
      headline: 'Not enough undisturbed data yet to judge this campaign.',
      reason: `${gate.summary} Nothing is recommended, and nothing is called healthy, until there is enough.`,
    };
  }
  // A change the gate is holding back (not enough evidence for THAT kind of change yet) is neither outstanding nor "no action": it is waiting.
  const waiting = activeAnomalies.filter((a) => a.recommendationDetail?.held);
  const outstanding = activeAnomalies.filter((a) => a.recommendedAction !== 'no_action_needed' && !a.recommendationDetail?.held);
  if (outstanding.length) {
    const preparing = outstanding.some((a) => !a.recommendationText);
    return {
      outcome: 'action_recommended',
      headline: `${outstanding.length} issue${outstanding.length === 1 ? '' : 's'} need${outstanding.length === 1 ? 's' : ''} a decision${preparing ? ' (a recommendation is being prepared)' : ''}.`,
      reason: outstanding.map((a) => a.explanation).join(' '),
    };
  }
  if (waiting.length) {
    return {
      outcome: 'observing',
      headline: `Holding off: ${waiting.length} possible change${waiting.length === 1 ? ' is' : 's are'} waiting for enough evidence.`,
      reason: waiting.map((a) => a.recommendationDetail.held.gate?.summary || a.recommendationDetail.gate?.summary).filter(Boolean).join(' '),
    };
  }
  const reviewed = activeAnomalies.filter((a) => a.recommendedAction === 'no_action_needed');
  const lines = [`${checks.filter((c) => c.status === 'ok').map((c) => c.label).join(', ')} checked and normal.`];
  const watch = checks.filter((c) => c.status === 'watch');
  if (watch.length) lines.push(`Being watched: ${watch.map((c) => c.label).join(', ')}.`);
  if (reviewed.length) lines.push(`A signal was flagged and reviewed; the AI recommended changing nothing: ${reviewed.map((a) => a.recommendationText).join(' ')}`);
  return { outcome: 'no_action', headline: 'Campaign performing normally. No optimization recommended.', reason: lines.join(' ') };
};

const keyFor = (platform, campaignId) => `${platform}:${campaignId}`;

const activeAnomaliesFor = (organizationId, platform, campaignId) =>
  CampaignAnomaly.findAll({ where: { organizationId, platform, status: 'active', ...(platform === 'google' ? { googleCampaignId: campaignId } : { campaignId }) } });

// Writes the campaign's latest review. outcome_since moves only when the OUTCOME changes, so "no action since 3 Oct" stays true across daily re-checks.
const upsertReview = async ({ organizationId, platform, campaignId, decision, checks, stats }) => {
  const now = new Date();
  const campaignKey = keyFor(platform, campaignId);
  const existing = await CampaignOptimizationReview.findOne({ where: { organizationId, campaignKey } });
  const values = {
    outcome: decision.outcome, headline: decision.headline, reason: decision.reason, checks, stats, reviewedAt: now,
    outcomeSince: existing && existing.outcome === decision.outcome ? existing.outcomeSince : now,
  };
  if (existing) return existing.update(values);
  return CampaignOptimizationReview.create({
    organizationId, platform, campaignKey, campaignId: platform === 'meta' ? campaignId : null, googleCampaignId: platform === 'google' ? campaignId : null, ...values,
  });
};

const recordReview = async ({ campaign, platform, evaluation, foundTypes }) => {
  const activeAnomalies = await activeAnomaliesFor(campaign.organizationId, platform, campaign.id);
  const checks = buildChecks(evaluation, foundTypes);
  const gate = gates.summariseGate(await gates.gateForCampaign({ campaign, platform, action: 'any_change', evaluation }));
  const decision = decideOutcome({ gate, checks, activeAnomalies });
  const stats = { days: evaluation.days, clicks: evaluation.clicks, conversions: evaluation.conversions, avgDailySpend: evaluation.avgDailySpend, gate };
  return upsertReview({ organizationId: campaign.organizationId, platform, campaignId: campaign.id, decision, checks, stats });
};

// After a recommendation is written (it may be "no action needed"), the stored outcome is recalculated from the same stored checks - no new detection run.
const refreshOutcome = async (anomaly) => {
  const platform = anomaly.platform;
  const campaignId = platform === 'google' ? anomaly.googleCampaignId : anomaly.campaignId;
  const review = await CampaignOptimizationReview.findOne({ where: { organizationId: anomaly.organizationId, campaignKey: keyFor(platform, campaignId) } });
  if (!review) return null;
  const activeAnomalies = await activeAnomaliesFor(anomaly.organizationId, platform, campaignId);
  const decision = decideOutcome({ gate: review.stats?.gate, checks: review.checks, activeAnomalies });
  return upsertReview({ organizationId: anomaly.organizationId, platform, campaignId, decision, checks: review.checks, stats: review.stats });
};

const listReviews = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await CampaignOptimizationReview.findAll({ where: { organizationId }, order: [['reviewedAt', 'DESC']] });
  const [meta, google, anomalies] = await Promise.all([
    MetaCampaign.findAll({ where: { organizationId }, attributes: ['id', 'name'] }),
    GoogleCampaign.findAll({ where: { organizationId }, attributes: ['id', 'name'] }),
    CampaignAnomaly.findAll({ where: { organizationId, status: 'active' } }),
  ]);
  const names = { meta: new Map(meta.map((c) => [c.id, c.name])), google: new Map(google.map((c) => [c.id, c.name])) };
  const reviews = rows.map((r) => {
    const id = r.platform === 'google' ? r.googleCampaignId : r.campaignId;
    const issues = anomalies
      .filter((a) => a.platform === r.platform && (r.platform === 'google' ? a.googleCampaignId : a.campaignId) === id && a.recommendedAction !== 'no_action_needed')
      .map((a) => ({ id: a.id, type: a.type, severity: a.severity, explanation: a.explanation, recommendationText: a.recommendationText, recommendedAction: a.recommendedAction, recommendationDetail: a.recommendationDetail }));
    return {
      id: r.id, platform: r.platform, campaignId: id, campaignName: names[r.platform].get(id) || 'Deleted campaign',
      outcome: r.outcome, outcomeSince: r.outcomeSince, reviewedAt: r.reviewedAt, headline: r.headline, reason: r.reason, checks: r.checks, stats: r.stats,
      issues: r.outcome === 'action_recommended' ? issues : [],
    };
  });
  const summary = Object.fromEntries(OUTCOMES.map((o) => [o, reviews.filter((r) => r.outcome === o).length]));
  return { reviews, summary };
};

module.exports = { OUTCOMES, buildChecks, decideOutcome, recordReview, refreshOutcome, listReviews };
