// Experiments: a controlled test of one change, judged by one metric, with the evidence required before a winner may be called - and the result feeding the learning ledger.
//
// Scope: Meta ads and Google ads. All variants are ads in ONE ad set (Meta) or ONE ad group (Google), so they share the audience, budget and schedule - the only thing that differs is
// the thing being tested. Variant 0 is the control. Each evaluation reads every variant's results over the experiment's OWN date window straight from the platform, never the rolling
// 30-day snapshots. (Google rotates ads unevenly by design - see the tracker's known limits.)
//
// While an experiment is running, the optimizer must not touch its campaign (see optimizationGate): changing the budget or pausing an ad mid-test would invalidate the result.

const axios = require('axios');
const { Op } = require('sequelize');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { Experiment, ExperimentVariant, ExperimentMeasurement, MetaAd, MetaAdSet, MetaCampaign, MetaAdAccount, MarketingLearning, GoogleAd, GoogleAdGroup, GoogleCampaign } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const stats = require('./experimentStats');
const learning = require('./learning.service');
const ledger = require('./learningLedger.service');
const googleIntel = require('./googleIntelligence.service');
const { searchAll } = require('./googleReportingSync.service');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_VARIANTS = 5;
const LIMITS = { minDaysFloor: 3, maxDaysCeiling: 60, minImpressionsFloor: 500, minEventsFloor: 10 };
const PURCHASE = ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'];
const LEAD = ['lead', 'offsite_conversion.fb_pixel_lead', 'onsite_conversion.lead_grouped'];

const num = (v) => Number(v || 0);
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const plain = (r) => (r && r.get ? r.get({ plain: true }) : r);
const sumTypes = (list, types) => (Array.isArray(list) ? list.filter((a) => types.includes(a.action_type)).reduce((t, a) => t + num(a.value), 0) : 0);

const clean = (s, max) => String(s ?? '').trim().slice(0, max);

// --------------------------------------------------------------------- create

// The ads must exist in this workspace and share ONE ad set (Meta) or ad group (Google). Returns the campaign they belong to.
const resolveScope = async (platform, organizationId, adIds) => {
  if (platform === 'google') {
    const ads = await GoogleAd.findAll({ where: { id: adIds, organizationId } });
    if (ads.length !== adIds.length) throw new AppError('One of those ads was not found in this workspace.', 404, 'NOT_FOUND');
    if (new Set(ads.map((a) => a.adGroupId)).size !== 1) throw new AppError('All variants must be ads in the same ad group, so they share the same keywords, audience and budget and only the thing being tested differs.', 400, 'VALIDATION_ERROR');
    const group = await GoogleAdGroup.findByPk(ads[0].adGroupId);
    const campaign = group ? await GoogleCampaign.findOne({ where: { id: group.campaignId, organizationId } }) : null;
    if (!campaign) throw new AppError('Ad group not found.', 404, 'NOT_FOUND');
    return { campaignId: campaign.id };
  }
  const ads = await MetaAd.findAll({ where: { id: adIds, organizationId } });
  if (ads.length !== adIds.length) throw new AppError('One of those ads was not found in this workspace.', 404, 'NOT_FOUND');
  if (new Set(ads.map((a) => a.adSetId)).size !== 1) throw new AppError('All variants must be ads in the same ad set, so they share the same audience and budget and only the thing being tested differs.', 400, 'VALIDATION_ERROR');
  const adSet = await MetaAdSet.findOne({ where: { id: ads[0].adSetId, organizationId } });
  if (!adSet) throw new AppError('Ad set not found.', 404, 'NOT_FOUND');
  return { campaignId: adSet.campaignId };
};

const createExperiment = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const name = clean(data.name, 160);
  const hypothesis = clean(data.hypothesis, 2000);
  const dimension = clean(data.dimension, 48);
  if (!name || !hypothesis || !dimension) throw new AppError('An experiment needs a name, a hypothesis and the one thing being tested.', 400, 'VALIDATION_ERROR');
  if (!stats.METRICS[data.metric]) throw new AppError(`The deciding metric must be one of: ${Object.keys(stats.METRICS).join(', ')}.`, 400, 'VALIDATION_ERROR');
  const variants = Array.isArray(data.variants) ? data.variants : [];
  if (variants.length < 2 || variants.length > MAX_VARIANTS) throw new AppError(`An experiment needs between 2 and ${MAX_VARIANTS} variants (the first is the control).`, 400, 'VALIDATION_ERROR');

  const adIds = variants.map((v) => Number(v.adId));
  if (adIds.some((id) => !Number.isInteger(id)) || new Set(adIds).size !== adIds.length) throw new AppError('Each variant must be a different ad.', 400, 'VALIDATION_ERROR');
  const values = variants.map((v) => clean(v.value, 120).toLowerCase());
  if (values.some((v) => !v) || new Set(values).size !== values.length) throw new AppError(`Each variant needs its own "${dimension}" value, and no two may be the same.`, 400, 'VALIDATION_ERROR');

  const platform = data.platform === 'google' ? 'google' : 'meta';
  const scope = await resolveScope(platform, organizationId, adIds);
  const busy = await ExperimentVariant.findOne({ where: platform === 'google' ? { googleAdId: adIds } : { metaAdId: adIds }, include: [{ model: Experiment, as: 'experiment', where: { status: ['draft', 'running'] }, required: true }] });
  if (busy) throw new AppError('One of those ads is already in an experiment that has not finished.', 409, 'CONFLICT');

  const def = stats.DEFAULTS[data.metric];
  const pick = (key, floor, ceil) => {
    const v = data[key] == null ? def[key] : Number(data[key]);
    if (!Number.isInteger(v) || v < floor || (ceil && v > ceil)) throw new AppError(`${key} must be a whole number from ${floor}${ceil ? ` to ${ceil}` : ''}.`, 400, 'VALIDATION_ERROR');
    return v;
  };
  const minDays = pick('minDays', LIMITS.minDaysFloor);
  const maxDays = pick('maxDays', minDays, LIMITS.maxDaysCeiling);
  const minImpressions = pick('minImpressions', LIMITS.minImpressionsFloor);
  const minEvents = pick('minEvents', LIMITS.minEventsFloor);

  const experiment = await Experiment.create({
    organizationId, platform, name, hypothesis, dimension, metric: data.metric, status: 'draft', minDays, maxDays, minImpressions, minEvents,
    campaignId: platform === 'meta' ? scope.campaignId : null, googleCampaignId: platform === 'google' ? scope.campaignId : null, createdByUserId: userId,
  });
  for (let i = 0; i < variants.length; i += 1) {
    await ExperimentVariant.create({ experimentId: experiment.id, position: i, label: clean(variants[i].label, 120) || `Variant ${i + 1}`, value: clean(variants[i].value, 120), isControl: i === 0, metaAdId: platform === 'meta' ? adIds[i] : null, googleAdId: platform === 'google' ? adIds[i] : null });
  }
  return getExperiment(organizationId, userId, experiment.id);
};

// ---------------------------------------------------------------------- start / stop

const loadOwned = async (organizationId, id) => {
  const e = await Experiment.findOne({ where: { id, organizationId }, include: [{ model: ExperimentVariant, as: 'variants' }], order: [[{ model: ExperimentVariant, as: 'variants' }, 'position', 'ASC']] });
  if (!e) throw new AppError('Experiment not found.', 404, 'NOT_FOUND');
  return e;
};

const startExperiment = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const e = await loadOwned(organizationId, id);
  if (e.status !== 'draft') throw new AppError('Only a draft experiment can be started.', 409, 'CONFLICT');
  // one experiment per campaign at a time: two overlapping tests in the same campaign would contaminate each other
  const other = await Experiment.findOne({ where: { ...(e.platform === 'google' ? { googleCampaignId: e.googleCampaignId } : { campaignId: e.campaignId }), platform: e.platform, status: 'running', id: { [Op.ne]: e.id } } });
  if (other) throw new AppError(`"${other.name}" is already running in this campaign. Let it finish first, so neither result is contaminated.`, 409, 'CONFLICT');
  // an atomic claim: two simultaneous starts cannot both succeed
  const [n] = await Experiment.update({ status: 'running', startedAt: new Date() }, { where: { id: e.id, status: 'draft' } });
  if (!n) throw new AppError('Only a draft experiment can be started.', 409, 'CONFLICT');
  return getExperiment(organizationId, userId, id);
};

const stopExperiment = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const e = await loadOwned(organizationId, id);
  if (!['draft', 'running'].includes(e.status)) throw new AppError('This experiment has already finished.', 409, 'CONFLICT');
  const [n] = await Experiment.update({ status: 'stopped', endedAt: new Date(), conclusion: { outcome: 'stopped', summary: 'Stopped by a person before it finished. Nothing was learned from it.' } }, { where: { id: e.id, status: ['draft', 'running'] } });
  if (!n) throw new AppError('This experiment has already finished.', 409, 'CONFLICT');
  return getExperiment(organizationId, userId, id);
};

// --------------------------------------------------------------------- measuring

const fetchVariantWindow = async (accessToken, metaAdId, since, until) => {
  const res = await axios.get(`${MARKETING_BASE}/${metaAdId}/insights`, { params: { fields: 'spend,impressions,clicks,actions', time_range: JSON.stringify({ since, until }), access_token: accessToken } });
  const row = res.data?.data?.[0];
  if (!row) return { impressions: 0, clicks: 0, conversions: 0, spend: 0 };
  return { impressions: num(row.impressions), clicks: num(row.clicks), spend: num(row.spend), conversions: Math.max(sumTypes(row.actions, PURCHASE), sumTypes(row.actions, LEAD)) };
};

// Reads every variant over [started day, today] and stores it. All-or-nothing: if any variant cannot be read, none is stored, so the experiment is never judged on a lopsided picture.
const measureMeta = async (experiment, since, until) => {
  const variants = experiment.variants;
  const ads = await MetaAd.findAll({ where: { id: variants.map((v) => v.metaAdId) } });
  const adSet = await MetaAdSet.findByPk(ads[0]?.adSetId);
  const campaign = adSet ? await MetaCampaign.findByPk(adSet.campaignId) : null;
  const account = campaign ? await MetaAdAccount.unscoped().findByPk(campaign.adAccountId) : null;
  if (!account || account.status !== 'connected') throw new AppError('The Meta ad account for this experiment is not connected.', 409, 'NOT_CONNECTED');
  const token = decrypt(account.accessToken);
  const results = [];
  for (const v of variants) {
    const ad = ads.find((a) => a.id === v.metaAdId);
    if (!ad) throw new AppError('A variant ad no longer exists.', 409, 'CONFLICT');
    results.push({ variant: v, ...(await fetchVariantWindow(token, ad.metaAdId, since, until)) });
  }
  return results;
};

// One Google query for every variant over the window; Google's cost is in micros and conversions can be fractional (rounded, so the tests see whole events).
const measureGoogle = async (experiment, since, until) => {
  const variants = experiment.variants;
  const ads = await GoogleAd.findAll({ where: { id: variants.map((v) => v.googleAdId) } });
  const group = ads[0] ? await GoogleAdGroup.findByPk(ads[0].adGroupId) : null;
  const campaign = group ? await GoogleCampaign.findByPk(group.campaignId) : null;
  if (!campaign) throw new AppError('The Google campaign for this experiment no longer exists.', 409, 'CONFLICT');
  const account = await googleIntel.loadAccount(experiment.organizationId, campaign.adAccountId).catch(() => null);
  if (!account) throw new AppError('The Google Ads account for this experiment is not connected.', 409, 'NOT_CONNECTED');
  for (const v of variants) if (!ads.find((a) => a.id === v.googleAdId)) throw new AppError('A variant ad no longer exists.', 409, 'CONFLICT');
  const { post } = await googleIntel.callsFor(account);
  const ids = ads.map((a) => String(a.googleAdId).replace(/\D/g, '')).filter(Boolean);
  const query = `SELECT ad_group_ad.ad.id, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM ad_group_ad WHERE ad_group_ad.ad.id IN (${ids.join(', ')}) AND segments.date BETWEEN '${since}' AND '${until}'`;
  const rows = await googleIntel.guarded(account, () => searchAll(post, query));
  const byAd = new Map();
  for (const r of rows) {
    const id = String(r.adGroupAd?.ad?.id || '');
    const t = byAd.get(id) || { impressions: 0, clicks: 0, spend: 0, conversions: 0 };
    t.impressions += num(r.metrics?.impressions); t.clicks += num(r.metrics?.clicks); t.spend += num(r.metrics?.costMicros) / 1e6; t.conversions += num(r.metrics?.conversions);
    byAd.set(id, t);
  }
  return variants.map((v) => {
    const ad = ads.find((a) => a.id === v.googleAdId);
    const t = byAd.get(String(ad.googleAdId)) || { impressions: 0, clicks: 0, spend: 0, conversions: 0 };
    return { variant: v, ...t, conversions: Math.round(t.conversions) };
  });
};

// Reads every variant over [started day, today] and stores it. All-or-nothing: if any variant cannot be read, none is stored, so the experiment is never judged on a lopsided picture.
const measure = async (experiment, { now = new Date() } = {}) => {
  const since = isoDay(experiment.startedAt);
  const until = isoDay(now);
  const results = experiment.platform === 'google' ? await measureGoogle(experiment, since, until) : await measureMeta(experiment, since, until);
  for (const r of results) {
    await ExperimentMeasurement.create({ experimentId: experiment.id, variantId: r.variant.id, windowSince: since, windowUntil: until, impressions: r.impressions, clicks: r.clicks, conversions: r.conversions, spend: r.spend, measuredAt: now });
  }
  return results;
};

const latestMeasurements = async (experiment) => {
  const out = new Map();
  for (const v of experiment.variants) {
    const m = await ExperimentMeasurement.findOne({ where: { variantId: v.id }, order: [['measuredAt', 'DESC'], ['id', 'DESC']] });
    if (m) out.set(v.id, m);
  }
  return out;
};

const evaluationOf = async (experiment, { now = new Date() } = {}) => {
  const ms = await latestMeasurements(experiment);
  if (ms.size < experiment.variants.length || !experiment.startedAt) return null;
  return stats.evaluate({
    metric: experiment.metric, startedAt: experiment.startedAt, now,
    minDays: experiment.minDays, maxDays: experiment.maxDays, minImpressions: experiment.minImpressions, minEvents: experiment.minEvents,
    variants: experiment.variants.map((v) => { const m = ms.get(v.id); return { id: v.id, label: v.label, value: v.value, isControl: v.isControl, impressions: num(m.impressions), clicks: num(m.clicks), conversions: num(m.conversions), spend: num(m.spend) }; }),
  });
};

// ------------------------------------------------------------------- concluding

const DIM_WORDS = { hook: 'the hook', cta: 'the call to action', ctaCategory: 'the call to action', angle: 'the message angle', format: 'the format', audience: 'the audience', emotion: 'the emotion', offer: 'the offer' };
const describe = (dimension, value) => `${DIM_WORDS[dimension] || dimension} "${value}"`;

// What a finished test teaches. Only a real winner (or a control that held) teaches anything; an inconclusive test teaches nothing, and says so.
const observationsFrom = (experiment, evaluation) => {
  if (!['winner', 'control_holds'].includes(evaluation.outcome)) return [];
  const byId = new Map(evaluation.variants.map((v) => [v.id, v]));
  const control = evaluation.variants.find((v) => v.isControl);
  const pct = (x) => `${(Math.abs(x) * 100).toFixed(1)}%`;
  const n = evaluation.variants.reduce((t, v) => t + (experiment.metric === 'ctr' ? v.clicks : v.conversions), 0);
  const obs = [];
  const platform = experiment.platform || 'meta';
  const base = (extra) => ({ platform, source: 'experiment', dimension: experiment.dimension, scope: { channel: platform, experimentId: experiment.id }, ...extra });
  if (evaluation.outcome === 'winner') {
    const c = evaluation.comparisons.find((x) => x.id === evaluation.winnerId);
    const w = byId.get(evaluation.winnerId);
    const ev = { n, lift: c.lift, p: c.p, strength: 'strong', experimentId: experiment.id, design: platform === 'google' ? 'controlled test, same ad group' : 'controlled test, same ad set' };
    obs.push(base({ value: w.value, kind: 'WORKED', claim: `In a controlled test ("${experiment.name}"), ${describe(experiment.dimension, w.value)} beat ${describe(experiment.dimension, control.value)} on ${evaluation.metricLabel} by ${pct(c.lift)} (${stats.fmtP(c.p)}).`, evidence: ev }));
    obs.push(base({ value: control.value, kind: 'FAILED', claim: `In a controlled test ("${experiment.name}"), ${describe(experiment.dimension, control.value)} lost to ${describe(experiment.dimension, w.value)} on ${evaluation.metricLabel} by ${pct(c.lift)} (${stats.fmtP(c.p)}).`, evidence: ev }));
  } else {
    obs.push(base({ value: control.value, kind: 'WORKED', claim: `In a controlled test ("${experiment.name}"), ${describe(experiment.dimension, control.value)} held: every alternative did significantly worse on ${evaluation.metricLabel}.`, evidence: { n, strength: 'strong', experimentId: experiment.id, design: platform === 'google' ? 'controlled test, same ad group' : 'controlled test, same ad set' } }));
    for (const c of evaluation.comparisons.filter((x) => x.worse)) {
      const v = byId.get(c.id);
      obs.push(base({ value: v.value, kind: 'FAILED', claim: `In a controlled test ("${experiment.name}"), ${describe(experiment.dimension, v.value)} did ${pct(c.lift)} worse than ${describe(experiment.dimension, control.value)} on ${evaluation.metricLabel} (${stats.fmtP(c.p)}).`, evidence: { n, lift: c.lift, p: c.p, strength: 'strong', experimentId: experiment.id, design: platform === 'google' ? 'controlled test, same ad group' : 'controlled test, same ad set' } }));
    }
  }
  return obs;
};

// Concluding is claimed atomically (status running -> concluded), so two overlapping evaluations record exactly one conclusion and one set of learnings.
const conclude = async (experiment, evaluation, { now = new Date() } = {}) => {
  const [claimed] = await Experiment.update(
    { status: 'concluded', outcome: evaluation.outcome, winnerVariantId: evaluation.winnerId || null, endedAt: now, conclusion: { ...evaluation, concludedAt: now.toISOString() } },
    { where: { id: experiment.id, status: 'running' } }
  );
  if (!claimed) return { concluded: false };
  const observations = observationsFrom(experiment, evaluation);
  if (observations.length) await learning.foldObservations(experiment.organizationId, observations, now);
  return { concluded: true, learned: observations.length };
};

// Measure, judge, and conclude if the evidence allows. Safe to call as often as you like: it only ever concludes once.
const evaluateExperiment = async (experiment, { now = new Date() } = {}) => {
  if (experiment.status !== 'running') return { evaluation: experiment.conclusion || null, changed: false };
  await measure(experiment, { now });
  const evaluation = await evaluationOf(experiment, { now });
  await Experiment.update({ lastEvaluatedAt: now }, { where: { id: experiment.id } });
  if (evaluation && evaluation.state === 'concluded') return { evaluation, ...(await conclude(experiment, evaluation, { now })), changed: true };
  return { evaluation, changed: false };
};

const evaluateOne = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const e = await loadOwned(organizationId, id);
  if (e.status !== 'running') throw new AppError('Only a running experiment can be evaluated.', 409, 'CONFLICT');
  await evaluateExperiment(e);
  return getExperiment(organizationId, userId, id);
};

// For the scheduler: every running experiment in the workspace. One failing experiment never stops the others.
const evaluateRunning = async (organizationId, { now = new Date() } = {}) => {
  const running = await Experiment.findAll({ where: { organizationId, status: 'running' }, include: [{ model: ExperimentVariant, as: 'variants' }], order: [['id', 'ASC'], [{ model: ExperimentVariant, as: 'variants' }, 'position', 'ASC']] });
  const summary = { evaluated: 0, concluded: 0, failed: 0 };
  for (const e of running) {
    try {
      const r = await evaluateExperiment(e, { now });
      summary.evaluated += 1;
      if (r.concluded) summary.concluded += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`[experiments] experiment ${e.id} could not be evaluated:`, err.message);
    }
  }
  return summary;
};

// --------------------------------------------------------------------- reading

const shape = async (e) => {
  const o = plain(e);
  const evaluation = e.status === 'running' ? await evaluationOf(e) : e.conclusion || null;
  const plannedEnd = e.startedAt ? new Date(new Date(e.startedAt).getTime() + e.maxDays * 864e5) : null;
  return { ...o, variants: (e.variants || []).map(plain), evaluation, plannedEnd };
};

const getExperiment = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId);
  return shape(await loadOwned(organizationId, id));
};

const listExperiments = async (organizationId, userId, { status } = {}) => {
  await assertMembership(organizationId, userId);
  const rows = await Experiment.findAll({ where: { organizationId, ...(status ? { status } : {}) }, include: [{ model: ExperimentVariant, as: 'variants' }], order: [['id', 'DESC'], [{ model: ExperimentVariant, as: 'variants' }, 'position', 'ASC']] });
  return { experiments: await Promise.all(rows.map(shape)), defaults: stats.DEFAULTS, metrics: stats.METRICS, limits: LIMITS };
};

// Ideas for the next test, drawn from what the ledger has seen only once and no controlled test has settled.
const suggestExperiments = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = (await MarketingLearning.findAll({ where: { organizationId } })).map(plain);
  return { suggestions: ['meta', 'google'].flatMap((platform) => ledger.suggestExperiments(rows, platform).map((x) => ({ ...x, platform }))).slice(0, 6) };
};

// The running experiment (if any) in a campaign - the optimizer's gate asks this before it changes anything.
const runningForCampaign = async (platform, campaignId) => {
  const e = await Experiment.findOne({ where: { platform, status: 'running', ...(platform === 'google' ? { googleCampaignId: campaignId } : { campaignId }) }, order: [['id', 'ASC']] });
  if (!e) return null;
  return { id: e.id, name: e.name, startedAt: e.startedAt, endsBy: new Date(new Date(e.startedAt).getTime() + e.maxDays * 864e5) };
};
const runningForMetaCampaign = (campaignId) => runningForCampaign('meta', campaignId);

module.exports = { createExperiment, startExperiment, stopExperiment, evaluateOne, evaluateExperiment, evaluateRunning, getExperiment, listExperiments, suggestExperiments, runningForCampaign, runningForMetaCampaign, observationsFrom, evaluationOf, LIMITS, MAX_VARIANTS };
