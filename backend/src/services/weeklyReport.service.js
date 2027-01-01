const { Op } = require('sequelize');
const { runAs } = require('../utils/requestContext.util');
const {
  WeeklyReport,
  MetaCampaignInsight,
  MetaCampaign,
  GoogleCampaign,
  GoogleAdInsight,
  CampaignAnomaly,
  OptimizationAction,
  CreativeDnaReport,
  GoogleAdDnaReport,
  MarketingHealthScore,
  CampaignDraft,
  GoogleCampaignDraft,
  Organization,
  OrganizationMember,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getFollowerGrowth } = require('./socialGrowth.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Real week-over-week ad performance, summed directly from insight rows
// in two explicit 7-day windows - not a rolling average, an actual
// this-week-vs-last-week comparison.
const getWeekOverWeekAds = async (organizationId) => {
  const metaCampaigns = await MetaCampaign.findAll({ where: { organizationId }, attributes: ['id'] });
  const metaCampaignIds = metaCampaigns.map((c) => c.id);
  const googleCampaigns = await GoogleCampaign.findAll({ where: { organizationId }, attributes: ['id'] });
  const googleCampaignIds = googleCampaigns.map((c) => c.id);
  if (metaCampaignIds.length === 0 && googleCampaignIds.length === 0) return null;

  const now = new Date();
  const thisWeekStart = new Date(now.getTime() - WEEK_MS);
  const lastWeekStart = new Date(now.getTime() - 2 * WEEK_MS);

  const sumWindow = async (start, end) => {
    const [metaRows, googleRows] = await Promise.all([
      metaCampaignIds.length > 0
        ? MetaCampaignInsight.findAll({ where: { campaignId: { [Op.in]: metaCampaignIds }, syncedAt: { [Op.gte]: start, [Op.lt]: end } } })
        : [],
      googleCampaignIds.length > 0
        ? GoogleAdInsight.findAll({ where: { campaignId: { [Op.in]: googleCampaignIds }, syncedAt: { [Op.gte]: start, [Op.lt]: end } } })
        : [],
    ]);
    const spend = metaRows.reduce((s, r) => s + Number(r.spend || 0), 0) + googleRows.reduce((s, r) => s + Number(r.spend || 0), 0);
    const revenue =
      metaRows.reduce((s, r) => s + Number(r.revenue || 0), 0) + googleRows.reduce((s, r) => s + Number(r.conversionsValue || 0), 0);
    const conversions =
      metaRows.reduce((s, r) => s + Number(r.conversions || 0), 0) + googleRows.reduce((s, r) => s + Number(r.conversions || 0), 0);
    return { spend, revenue, conversions, roas: spend > 0 ? revenue / spend : null };
  };

  const thisWeek = await sumWindow(thisWeekStart, now);
  const lastWeek = await sumWindow(lastWeekStart, thisWeekStart);
  return { thisWeek, lastWeek };
};

// Real events from the past 7 days across everything already built -
// anomalies, recommendations, automated actions, and any new Creative
// DNA findings - the actual substance a weekly report should reference.
const getWeeklyEvents = async (organizationId) => {
  const since = new Date(Date.now() - WEEK_MS);

  const [anomalies, actions, dnaReport, googleDnaReport, pendingMetaDrafts, pendingGoogleDrafts] = await Promise.all([
    CampaignAnomaly.findAll({
      where: { organizationId, detectedAt: { [Op.gte]: since } },
      include: [
        { model: MetaCampaign, as: 'campaign', attributes: ['name'] },
        { model: GoogleCampaign, as: 'googleCampaign', attributes: ['name'] },
      ],
    }),
    OptimizationAction.findAll({ where: { organizationId, createdAt: { [Op.gte]: since } } }),
    CreativeDnaReport.findOne({ where: { organizationId, createdAt: { [Op.gte]: since } }, order: [['createdAt', 'DESC']] }),
    GoogleAdDnaReport.findOne({ where: { organizationId, createdAt: { [Op.gte]: since } }, order: [['createdAt', 'DESC']] }),
    CampaignDraft.count({ where: { organizationId, status: 'draft' } }),
    GoogleCampaignDraft.count({ where: { organizationId, status: 'draft' } }),
  ]);

  return { anomalies, actions, dnaReport, googleDnaReport, pendingMetaDrafts, pendingGoogleDrafts };
};

const SYSTEM_PROMPT = `You are writing a weekly marketing report from real, already-computed data - you are NOT inventing numbers or events, only explaining and contextualizing what's given to you. Follow this exact 4-part structure:

- whatHappened: 2-4 sentences on the real week-over-week numbers and what actually occurred (be specific with the real figures given)
- why: 2-3 sentences explaining the likely cause, grounded in the real anomalies/events given - if nothing notable happened, say so honestly rather than inventing a cause
- whatWeLearned: 1-3 sentences on any new Creative DNA findings this week, or say there's nothing new to report if none exists
- whatToDoNext: 2-3 sentences, concrete and specific, referencing real pending recommendations/actions given - if there's nothing pending, say performance is on track and no action is needed

Respond with ONLY a JSON object: {"whatHappened": "string", "why": "string", "whatWeLearned": "string", "whatToDoNext": "string"}`;

const generateReport = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const [adsComparison, events, organicGrowth, recentHealthScores] = await Promise.all([
    getWeekOverWeekAds(organizationId),
    getWeeklyEvents(organizationId),
    getFollowerGrowth(organizationId, 7),
    MarketingHealthScore.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], limit: 2 }),
  ]);

  const promptParts = [];
  if (adsComparison) {
    const { thisWeek, lastWeek } = adsComparison;
    promptParts.push(
      `This week's combined ad performance (Meta + Google Ads): spend ${thisWeek.spend.toFixed(2)}, revenue ${thisWeek.revenue.toFixed(2)}, conversions ${thisWeek.conversions}, ROAS ${thisWeek.roas?.toFixed(2) ?? 'n/a'}`,
      `Prior week's combined ad performance: spend ${lastWeek.spend.toFixed(2)}, revenue ${lastWeek.revenue.toFixed(2)}, conversions ${lastWeek.conversions}, ROAS ${lastWeek.roas?.toFixed(2) ?? 'n/a'}`
    );
  } else {
    promptParts.push('No ad platform data connected yet this week.');
  }
  promptParts.push(`Organic follower growth this week: ${organicGrowth.growth >= 0 ? '+' : ''}${organicGrowth.growth} across ${organicGrowth.accountsWithData} connected account(s).`);

  if (recentHealthScores.length > 0) {
    const latest = recentHealthScores[0];
    const previous = recentHealthScores[1];
    if (previous) {
      const change = latest.overallScore - previous.overallScore;
      promptParts.push(`Marketing Health Score: ${latest.overallScore}/100 (${change >= 0 ? '+' : ''}${change} from the previous calculation).`);
    } else {
      promptParts.push(`Marketing Health Score: ${latest.overallScore}/100 (first calculation, no prior score to compare against).`);
    }
  }

  if (events.anomalies.length > 0) {
    promptParts.push(`\nAnomalies detected this week:\n${events.anomalies.map((a) => `- [${a.severity}] ${a.type} on "${a.campaign?.name || a.googleCampaign?.name}": ${a.explanation}`).join('\n')}`);
  } else {
    promptParts.push('\nNo anomalies detected this week.');
  }

  const proposedActions = events.actions.filter((a) => a.status === 'proposed');
  const executedActions = events.actions.filter((a) => a.status === 'executed');
  if (executedActions.length > 0) {
    promptParts.push(`\nOptimization actions taken this week:\n${executedActions.map((a) => `- ${a.description}`).join('\n')}`);
  }
  if (proposedActions.length > 0) {
    promptParts.push(`\nOptimization actions awaiting your review:\n${proposedActions.map((a) => `- ${a.description}`).join('\n')}`);
  }
  const totalPendingDrafts = events.pendingMetaDrafts + events.pendingGoogleDrafts;
  if (totalPendingDrafts > 0) {
    promptParts.push(
      `\n${totalPendingDrafts} campaign draft(s) are sitting unapproved, waiting for review before they can go live: ${events.pendingMetaDrafts} on Meta, ${events.pendingGoogleDrafts} on Google.`
    );
  }

  if (events.dnaReport) {
    promptParts.push(`\nNew Meta Creative DNA findings this week: ${events.dnaReport.narrative || 'winning pattern updated'}`);
  }
  if (events.googleDnaReport) {
    promptParts.push(`\nNew Google Ad Copy DNA findings this week: ${events.googleDnaReport.narrative || 'winning pattern updated'}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 800 });
  } catch (err) {
    console.error('[weeklyReport] AI call failed:', err.message);
    throw new AppError('Could not generate the weekly report right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }
  const parsed = parseAiJson(raw);
  if (!parsed?.whatHappened) {
    throw new AppError('Could not generate a valid weekly report. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  const periodEnd = new Date();
  const periodStart = new Date(periodEnd.getTime() - WEEK_MS);

  return WeeklyReport.create({
    organizationId,
    periodStart: periodStart.toISOString().slice(0, 10),
    periodEnd: periodEnd.toISOString().slice(0, 10),
    whatHappened: parsed.whatHappened,
    why: parsed.why,
    whatWeLearned: parsed.whatWeLearned,
    whatToDoNext: parsed.whatToDoNext,
    supportingData: {
      ads: adsComparison,
      organicGrowth,
      anomalyCount: events.anomalies.length,
      actionsExecuted: executedActions.length,
      actionsProposed: proposedActions.length,
      healthScore: recentHealthScores[0]?.overallScore ?? null,
      previousHealthScore: recentHealthScores[1]?.overallScore ?? null,
      pendingMetaDrafts: events.pendingMetaDrafts,
      pendingGoogleDrafts: events.pendingGoogleDrafts,
    },
    createdByUserId: userId,
  });
};

const listReports = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return WeeklyReport.findAll({ where: { organizationId }, order: [['periodEnd', 'DESC']] });
};

// System-level - generates a report for every organization whose last
// report is 7+ days old (or has never had one), for a scheduled weekly
// job rather than requiring someone to remember to click a button.
const generateWeeklyReportsForAll = async () => {
  const organizations = await Organization.findAll({ where: { status: 'active' } });
  let generated = 0;
  for (const org of organizations) {
    const latest = await WeeklyReport.findOne({ where: { organizationId: org.id }, order: [['createdAt', 'DESC']] });
    const dueForReport = !latest || Date.now() - new Date(latest.createdAt).getTime() >= WEEK_MS;
    if (!dueForReport) continue;

    const ownerMembership = await OrganizationMember.findOne({ where: { organizationId: org.id, role: 'owner' } });
    if (!ownerMembership) continue; // need a real user context for the membership check inside generateReport

    // The report compares the latest two health scores, so make sure the latest is this week's rather than depend on which daily job ran first.
    try { await require('./marketingHealthScore.service').snapshotIfDue(org.id); } catch (err) { console.error(`[weeklyReport] health score for org ${org.id} failed:`, err.message); }
    try {
      await runAs({ organizationId: org.id, job: 'weeklyReport' }, () => generateReport(org.id, ownerMembership.userId));
      generated++;
    } catch (err) {
      console.error(`[weeklyReport] scheduled generation failed for org ${org.id}:`, err.message);
    }
  }
  return { generated };
};

module.exports = { generateReport, listReports, generateWeeklyReportsForAll };
