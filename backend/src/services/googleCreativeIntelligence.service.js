const { Op } = require('sequelize');
const { GoogleAd, GoogleAdGroup, GoogleCampaign, GoogleAdPerformance, GoogleAdAnalysis, GoogleAdDnaReport } = require('../models');
const { adMetrics, THRESHOLDS: ASSET_THRESHOLDS } = require('./googleAssetIntelligence.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MIN_ADS_FOR_REPORT = 3; // same threshold as Meta's Creative DNA - fewer than this and any "pattern" is just noise
const MIN_GROUP_SIZE = 2;
const WINNING_THRESHOLD = 1.2; // same 20%-above-baseline bar as Meta's Creative DNA
const ATTRIBUTES = ['headlineTheme', 'descriptionAngle', 'hasNumbers', 'hasPrice', 'lengthCategory'];

const average = (values) => (values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null);

// Deterministic, not AI-guessed - these are objectively checkable facts
// about the real ad text, more reliable than a subjective category.
const PRICE_PATTERN = /[$₹€£]\s?\d|(\d+\s?(rs|inr|usd|off|%))/i;
const NUMBER_PATTERN = /\d/;
const computeDeterministicAttributes = (headlines, descriptions) => {
  const allText = [...(headlines || []), ...(descriptions || [])].join(' ');
  const avgHeadlineLength = headlines?.length > 0 ? headlines.reduce((s, h) => s + h.length, 0) / headlines.length : 0;
  // Google's real headline character limit is 30 - short/medium/long
  // bucketed relative to that real constraint, not an arbitrary scale.
  const lengthCategory = avgHeadlineLength <= 15 ? 'short' : avgHeadlineLength <= 24 ? 'medium' : 'long';
  return {
    hasNumbers: NUMBER_PATTERN.test(allText),
    hasPrice: PRICE_PATTERN.test(allText),
    lengthCategory,
  };
};

const SYSTEM_PROMPT = `Categorize this Google Search ad's real headlines and descriptions. Respond with ONLY a JSON object:
{"headlineTheme": "one of: price_discount, urgency_scarcity, social_proof, feature_benefit, question_curiosity, brand_authority, direct_cta", "descriptionAngle": "one of: trust_guarantee, feature_list, urgency, social_proof, value_proposition"}`;

// Real ad text first, AI only categorizes what's actually there - the
// deterministic attributes (hasNumbers/hasPrice/lengthCategory) are
// computed directly from the text, never guessed by the model.
const analyzeAd = async (organizationId, userId, googleAdId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const ad = await GoogleAd.findOne({ where: { id: googleAdId, organizationId } });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');

  const deterministic = computeDeterministicAttributes(ad.headlines, ad.descriptions);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: SYSTEM_PROMPT,
      prompt: `Headlines: ${(ad.headlines || []).join(' | ')}\nDescriptions: ${(ad.descriptions || []).join(' | ')}`,
      maxTokens: 150,
    });
  } catch (err) {
    console.error('[googleCreativeIntelligence] AI call failed:', err.message);
    throw new AppError('Could not analyze this ad right now.', 502, 'AI_PROVIDER_ERROR');
  }
  const parsed = parseAiJson(raw) || {};

  const [analysis] = await GoogleAdAnalysis.findOrCreate({
    where: { googleAdId: ad.id },
    defaults: { organizationId, googleAdId: ad.id, analyzedAt: new Date() },
  });
  await analysis.update({
    headlineTheme: parsed.headlineTheme || null,
    descriptionAngle: parsed.descriptionAngle || null,
    ...deterministic,
    analyzedAt: new Date(),
  });
  return analysis;
};

const analyzeAllUnanalyzed = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const analyzedIds = (await GoogleAdAnalysis.findAll({ where: { organizationId }, attributes: ['googleAdId'] })).map((a) => a.googleAdId);
  const unanalyzedAds = await GoogleAd.findAll({
    where: { organizationId, id: { [Op.notIn]: analyzedIds.length ? analyzedIds : [0] } },
  });

  let analyzed = 0;
  for (const ad of unanalyzedAds) {
    try {
      await analyzeAd(organizationId, userId, ad.id);
      analyzed++;
    } catch (err) {
      console.error(`[googleCreativeIntelligence] failed to analyze ad ${ad.id}:`, err.message);
    }
  }
  return { analyzed, totalUnanalyzed: unanalyzedAds.length };
};

// Performance comes from each AD'S OWN numbers (ad_group_ad metrics, a rolling 30-day window), never from its campaign.
//
// This used to give every ad in a campaign the campaign's ROAS and CTR, on the stated ground that Google doesn't expose per-ad reporting. It does. The cost of that
// was worse than imprecision: three ads with three different headline styles all "performed" identically, and - because each ad counted as a separate data point -
// ONE campaign with three ads satisfied the 3-ad minimum, so a "winning pattern" could be declared from a single observation.
//
// Now: an ad has performance only if it has actually run enough (500+ impressions); with no per-ad data synced there is NO performance (it never falls back to the
// campaign); and a comparison between ads is strongest INSIDE an ad group, where they compete for the same impressions (see googleAssetIntelligence).
const getPerformanceReport = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const analyses = await GoogleAdAnalysis.findAll({
    where: { organizationId },
    include: [{ model: GoogleAd, as: 'ad', include: [{ model: GoogleAdGroup, as: 'adGroup', include: [{ model: GoogleCampaign, as: 'campaign' }] }] }],
    order: [['analyzedAt', 'DESC']],
  });
  const perf = analyses.length ? await GoogleAdPerformance.findAll({ where: { googleAdRef: analyses.map((a) => a.googleAdId), windowDays: 30 } }) : [];
  const perfByAd = new Map(perf.map((p) => [p.googleAdRef, p]));

  const rows = [];
  for (const analysis of analyses) {
    const p = perfByAd.get(analysis.googleAdId);
    const m = p ? adMetrics(p) : null;
    const performance = m && m.impressions >= ASSET_THRESHOLDS.MIN_IMPRESSIONS_PER_AD
      ? { spend: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, roas: m.roas, ctr: m.ctr, convRate: m.convRate, cpa: m.cpa }
      : null;
    rows.push({
      adName: analysis.ad?.name,
      adGroupName: analysis.ad?.adGroup?.name,
      attributes: {
        headlineTheme: analysis.headlineTheme,
        descriptionAngle: analysis.descriptionAngle,
        hasNumbers: analysis.hasNumbers,
        hasPrice: analysis.hasPrice,
        lengthCategory: analysis.lengthCategory,
      },
      performance,
      performanceSource: 'ad',
    });
  }
  return rows;
};

// Real, computed statistics - the exact same methodology as Meta's
// Creative DNA (same thresholds, same "beat baseline by 20%+ with 2+
// ads" bar) applied to this platform's genuinely different attributes.
const computeAttributeStats = async (organizationId, userId) => {
  const rows = await getPerformanceReport(organizationId, userId);
  const withPerformance = rows.filter((r) => r.performance && r.performance.spend > 0);
  if (withPerformance.length < MIN_ADS_FOR_REPORT) {
    return {
      sufficientData: false,
      adsAnalyzedCount: withPerformance.length,
      stats: null,
      reason: rows.length > 0 && withPerformance.length === 0
        ? `None of the ${rows.length} analyzed ads has per-ad performance yet - either it hasn't been synced, or the ads haven't had ${ASSET_THRESHOLDS.MIN_IMPRESSIONS_PER_AD}+ impressions.`
        : `${withPerformance.length} analyzed ads have enough per-ad data; ${MIN_ADS_FOR_REPORT} are needed.`,
    };
  }

  const overallRoas = average(withPerformance.map((r) => r.performance.roas).filter((v) => v != null));
  const overallCtr = average(withPerformance.map((r) => r.performance.ctr).filter((v) => v != null));
  const overallConvRate = average(withPerformance.map((r) => r.performance.convRate).filter((v) => v != null));

  const stats = {};
  for (const attr of ATTRIBUTES) {
    const groups = {};
    for (const row of withPerformance) {
      const value = row.attributes[attr];
      if (value == null) continue;
      const key = String(value);
      groups[key] = groups[key] || [];
      groups[key].push(row.performance);
    }
    const groupStats = Object.entries(groups)
      .filter(([, perfList]) => perfList.length >= MIN_GROUP_SIZE)
      .map(([value, perfList]) => {
        const avgRoas = average(perfList.map((p) => p.roas).filter((v) => v != null));
        const avgCtr = average(perfList.map((p) => p.ctr).filter((v) => v != null));
        const avgConvRate = average(perfList.map((p) => p.convRate).filter((v) => v != null));
        return { value, count: perfList.length, avgRoas, avgCtr, avgConvRate };
      });
    const winner = groupStats.find(
      (g) => (overallRoas && g.avgRoas != null && g.avgRoas >= overallRoas * WINNING_THRESHOLD) ||
             (overallCtr && g.avgCtr != null && g.avgCtr >= overallCtr * WINNING_THRESHOLD) ||
             (overallConvRate && g.avgConvRate != null && g.avgConvRate >= overallConvRate * WINNING_THRESHOLD)
    );
    stats[attr] = { groups: groupStats, winner: winner || null };
  }

  return { sufficientData: true, adsAnalyzedCount: withPerformance.length, overallRoas, overallCtr, overallConvRate, perAd: true, stats };
};

const SYSTEM_PROMPT_DNA = `You are narrating real, already-computed statistics about which Google Search ad copy attributes perform best - you are NOT finding the pattern yourself, only explaining numbers already given to you. If no attribute shows a genuine winner, say so honestly rather than forcing a conclusion.

Respond with ONLY a JSON object: {"narrative": "2-4 sentences explaining the real findings"}`;

const generateReport = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const computed = await computeAttributeStats(organizationId, userId);
  if (!computed.sufficientData) {
    throw new AppError(
      `Not enough analyzed ads yet for a reliable report - ${computed.adsAnalyzedCount} analyzed, ${MIN_ADS_FOR_REPORT} needed.`,
      400,
      'INSUFFICIENT_DATA'
    );
  }

  const raw = await aiProvider.generateText({
    json: true,
    system: SYSTEM_PROMPT_DNA,
    prompt: `Real computed stats: ${JSON.stringify(computed.stats)}\nOverall baseline ROAS: ${computed.overallRoas}, CTR: ${computed.overallCtr}, conversion rate: ${computed.overallConvRate}`,
    maxTokens: 500,
  });
  const parsed = parseAiJson(raw) || {};

  return GoogleAdDnaReport.create({
    organizationId,
    winningHeadlineTheme: computed.stats.headlineTheme.winner?.value || null,
    winningDescriptionAngle: computed.stats.descriptionAngle.winner?.value || null,
    winningHasNumbers: computed.stats.hasNumbers.winner ? computed.stats.hasNumbers.winner.value === 'true' : null,
    winningHasPrice: computed.stats.hasPrice.winner ? computed.stats.hasPrice.winner.value === 'true' : null,
    winningLengthCategory: computed.stats.lengthCategory.winner?.value || null,
    narrative: parsed.narrative || 'No clear winning pattern found yet.',
    supportingStats: computed.stats,
    adsAnalyzedCount: computed.adsAnalyzedCount,
    basis: 'per_ad', // computed from each ad's own performance - the only kind that may steer new ads
    createdByUserId: userId,
  });
};

const listReports = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleAdDnaReport.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

// Mirrors creativeDna.service.js's getLatestDnaContext exactly - the
// same reusable pattern feeding Meta's Campaign Planner/Builder, just
// formatting Google's real winning attributes (headline theme,
// description angle) instead of Meta's visual-creative ones.
const getLatestDnaContext = async (organizationId) => {
  // Only a report built from each ad's OWN performance may steer new ads. Earlier reports (basis NULL) were computed from campaign-level numbers that every ad in a
  // campaign inherited - their "winning pattern" can't be trusted, so they stay in the history but are never fed into a new campaign.
  const latest = await GoogleAdDnaReport.findOne({ where: { organizationId, basis: 'per_ad' }, order: [['createdAt', 'DESC']] });
  if (!latest) return null;

  const winners = [
    latest.winningHeadlineTheme && `headline theme: ${latest.winningHeadlineTheme}`,
    latest.winningDescriptionAngle && `description angle: ${latest.winningDescriptionAngle}`,
    latest.winningHasNumbers != null && `${latest.winningHasNumbers ? 'includes' : 'avoids'} numbers`,
    latest.winningHasPrice != null && `${latest.winningHasPrice ? 'includes' : 'avoids'} price mentions`,
    latest.winningLengthCategory && `headline length: ${latest.winningLengthCategory}`,
  ].filter(Boolean);

  if (winners.length === 0) return null;

  return `Proven winning Google ad copy pattern for this business (from ${latest.adsAnalyzedCount} real analyzed ads, use this as a genuine reference point, not a rigid formula to copy verbatim): ${winners.join(', ')}.${latest.narrative ? ` ${latest.narrative}` : ''}`;
};

module.exports = { analyzeAd, analyzeAllUnanalyzed, getPerformanceReport, computeAttributeStats, generateReport, listReports, getLatestDnaContext, MIN_ADS_FOR_REPORT };
