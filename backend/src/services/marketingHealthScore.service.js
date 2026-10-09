const { Op } = require('sequelize');
const {
  MarketingHealthScore,
  BrandProfile,
  ContentPillar,
  SocialPost,
  CampaignAnomaly,
  CreativeDnaReport,
  GoogleAdDnaReport,
  InboxItem,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getCombinedAdsSummary } = require('./adPlatforms.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The targets each dimension is scored against - the single source. They are stored with every score (supportingData.targets) so the app can explain a score
// without keeping its own copy of these numbers.
const HEALTH_TARGETS = { pillars: 3, postsPerMonth: 12, roas: 3, conversionRate: 3, leadsPerMonth: 10 };

// Real, simple, documented thresholds - not fabricated precision. Each
// dimension is scored from 1-3 concrete sub-metrics already available in
// the platform, with the exact formula shown here rather than hidden
// inside a black-box calculation, matching how Anomaly Detection's
// thresholds were kept explicit and explained.

// Content: rewards having a real content pillar strategy AND actually
// publishing consistently, not just planning - 3 posts/week (~12/month)
// is treated as a healthy cadence for a small business.
const scoreContent = async (organizationId) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [pillarCount, publishedCount] = await Promise.all([
    ContentPillar.count({ where: { organizationId } }),
    SocialPost.count({ where: { organizationId, status: 'published', publishedAt: { [Op.gte]: since } } }),
  ]);
  if (pillarCount === 0 && publishedCount === 0) return { score: null, data: { pillarCount, publishedCount } };

  const pillarScore = Math.min(pillarCount / HEALTH_TARGETS.pillars, 1) * 30; // full marks at 3+ pillars
  const publishingScore = Math.min(publishedCount / HEALTH_TARGETS.postsPerMonth, 1) * 70; // full marks at 12+ posts/month (~3/week)
  return { score: Math.round(pillarScore + publishingScore), data: { pillarCount, publishedCount } };
};

// Ads: real ROAS performance, penalized by currently-active anomalies,
// rewarded for having established proven creative patterns (Creative
// DNA). ROAS >= 3x is treated as healthy - a commonly-cited baseline for
// a profitable paid campaign once typical margins are considered.
const scoreAds = async (organizationId, userId) => {
  const result = await getCombinedAdsSummary(organizationId, userId);
  const summary = result?.combined;
  if (!summary || summary.campaignsWithData === 0) return { score: null, data: null };

  const roasScore = summary.roas != null ? Math.min(summary.roas / HEALTH_TARGETS.roas, 1) * 50 : 0;
  const [highAnomalies, mediumAnomalies, dnaReport, googleDnaReport] = await Promise.all([
    CampaignAnomaly.count({ where: { organizationId, status: 'active', severity: 'high' } }),
    CampaignAnomaly.count({ where: { organizationId, status: 'active', severity: 'medium' } }),
    CreativeDnaReport.findOne({ where: { organizationId } }),
    GoogleAdDnaReport.findOne({ where: { organizationId } }),
  ]);
  const anomalyPenalty = Math.min(highAnomalies * 10 + mediumAnomalies * 5, 30);
  const anomalyScore = 30 - anomalyPenalty;
  // Rewards having established proven creative/copy patterns on EITHER
  // platform - a Google-only advertiser shouldn't be penalized just
  // because Meta's Creative DNA specifically doesn't exist for them.
  const dnaScore = dnaReport || googleDnaReport ? 20 : 0;

  return {
    score: Math.round(roasScore + anomalyScore + dnaScore),
    data: { roas: summary.roas, highAnomalies, mediumAnomalies, hasCreativeDna: !!dnaReport, hasGoogleAdDna: !!googleDnaReport },
  };
};

// Conversion: real conversion rate against a 3% baseline, a reasonable
// mid-range benchmark for Meta ad campaigns across most industries.
const scoreConversion = async (organizationId, userId) => {
  const result = await getCombinedAdsSummary(organizationId, userId);
  const summary = result?.combined;
  if (!summary || summary.campaignsWithData === 0 || summary.clicks === 0) return { score: null, data: null };

  const conversionRate = (summary.conversions / summary.clicks) * 100;
  const score = Math.round(Math.min(conversionRate / HEALTH_TARGETS.conversionRate, 1) * 100);
  return { score, data: { conversionRate } };
};

// Retention: honestly has no real data source yet - Phase 13 (Email
// Marketing, WhatsApp, Retention Engine) isn't built. Always insufficient
// data, excluded from the overall average rather than faked.
const scoreRetention = async () => {
  return { score: null, data: { reason: 'Requires Phase 13 (Retention Engine) - not yet built.' } };
};

// Brand: real completeness of the Brand Profile against the fields that
// substantively define a brand's identity (excluding purely cosmetic
// ones like fonts/colors, which matter less for marketing decisions).
const BRAND_FIELDS = ['name', 'description', 'mission', 'vision', 'values', 'targetCustomer', 'positioning', 'usp', 'logoUrl'];
const scoreBrand = async (organizationId) => {
  const profile = await BrandProfile.findOne({ where: { organizationId } });
  if (!profile) return { score: 0, data: { filledFields: 0, totalFields: BRAND_FIELDS.length } };

  const filledFields = BRAND_FIELDS.filter((f) => {
    const value = profile[f];
    return value != null && value !== '' && !(Array.isArray(value) && value.length === 0);
  }).length;
  const score = Math.round((filledFields / BRAND_FIELDS.length) * 100);
  return { score, data: { filledFields, totalFields: BRAND_FIELDS.length } };
};

// Customer acquisition: whether real leads are being generated and
// whether acquisition is even measurable (conversions happening at all) -
// deliberately simple rather than inventing a false-precision CAC
// efficiency benchmark with no real customer-value baseline to compare
// against.
const scoreCustomerAcquisition = async (organizationId, userId) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [leadCount, adsResult] = await Promise.all([
    InboxItem.count({ where: { organizationId, classification: 'lead', createdAt: { [Op.gte]: since } } }),
    getCombinedAdsSummary(organizationId, userId),
  ]);
  const hasConversions = adsResult?.combined && adsResult.combined.conversions > 0;
  if (leadCount === 0 && !hasConversions) return { score: null, data: { leadCount, hasConversions } };

  const leadScore = Math.min(leadCount / HEALTH_TARGETS.leadsPerMonth, 1) * 50; // full marks at 10+ leads/month
  const conversionScore = hasConversions ? 50 : 0;
  return { score: Math.round(leadScore + conversionScore), data: { leadCount, hasConversions } };
};

const calculateScore = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const [content, ads, conversion, retention, brand, customerAcquisition] = await Promise.all([
    scoreContent(organizationId),
    scoreAds(organizationId, userId),
    scoreConversion(organizationId, userId),
    scoreRetention(organizationId),
    scoreBrand(organizationId),
    scoreCustomerAcquisition(organizationId, userId),
  ]);

  const dimensions = { content, ads, conversion, retention, brand, customerAcquisition };
  const available = Object.values(dimensions).filter((d) => d.score != null);
  // Overall is the average of only the dimensions with real data -
  // excluding, not zeroing out, whatever isn't measurable yet, so a
  // missing data source never silently drags the score down.
  const overallScore = available.length > 0 ? Math.round(available.reduce((sum, d) => sum + d.score, 0) / available.length) : 0;

  return MarketingHealthScore.create({
    organizationId,
    overallScore,
    contentScore: content.score,
    adsScore: ads.score,
    conversionScore: conversion.score,
    retentionScore: retention.score,
    brandScore: brand.score,
    customerAcquisitionScore: customerAcquisition.score,
    supportingData: {
      content: content.data,
      ads: ads.data,
      conversion: conversion.data,
      retention: retention.data,
      brand: brand.data,
      customerAcquisition: customerAcquisition.data,
      dimensionsIncludedInOverall: available.length,
      targets: HEALTH_TARGETS,
    },
  });
};

const listScores = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MarketingHealthScore.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], limit: 20 });
};

module.exports = { calculateScore, listScores, HEALTH_TARGETS };
