// Did an optimization action help? For each executed action that touched ONE campaign, compare that campaign's 7 days after with its 7 days before - then correct for what the
// account's other campaigns did over the same days (so a seasonal rise or fall isn't credited to the action).
//
// This is far better than looking at a before/after alone, but it is still not an experiment: the other campaigns are not identical, and nothing here proves the action caused the change.
// A result is withheld when another change touched the same campaign in the window, when the after-period is incomplete, or when there are too few results to beat chance.
const { Op } = require('sequelize');
const AppError = require('../errors/AppError');
const {
  OptimizationAction, ActionOutcome, MetaAd, MetaAdSet, MetaCampaign, GoogleAd, GoogleAdGroup, GoogleCampaign, GoogleAdAccount, CampaignAnomaly,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const metaDaily = require('./metaDailySync.service');
const assess = require('./campaignAssessment.service');
const { searchAll } = require('./googleReportingSync.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const T = { WINDOW: 7, MIN_CONVERSIONS: 10, MIN_CLICKS: 100, Z_CUTOFF: 2, MIN_REL_DIFF: 0.1, MAX_CONTROLS: 5, MIN_CONTROLS: 1 };
const CAVEATS = [
  'Before-and-after, corrected by the account\'s other campaigns. It shows what changed around the action - it does not prove the action caused it.',
  `The ${T.WINDOW} days before and the ${T.WINDOW} days after are compared; the day of the action itself is left out.`,
];
const num = (v) => Number(v || 0);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const day = (d) => new Date(d).toISOString().slice(0, 10);

const sumWindow = (days, from, to) => days.filter((d) => d.date >= from && d.date <= to).reduce((t, d) => ({ impressions: t.impressions + d.impressions, clicks: t.clicks + d.clicks, cost: t.cost + d.cost, conversions: t.conversions + d.conversions, value: t.value + d.value }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 });
const poolAll = (list) => list.reduce((t, m) => ({ impressions: t.impressions + m.impressions, clicks: t.clicks + m.clicks, cost: t.cost + m.cost, conversions: t.conversions + m.conversions, value: t.value + m.value }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 });

const METRICS = {
  roas: { name: 'roas', label: 'return on ad spend', higher: true, count: 'conversions', min: T.MIN_CONVERSIONS, value: (m) => (m.cost > 0 && m.value > 0 ? m.value / m.cost : null) },
  cpa: { name: 'cpa', label: 'cost per conversion', higher: false, count: 'conversions', min: T.MIN_CONVERSIONS, value: (m) => (m.conversions > 0 ? m.cost / m.conversions : null) },
  cpc: { name: 'cpc', label: 'cost per click', higher: false, count: 'clicks', min: T.MIN_CLICKS, value: (m) => (m.clicks > 0 ? m.cost / m.clicks : null) },
};
const pickMetric = (before, after) => {
  if (METRICS.roas.value(before) != null && METRICS.roas.value(after) != null && before.conversions >= T.MIN_CONVERSIONS && after.conversions >= T.MIN_CONVERSIONS) return METRICS.roas;
  if (before.conversions > 0 && after.conversions > 0) return METRICS.cpa;
  return METRICS.cpc;
};

// before/after: window sums for the campaign. controls: [{ before, after }] for the account's other campaigns. Pure - everything the verdict rests on is in the arguments.
const judgeOutcome = ({ before, after, controls = [], otherChanges = 0, afterComplete = true }) => {
  const base = { caveats: [...CAVEATS], window: T.WINDOW };
  if (!afterComplete) return { ...base, verdict: 'PENDING', reasons: [`Not enough time has passed: ${T.WINDOW} full days after the action are needed.`] };
  if (otherChanges > 0) return { ...base, verdict: 'INCONCLUSIVE', reasons: [`Another change was made to this campaign within the window (${otherChanges}), so its effect can't be separated from this action's.`] };
  const metric = pickMetric(before, after);
  const bv = metric.value(before);
  const av = metric.value(after);
  const detail = { metric: metric.name, metricLabel: metric.label, before: { value: round(bv, 3), events: round(before[metric.count], 1), cost: round(before.cost, 2) }, after: { value: round(av, 3), events: round(after[metric.count], 1), cost: round(after.cost, 2) } };
  if (bv == null || av == null) return { ...base, ...detail, verdict: 'INCONCLUSIVE', reasons: [`There is no ${metric.label} for both periods.`] };
  if (before[metric.count] < metric.min || after[metric.count] < metric.min) return { ...base, ...detail, verdict: 'INCONCLUSIVE', reasons: [`Too few ${metric.count} to separate a real change from chance: ${round(before[metric.count], 1)} before and ${round(after[metric.count], 1)} after; ${metric.min}+ are needed in each period.`] };

  const ratio = (b, a) => { const x = metric.value(b); const y = metric.value(a); return x && y ? (metric.higher ? y / x : x / y) : null; }; // > 1 = better
  let adj = ratio(before, after);
  let varTerm = 1 / before[metric.count] + 1 / after[metric.count];
  const caveats = [...CAVEATS];
  const usable = controls.filter((c) => c.before.impressions > 0 && c.after.impressions > 0);
  let controlNote = 'No other campaign in the account could be used as a comparison, so the change is NOT corrected for what happened account-wide.';
  if (usable.length >= T.MIN_CONTROLS) {
    const cb = poolAll(usable.map((c) => c.before));
    const ca = poolAll(usable.map((c) => c.after));
    const cr = ratio(cb, ca);
    if (cr && cb[metric.count] >= metric.min && ca[metric.count] >= metric.min) {
      adj /= cr;
      varTerm += 1 / cb[metric.count] + 1 / ca[metric.count];
      controlNote = `Corrected using ${usable.length} other campaign${usable.length === 1 ? '' : 's'} in the account (they moved ${round((cr - 1) * 100, 0)}% in the same period).`;
    } else controlNote = 'The account\'s other campaigns had too few results to correct against, so the change is NOT corrected for what happened account-wide.';
  }
  caveats.push(controlNote);
  const z = Math.log(adj) / Math.sqrt(varTerm);
  const rel = adj - 1;
  let verdict = 'NO_CLEAR_CHANGE';
  if (z >= T.Z_CUTOFF && rel >= T.MIN_REL_DIFF) verdict = 'IMPROVED';
  else if (z <= -T.Z_CUTOFF && rel <= -T.MIN_REL_DIFF / (1 + T.MIN_REL_DIFF)) verdict = 'WORSENED';
  const pct = Math.round(Math.abs(rel) * 100);
  const reasons = [verdict === 'NO_CLEAR_CHANGE' ? `${metric.label} moved ${pct}% ${rel >= 0 ? 'better' : 'worse'}, within the range chance alone could produce (z = ${round(z, 1)}).` : `${metric.label} ${verdict === 'IMPROVED' ? 'improved' : 'worsened'} ${pct}% beyond what chance explains (z = ${round(z, 1)}).`];
  return { ...base, ...detail, caveats, verdict, z: round(z, 2), relChange: round(rel, 3), controlsUsed: usable.length, reasons };
};

// ------------------------------------------------------------------ gathering

const TYPES_MEASURED = ['pause_ad', 'increase_budget', 'decrease_budget'];

// The single campaign an action touched, or null.
const campaignOf = async (action) => {
  if (!TYPES_MEASURED.includes(action.actionType) || !action.targetId) return null;
  if (action.targetType === 'meta_ad') { const ad = await MetaAd.findByPk(action.targetId); const s = ad && await MetaAdSet.findByPk(ad.adSetId); return s ? { platform: 'meta', id: s.campaignId } : null; }
  if (action.targetType === 'meta_ad_set') { const s = await MetaAdSet.findByPk(action.targetId); return s ? { platform: 'meta', id: s.campaignId } : null; }
  if (action.targetType === 'google_ad') { const ad = await GoogleAd.findByPk(action.targetId); const g = ad && await GoogleAdGroup.findByPk(ad.adGroupId); return g ? { platform: 'google', id: g.campaignId } : null; }
  if (action.targetType === 'google_campaign') return { platform: 'google', id: action.targetId };
  return null;
};

const googleDaily = async (account, googleIntel, googleCampaignId, from, to) => {
  const { post } = await googleIntel.callsFor(account);
  const results = await googleIntel.guarded(account, () => searchAll(post, `SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign WHERE campaign.id = ${Number(googleCampaignId)} AND segments.date BETWEEN '${from}' AND '${to}'`));
  return assess.parseDailyRows(results);
};

const measureAction = async (action, { now = new Date(), googleIntel = require('./googleIntelligence.service') } = {}) => {
  const target = await campaignOf(action);
  if (!target) return { verdict: 'INCONCLUSIVE', reasons: ['This action did not change exactly one campaign (or has no recorded target), so it is not measured.'], caveats: CAVEATS };
  const execDay = day(action.executedAt);
  const before = { from: assess.addDays(execDay, -T.WINDOW), to: assess.addDays(execDay, -1) };
  const after = { from: assess.addDays(execDay, 1), to: assess.addDays(execDay, T.WINDOW) };
  const afterComplete = day(now) > after.to;
  if (!afterComplete) return judgeOutcome({ afterComplete: false });

  // any other executed change on this campaign inside the span confounds the result
  const span = [new Date(`${before.from}T00:00:00Z`), new Date(`${after.to}T23:59:59Z`)];
  const sameSpan = await OptimizationAction.findAll({ where: { organizationId: action.organizationId, status: 'executed', id: { [Op.ne]: action.id }, executedAt: { [Op.between]: span } } });
  let otherChanges = 0;
  for (const o of sameSpan) { const c = await campaignOf(o); if (c && c.platform === target.platform && c.id === target.id) otherChanges += 1; else if (!c && o.platform === target.platform) { /* an action we couldn't place could be anywhere on the account */ if (['shift_budget', 'refresh_creative'].includes(o.actionType)) otherChanges += 1; } }

  let campaignDays; const controls = [];
  if (target.platform === 'meta') {
    const camp = await MetaCampaign.findByPk(target.id);
    if (!camp) return { verdict: 'INCONCLUSIVE', reasons: ['The campaign is no longer in the account.'], caveats: CAVEATS };
    const goal = metaDaily.goalFromObjective(camp.objective);
    campaignDays = await metaDaily.loadDaily(camp.id, goal);
    const others = await MetaCampaign.findAll({ where: { adAccountId: camp.adAccountId, id: { [Op.ne]: camp.id }, status: 'ACTIVE' }, limit: T.MAX_CONTROLS });
    for (const o of others) {
      if (metaDaily.goalFromObjective(o.objective) !== goal) continue; // compare like with like
      const d = await metaDaily.loadDaily(o.id, goal);
      controls.push({ before: sumWindow(d, before.from, before.to), after: sumWindow(d, after.from, after.to) });
    }
  } else {
    const camp = await GoogleCampaign.findByPk(target.id);
    if (!camp) return { verdict: 'INCONCLUSIVE', reasons: ['The campaign is no longer in the account.'], caveats: CAVEATS };
    const account = await GoogleAdAccount.unscoped().findByPk(camp.adAccountId);
    campaignDays = await googleDaily(account, googleIntel, camp.googleCampaignId, before.from, after.to);
    const others = await GoogleCampaign.findAll({ where: { adAccountId: camp.adAccountId, id: { [Op.ne]: camp.id }, status: 'ENABLED', advertisingChannelType: camp.advertisingChannelType }, limit: T.MAX_CONTROLS });
    for (const o of others) {
      try { const d = await googleDaily(account, googleIntel, o.googleCampaignId, before.from, after.to); controls.push({ before: sumWindow(d, before.from, before.to), after: sumWindow(d, after.from, after.to) }); } catch (err) { if (err.code === 'GOOGLE_AUTH_REVOKED') throw err; /* one unreadable control is just left out */ }
    }
  }
  return judgeOutcome({ before: sumWindow(campaignDays, before.from, before.to), after: sumWindow(campaignDays, after.from, after.to), controls, otherChanges, afterComplete: true });
};

// Measures every executed action whose after-period is complete and that has no decided result yet.
const measureOutcomes = async (organizationId, userId, { now = new Date(), googleIntel } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const actions = await OptimizationAction.findAll({ where: { organizationId, status: 'executed', executedAt: { [Op.ne]: null } }, order: [['executedAt', 'ASC']] });
  const results = [];
  for (const action of actions) {
    const existing = await ActionOutcome.findOne({ where: { actionId: action.id } });
    if (existing && !['PENDING'].includes(existing.verdict)) { results.push({ actionId: action.id, verdict: existing.verdict, reused: true }); continue; }
    try {
      const judged = await measureAction(action, { now, googleIntel });
      const fields = { organizationId, actionId: action.id, platform: action.platform, verdict: judged.verdict, metric: judged.metric || null, z: judged.z ?? null, detail: judged, measuredAt: now };
      if (existing) await existing.update(fields); else await ActionOutcome.create(fields);
      results.push({ actionId: action.id, verdict: judged.verdict });
    } catch (err) {
      results.push({ actionId: action.id, error: err.message });
    }
  }
  return { measured: results };
};

const listOutcomes = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await ActionOutcome.findAll({ where: { organizationId }, include: [{ model: OptimizationAction, as: 'action', attributes: ['id', 'actionType', 'description', 'executedAt', 'executedAutonomously'] }], order: [['measuredAt', 'DESC']] });
  const decided = rows.filter((r) => ['IMPROVED', 'WORSENED', 'NO_CLEAR_CHANGE'].includes(r.verdict));
  const count = (v) => decided.filter((r) => r.verdict === v).length;
  const summary = decided.length < 5
    ? `Too early to say how well actions work: ${decided.length} have a decided result, and at least 5 are needed before a pattern means anything.`
    : `Of ${decided.length} measured actions, ${count('IMPROVED')} were followed by a clear improvement, ${count('NO_CLEAR_CHANGE')} by no clear change and ${count('WORSENED')} by a clear decline. This is before-and-after evidence, not proof that the actions caused it.`;
  return { summary, outcomes: rows.map((r) => ({ id: r.id, actionId: r.actionId, platform: r.platform, verdict: r.verdict, metric: r.metric, z: r.z == null ? null : Number(r.z), reasons: r.detail?.reasons || [], caveats: r.detail?.caveats || [], before: r.detail?.before || null, after: r.detail?.after || null, measuredAt: r.measuredAt, action: r.action })) };
};

module.exports = { T, judgeOutcome, measureAction, measureOutcomes, listOutcomes, sumWindow };
