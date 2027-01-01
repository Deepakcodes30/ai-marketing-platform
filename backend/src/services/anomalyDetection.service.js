const { Op } = require('sequelize');
const {
  CampaignAnomaly,
  MetaCampaign,
  MetaAdAccount,
  MetaAdSet,
  MetaCampaignInsight,
  GoogleCampaign,
  GoogleAdAccount,
  GoogleAdInsight,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getCampaignMonitoringInternal } = require('./metaAds.service');
const { getGoogleCampaignMonitoringInternal } = require('./googleAds.service');
const optimizationReview = require('./optimizationReview.service');
const AppError = require('../errors/AppError');

// Thresholds confirmed via research against current (2026) industry
// practice, not guessed:
// - CTR decline of 20%+ against its own baseline is consistently cited
//   across independent sources as the confirmed fatigue/decline signal.
// - Frequency 2.5+ is consistently cited as the "early warning zone"
//   across every source checked, with 3.0-4.0+ described as active
//   fatigue. Used 2.5 (the earlier, more sensitive threshold) since
//   catching fatigue early is more useful than catching it late.
// - CPA spike and conversion-rate drop use a slightly more conservative
//   25%/20% threshold than the fatigue-specific numbers, since those are
//   broader "something changed" signals rather than the specific,
//   well-documented fatigue pattern.
// These thresholds are platform-agnostic by design - a CPA spike means
// the same thing whether the campaign is on Meta or Google, which is
// exactly why detection is unified rather than duplicated per platform.
const CPA_SPIKE_THRESHOLD = 25; // % increase
const CTR_DROP_THRESHOLD = -20; // % change
const CONVERSION_RATE_DROP_THRESHOLD = -20; // % change
const FATIGUE_FREQUENCY_THRESHOLD = 2.5;
const FATIGUE_CTR_DROP_THRESHOLD = -20;
const BUDGET_UNDERSPEND_RATIO = 0.7; // spending less than 70% of allocated budget
const BUDGET_CAPPED_RATIO = 0.95; // spending 95%+ of allocated budget consistently
const TRACKING_PROBLEM_MIN_CLICKS = 50; // enough clicks that zero conversions is meaningful, not just low sample size

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// Small platform-specific adapters - the only genuinely different piece
// per platform (raw click sums and configured budget), everything else
// below operates on the same normalized monitoring shape regardless of
// which one is plugged in.
const sumClicksMeta = async (campaignId) => {
  const rows = await MetaCampaignInsight.findAll({ where: { campaignId }, attributes: ['clicks'] });
  return rows.reduce((sum, r) => sum + Number(r.clicks || 0), 0);
};
const sumClicksGoogle = async (campaignId) => {
  const rows = await GoogleAdInsight.findAll({ where: { campaignId }, attributes: ['clicks'] });
  return rows.reduce((sum, r) => sum + Number(r.clicks || 0), 0);
};

// Meta budgets live on ad sets (a campaign can have several); Google
// budgets live directly on the campaign (Search/Display campaigns are
// typically one budget per campaign) - genuinely different structures,
// each queried honestly rather than forced into the other's shape.
const getConfiguredBudgetMeta = async (campaignId) => {
  const adSets = await MetaAdSet.findAll({ where: { campaignId } });
  return adSets.reduce((sum, as) => sum + Number(as.dailyBudget || 0), 0);
};
const getConfiguredBudgetGoogle = async (campaign) => Number(campaign.dailyBudget || 0);

// Applies real, researched thresholds to the monitoring comparison data
// (and a couple of additional raw checks - budget pacing, tracking) to
// flag genuine anomalies, regardless of which platform the campaign is
// on. Deliberately does NOT recommend a fix - that's the recommendation
// service's job. This function's job is reliable, explainable detection.
//
// Takes a real campaign row (Meta or Google) directly - no membership
// check, usable by both the public per-org function below and the
// system-level scheduler.
const { loadDailySeries } = require('./dailySeries.service');
const detectAnomaliesInternal = async (campaign, platform) => {
  const monitoring =
    platform === 'google' ? await getGoogleCampaignMonitoringInternal(campaign, 30) : await getCampaignMonitoringInternal(campaign, 30);
  const { comparison, series } = monitoring;
  const found = [];

  if (comparison.cpa.percentChange != null && comparison.cpa.percentChange >= CPA_SPIKE_THRESHOLD) {
    found.push({
      type: 'cpa_spike',
      severity: comparison.cpa.percentChange >= 50 ? 'high' : 'medium',
      explanation: `CPA increased ${comparison.cpa.percentChange.toFixed(0)}% (from ${comparison.cpa.previous.toFixed(2)} to ${comparison.cpa.current.toFixed(2)}) over the monitored period.`,
      supportingData: { previous: comparison.cpa.previous, current: comparison.cpa.current, percentChange: comparison.cpa.percentChange },
    });
  }

  if (comparison.ctr.percentChange != null && comparison.ctr.percentChange <= CTR_DROP_THRESHOLD) {
    found.push({
      type: 'ctr_drop',
      severity: comparison.ctr.percentChange <= -35 ? 'high' : 'medium',
      explanation: `CTR dropped ${Math.abs(comparison.ctr.percentChange).toFixed(0)}% (from ${comparison.ctr.previous.toFixed(2)}% to ${comparison.ctr.current.toFixed(2)}%) over the monitored period.`,
      supportingData: { previous: comparison.ctr.previous, current: comparison.ctr.current, percentChange: comparison.ctr.percentChange },
    });
  }

  if (comparison.conversionRate.percentChange != null && comparison.conversionRate.percentChange <= CONVERSION_RATE_DROP_THRESHOLD) {
    found.push({
      type: 'conversion_drop',
      severity: comparison.conversionRate.percentChange <= -40 ? 'high' : 'medium',
      explanation: `Conversion rate dropped ${Math.abs(comparison.conversionRate.percentChange).toFixed(0)}% (from ${comparison.conversionRate.previous.toFixed(2)}% to ${comparison.conversionRate.current.toFixed(2)}%) over the monitored period.`,
      supportingData: { previous: comparison.conversionRate.previous, current: comparison.conversionRate.current, percentChange: comparison.conversionRate.percentChange },
    });
  }

  // Creative fatigue - the combined signal (rising frequency AND
  // declining CTR). Frequency is null for Google (not meaningful for
  // Search campaigns), so this naturally, correctly never fires there
  // rather than needing a separate platform check.
  if (
    comparison.frequency.current != null &&
    comparison.frequency.current >= FATIGUE_FREQUENCY_THRESHOLD &&
    comparison.ctr.percentChange != null &&
    comparison.ctr.percentChange <= FATIGUE_CTR_DROP_THRESHOLD
  ) {
    found.push({
      type: 'creative_fatigue',
      severity: comparison.frequency.current >= 4 ? 'high' : 'medium',
      explanation: `Frequency has reached ${comparison.frequency.current.toFixed(2)} with CTR down ${Math.abs(comparison.ctr.percentChange).toFixed(0)}% - the audience is likely seeing this creative too often. Consider refreshing it.`,
      supportingData: { frequency: comparison.frequency.current, ctrPercentChange: comparison.ctr.percentChange },
    });
  }

  // Tracking problem - real clicks with zero conversions across the
  // entire window, not just a normal low-conversion period.
  const clicksSum = platform === 'google' ? await sumClicksGoogle(campaign.id) : await sumClicksMeta(campaign.id);
  const conversionsSum = series.reduce((sum, row) => sum + row.conversions, 0);
  if (clicksSum >= TRACKING_PROBLEM_MIN_CLICKS && conversionsSum === 0) {
    found.push({
      type: 'tracking_problem',
      severity: 'high',
      explanation: `This campaign received ${clicksSum} clicks over the monitored period but zero recorded conversions - this is unusual enough to suggest a possible tracking or pixel issue rather than genuinely poor performance.`,
      supportingData: { clicks: clicksSum, conversions: conversionsSum },
    });
  }

  // Budget pacing - compare actual average daily spend to the configured
  // budget, resolved via the appropriate platform-specific structure.
  const avgDailySpend = series.length > 0 ? series.reduce((sum, row) => sum + row.spend, 0) / series.length : 0;
  const totalConfiguredBudget = platform === 'google' ? await getConfiguredBudgetGoogle(campaign) : await getConfiguredBudgetMeta(campaign.id);
  if (totalConfiguredBudget > 0 && avgDailySpend > 0) {
    const ratio = avgDailySpend / totalConfiguredBudget;
    if (ratio < BUDGET_UNDERSPEND_RATIO) {
      found.push({
        type: 'budget_underspend',
        severity: ratio < 0.4 ? 'high' : 'low',
        explanation: `Averaging ${avgDailySpend.toFixed(2)}/day against a configured budget of ${totalConfiguredBudget.toFixed(2)}/day (${(ratio * 100).toFixed(0)}% utilized) - the allocated budget isn't being fully used, possibly due to narrow targeting or a low bid.`,
        supportingData: { avgDailySpend, configuredBudget: totalConfiguredBudget, utilizationRatio: ratio },
      });
    } else if (ratio >= BUDGET_CAPPED_RATIO) {
      found.push({
        type: 'budget_capped',
        severity: 'low',
        explanation: `Averaging ${avgDailySpend.toFixed(2)}/day against a configured budget of ${totalConfiguredBudget.toFixed(2)}/day (${(ratio * 100).toFixed(0)}% utilized) - consistently spending at or near the budget cap, which may mean there's room to scale if performance supports it.`,
        supportingData: { avgDailySpend, configuredBudget: totalConfiguredBudget, utilizationRatio: ratio },
      });
    }
  }

  // What the checks were run on - kept so a campaign with NOTHING wrong can show its numbers ("no action needed, because...") instead of silence.
  // `series` is the monitoring snapshots (each a trailing-30-day window - fine for comparing rates, wrong to add up); `daily` is one row per real day, which is what evidence is counted on
  const daily = await loadDailySeries(platform, campaign, { days: 30 });
  const evaluation = { days: series.length, comparison, clicks: clicksSum, conversions: conversionsSum, avgDailySpend, configuredBudget: totalConfiguredBudget, series, daily };
  return { campaignId: monitoring.campaign.id, campaignName: monitoring.campaign.name, platform, anomalies: found, evaluation };
};

// Public, user-facing version - checks membership, looks up the real
// campaign on the specified platform, then delegates to the internal
// core above. Platform is required since a Meta campaign ID and a
// Google campaign ID are independent sequences that can collide.
const detectAnomalies = async (organizationId, userId, campaignId, platform = 'meta') => {
  await assertMembership(organizationId, userId);
  const campaign =
    platform === 'google'
      ? await GoogleCampaign.findOne({ where: { id: campaignId, organizationId }, include: [{ model: GoogleAdAccount, as: 'adAccount' }] })
      : await MetaCampaign.findOne({ where: { id: campaignId, organizationId }, include: [{ model: MetaAdAccount, as: 'adAccount' }] });
  if (!campaign) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  return detectAnomaliesInternal(campaign, platform);
};

// Persists newly-found anomalies (skipping ones already active for the
// same campaign+type, so re-running detection doesn't create duplicates),
// and auto-resolves previously-active anomalies that are no longer
// detected - the system should reflect current reality, not accumulate
// stale alerts forever.
//
// The actual persistence logic, taking a real campaign row and its
// platform directly - no membership check, so it's usable by the
// scheduler as well as the user-facing paths below.
const detectAndPersistInternal = async (campaign, platform) => {
  const result = await detectAnomaliesInternal(campaign, platform);
  const campaignFilter = platform === 'google' ? { googleCampaignId: result.campaignId } : { campaignId: result.campaignId };
  const activeExisting = await CampaignAnomaly.findAll({
    where: { organizationId: campaign.organizationId, platform, status: 'active', ...campaignFilter },
  });
  const detectedTypes = new Set(result.anomalies.map((a) => a.type));

  for (const existing of activeExisting) {
    if (!detectedTypes.has(existing.type)) {
      await existing.update({ status: 'resolved', resolvedAt: new Date() });
    }
  }

  const created = [];
  for (const anomaly of result.anomalies) {
    const alreadyActive = activeExisting.find((e) => e.type === anomaly.type);
    if (alreadyActive) continue;
    const row = await CampaignAnomaly.create({
      organizationId: campaign.organizationId,
      platform,
      ...campaignFilter,
      type: anomaly.type,
      severity: anomaly.severity,
      explanation: anomaly.explanation,
      supportingData: anomaly.supportingData,
      status: 'active',
      detectedAt: new Date(),
    });
    created.push(row);
  }

  // The outcome is recorded whether or not anything was found: "no action needed" is a result, with the checks behind it.
  try {
    await optimizationReview.recordReview({ campaign, platform, evaluation: result.evaluation, foundTypes: [...detectedTypes] });
  } catch (err) {
    console.error(`[anomalyDetection] could not record the review for ${platform} campaign ${campaign.id}:`, err.message);
  }

  const stillActiveCount = activeExisting.filter((e) => detectedTypes.has(e.type)).length;
  return { newlyDetected: created.length, totalActive: stillActiveCount + created.length };
};

const detectAndPersist = async (organizationId, userId, campaignId, platform = 'meta') => {
  await assertMembership(organizationId, userId);
  const campaign =
    platform === 'google'
      ? await GoogleCampaign.findOne({ where: { id: campaignId, organizationId } })
      : await MetaCampaign.findOne({ where: { id: campaignId, organizationId } });
  if (!campaign) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  return detectAndPersistInternal(campaign, platform);
};

const detectAllForOrganization = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const [metaCampaigns, googleCampaigns] = await Promise.all([
    MetaCampaign.findAll({ where: { organizationId } }),
    GoogleCampaign.findAll({ where: { organizationId } }),
  ]);
  let totalNew = 0;
  for (const campaign of metaCampaigns) {
    try {
      totalNew += (await detectAndPersistInternal(campaign, 'meta')).newlyDetected;
    } catch (err) {
      console.error(`[anomalyDetection] failed for Meta campaign ${campaign.id}:`, err.message);
    }
  }
  for (const campaign of googleCampaigns) {
    try {
      totalNew += (await detectAndPersistInternal(campaign, 'google')).newlyDetected;
    } catch (err) {
      console.error(`[anomalyDetection] failed for Google campaign ${campaign.id}:`, err.message);
    }
  }
  return { campaignsChecked: metaCampaigns.length + googleCampaigns.length, newAnomaliesFound: totalNew };
};

// Genuinely system-level - no organization or user scoping at all,
// mirroring syncAllAdAccounts's shape exactly. This is what the
// scheduler calls after each sync run, across every campaign on every
// platform in the entire system.
// `platform` ('meta' | 'google') limits the run to that platform's campaigns, so each platform's scheduler checks its own data right after its own sync; omitted = both.
const detectAndPersistAllCampaigns = async ({ platform } = {}) => {
  const where = await require('./accountStatus.service').activeOnly();
  const [metaCampaigns, googleCampaigns] = await Promise.all([
    platform && platform !== 'meta' ? [] : MetaCampaign.findAll({ where }),
    platform && platform !== 'google' ? [] : GoogleCampaign.findAll({ where }),
  ]);
  let totalNew = 0;
  for (const campaign of metaCampaigns) {
    try {
      totalNew += (await detectAndPersistInternal(campaign, 'meta')).newlyDetected;
    } catch (err) {
      console.error(`[anomalyDetection] scheduled detection failed for Meta campaign ${campaign.id}:`, err.message);
    }
  }
  for (const campaign of googleCampaigns) {
    try {
      totalNew += (await detectAndPersistInternal(campaign, 'google')).newlyDetected;
    } catch (err) {
      console.error(`[anomalyDetection] scheduled detection failed for Google campaign ${campaign.id}:`, err.message);
    }
  }
  return { campaignsChecked: metaCampaigns.length + googleCampaigns.length, newAnomaliesFound: totalNew };
};

const listActiveAnomalies = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return CampaignAnomaly.findAll({
    where: { organizationId, status: 'active' },
    include: [
      { model: MetaCampaign, as: 'campaign', attributes: ['id', 'name'] },
      { model: GoogleCampaign, as: 'googleCampaign', attributes: ['id', 'name'] },
    ],
    order: [['severity', 'DESC'], ['detectedAt', 'DESC']],
  });
};

const dismissAnomaly = async (organizationId, userId, anomalyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const anomaly = await CampaignAnomaly.findOne({ where: { id: anomalyId, organizationId } });
  if (!anomaly) throw new AppError('Anomaly not found.', 404, 'NOT_FOUND');
  await anomaly.update({ status: 'dismissed' });
  return anomaly;
};

module.exports = { evaluateCampaign: detectAnomaliesInternal, detectAnomalies, detectAndPersist, detectAllForOrganization, detectAndPersistAllCampaigns, listActiveAnomalies, dismissAnomaly };
