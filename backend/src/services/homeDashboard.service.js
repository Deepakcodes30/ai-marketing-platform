const { Op } = require('sequelize');
const {
  SocialPost,
  SocialAccount,
  InboxItem,
  CampaignDraft,
  CampaignDraftAd,
  CampaignDraftAdSet,
  CreativeAnalysis,
  CreativeDnaReport,
  BrandProfile,
  Persona,
  MarketingGoal,
  Creative,
  CampaignAnomaly,
  OptimizationAction,
  GoogleAd,
  GoogleAdGroup,
  GoogleCampaign,
  GoogleAdAnalysis,
  GoogleAdDnaReport,
  ContentBatchItem,
  GoogleCampaignDraft,
} = require('../models');
const { MIN_ADS_FOR_REPORT: GOOGLE_MIN_ADS_FOR_REPORT } = require('./googleCreativeIntelligence.service');
const { assertMembership } = require('./organizationAccess.service');
const { listGoals } = require('./marketingGoal.service');
const { currentGoalWhere } = require('../utils/goalStatus.util');
const { getDashboardSummary } = require('./metaAds.service');
const { MIN_ADS_FOR_REPORT } = require('./creativeDna.service');

// Everything a person actually needs to see on login: real goal progress,
// what's about to publish, what needs attention right now, and real ad
// performance - reusing the exact same services those individual pages
// already call, not duplicate aggregation logic.
const getHomeSummary = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const [
    goals,
    upcomingPosts,
    pendingApprovalCount,
    unreadCount,
    escalatedCount,
    draftAwaitingReviewCount,
    adsSummary,
    createdAdIds,
    analyzedAdIds,
    dnaReportCount,
    activeAnomalyCount,
    pendingOptimizationCount,
    googleCreatedAdIds,
    googleAnalyzedAdIds,
    googleDnaReportCount,
    contentItemsReadyCount,
    googleDraftAwaitingReviewCount,
  ] = await Promise.all([
    listGoals(organizationId, userId, { current: true }),
    SocialPost.findAll({
      where: { organizationId, status: 'scheduled', scheduledAt: { [Op.gte]: new Date() } },
      include: [{ model: SocialAccount, as: 'socialAccount', attributes: ['platform', 'accountName'] }],
      order: [['scheduledAt', 'ASC']],
      limit: 5,
    }),
    SocialPost.count({ where: { organizationId, approvalStatus: 'pending' } }),
    InboxItem.count({ where: { organizationId, status: 'unread' } }),
    InboxItem.count({ where: { organizationId, escalated: true, status: { [Op.ne]: 'archived' } } }),
    CampaignDraft.count({ where: { organizationId, status: 'draft' } }),
    getDashboardSummary(organizationId, userId).catch(() => null), // no ad account connected yet is a normal state, not an error
    CampaignDraftAd.findAll({
      where: { metaAdId: { [Op.ne]: null } },
      include: [{ model: CampaignDraftAdSet, as: 'adSet', include: [{ model: CampaignDraft, as: 'campaignDraft', where: { organizationId }, attributes: [] }] }],
      attributes: ['id'],
    }),
    CreativeAnalysis.findAll({ where: { organizationId }, attributes: ['campaignDraftAdId'] }),
    CreativeDnaReport.count({ where: { organizationId } }),
    CampaignAnomaly.count({ where: { organizationId, status: 'active' } }),
    OptimizationAction.count({ where: { organizationId, status: 'proposed' } }),
    GoogleAd.findAll({
      include: [{ model: GoogleAdGroup, as: 'adGroup', include: [{ model: GoogleCampaign, as: 'campaign', where: { organizationId }, attributes: [] }] }],
      attributes: ['id'],
    }),
    GoogleAdAnalysis.findAll({ where: { organizationId }, attributes: ['googleAdId'] }),
    GoogleAdDnaReport.count({ where: { organizationId } }),
    ContentBatchItem.count({ where: { organizationId, status: 'ready' } }),
    GoogleCampaignDraft.count({ where: { organizationId, status: 'draft' } }),
  ]);

  const analyzedIdSet = new Set(analyzedAdIds.map((a) => a.campaignDraftAdId));
  const unanalyzedAdCount = createdAdIds.filter((ad) => !analyzedIdSet.has(ad.id)).length;
  // Only nudge toward generating a DNA report once there's realistically
  // enough analyzed data for one to be meaningful - matches the same
  // MIN_ADS_FOR_REPORT threshold Creative DNA itself enforces, so the
  // dashboard never suggests an action that would just fail.
  const readyForDnaReport = dnaReportCount === 0 && analyzedIdSet.size >= MIN_ADS_FOR_REPORT;

  const googleAnalyzedIdSet = new Set(googleAnalyzedAdIds.map((a) => a.googleAdId));
  const unanalyzedGoogleAdCount = googleCreatedAdIds.filter((ad) => !googleAnalyzedIdSet.has(ad.id)).length;
  const readyForGoogleAdDnaReport = googleDnaReportCount === 0 && googleAnalyzedIdSet.size >= GOOGLE_MIN_ADS_FOR_REPORT;

  return {
    goals: goals.map((g) => ({
      id: g.id,
      metric: g.metric,
      targetValue: g.targetValue,
      latestValue: g.checkins?.[0]?.actualValue ?? null,
      latestRecordedAt: g.checkins?.[0]?.recordedAt ?? null,
    })),
    upcomingPosts: upcomingPosts.map((p) => ({
      id: p.id,
      platform: p.platform,
      accountName: p.socialAccount?.accountName,
      caption: p.caption?.slice(0, 80),
      scheduledAt: p.scheduledAt,
    })),
    needsAttention: {
      pendingApprovalCount,
      unreadInboxCount: unreadCount,
      escalatedComplaintCount: escalatedCount,
      draftCampaignCount: draftAwaitingReviewCount,
      unanalyzedAdCount,
      readyForDnaReport,
      activeAnomalyCount,
      pendingOptimizationCount,
      unanalyzedGoogleAdCount,
      readyForGoogleAdDnaReport,
      contentItemsReadyCount,
      googleDraftCampaignCount: googleDraftAwaitingReviewCount,
    },
    ads: adsSummary && adsSummary.campaignsWithData > 0 ? adsSummary : null,
  };
};

// Real, data-driven setup progress - checks actual entity existence
// rather than a stored "onboarding step" flag, so it stays correct even
// if someone jumps around instead of following the suggested order.
const getSetupChecklist = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);

  const [brandProfile, personaCount, goalCount, socialAccountCount, creativeCount] = await Promise.all([
    BrandProfile.findOne({ where: { organizationId } }),
    Persona.count({ where: { organizationId } }),
    MarketingGoal.count({ where: { organizationId, ...currentGoalWhere() } }), // an ended goal does not count as having one
    SocialAccount.count({ where: { organizationId, status: 'connected' } }),
    Creative.count({ where: { organizationId, status: 'completed' } }),
  ]);

  const brandComplete = !!(brandProfile?.name && brandProfile?.description);

  return [
    { key: 'brand', label: 'Set up your brand profile', complete: brandComplete, href: '/settings?view=brand' },
    { key: 'personas', label: 'Define at least one customer persona', complete: personaCount > 0, href: '/settings?view=personas' },
    { key: 'goals', label: 'Set a marketing goal', complete: goalCount > 0, href: '/marketing-goals' },
    { key: 'social', label: 'Connect a social account', complete: socialAccountCount > 0, href: '/settings/accounts?view=social' },
    { key: 'creative', label: 'Generate your first creative', complete: creativeCount > 0, href: '/content/library?type=images' },
  ];
};

module.exports = { getHomeSummary, getSetupChecklist };
