const { CreativeDnaReport } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { getPerformanceReport } = require('./creativeIntelligence.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MIN_ADS_FOR_REPORT = 3; // fewer than this and any "pattern" is just noise
const MIN_GROUP_SIZE = 2; // a single ad sharing a value isn't a pattern, it's one data point
const WINNING_THRESHOLD = 1.2; // an attribute value needs to beat the average by at least 20% to count as a real signal, not noise

const ATTRIBUTES = ['hook', 'format', 'audience', 'ctaCategory', 'lengthCategory', 'emotion', 'funnelStage', 'angle', 'offer', 'placement'];

// Real, computed statistics - grouping every performance-linked analyzed
// ad by each attribute value and comparing average ROAS/CTR against the
// overall baseline. This is what actually finds the pattern; the AI call
// afterward only narrates numbers that are already real, it never guesses
// the pattern itself.
const computeAttributeStats = async (organizationId, userId) => {
  const rows = await getPerformanceReport(organizationId, userId);
  const withPerformance = rows.filter((r) => r.performance && r.performance.spend > 0);

  if (withPerformance.length < MIN_ADS_FOR_REPORT) {
    return { sufficientData: false, adsAnalyzedCount: withPerformance.length, stats: null };
  }

  const overallRoas = average(withPerformance.map((r) => r.performance.roas).filter((v) => v != null));
  const overallCtr = average(withPerformance.map((r) => r.performance.ctr).filter((v) => v != null));

  const stats = {};
  for (const attr of ATTRIBUTES) {
    const groups = {};
    for (const row of withPerformance) {
      const value = row.attributes[attr];
      if (!value) continue;
      groups[value] = groups[value] || [];
      groups[value].push(row.performance);
    }

    const groupStats = Object.entries(groups)
      .filter(([, perfList]) => perfList.length >= MIN_GROUP_SIZE)
      .map(([value, perfList]) => {
        const avgRoas = average(perfList.map((p) => p.roas).filter((v) => v != null));
        const avgCtr = average(perfList.map((p) => p.ctr).filter((v) => v != null));
        return { value, count: perfList.length, avgRoas, avgCtr };
      });

    // "Winning" = a real sample of at least MIN_GROUP_SIZE ads, beating
    // the baseline by the threshold - on ROAS if available for this
    // group, falling back to CTR (ROAS needs real conversion tracking,
    // which not every campaign has set up).
    const winner = groupStats
      .filter((g) => {
        const metric = g.avgRoas != null ? g.avgRoas : g.avgCtr;
        const baseline = g.avgRoas != null ? overallRoas : overallCtr;
        return metric != null && baseline != null && baseline > 0 && metric / baseline >= WINNING_THRESHOLD;
      })
      .sort((a, b) => (b.avgRoas ?? b.avgCtr ?? 0) - (a.avgRoas ?? a.avgCtr ?? 0))[0];

    stats[attr] = { groups: groupStats, winner: winner?.value || null };
  }

  return { sufficientData: true, adsAnalyzedCount: withPerformance.length, overallRoas, overallCtr, stats };
};

const average = (values) => (values.length > 0 ? values.reduce((a, b) => a + Number(b), 0) / values.length : null);

const SYSTEM_PROMPT = `You are summarizing real, already-computed performance statistics about which creative attributes correlate with better-performing ads for this business. You are NOT inventing a pattern - only explain and contextualize the real numbers given to you. If an attribute has no clear winner in the data, say so honestly rather than guessing.

Respond with ONLY a JSON object:
{"narrative": "string - 3-5 sentences explaining the real pattern found, grounded only in the numbers given, honest about any attributes with no clear winner"}`;

// Generates the readable summary FROM the real stats above - the AI's
// only job here is to explain numbers that already exist, not to invent
// the pattern itself.
const generateReport = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const result = await computeAttributeStats(organizationId, userId);
  if (!result.sufficientData) {
    throw new AppError(
      `Not enough data yet for a reliable pattern - only ${result.adsAnalyzedCount} analyzed ad(s) with real performance data. Need at least ${MIN_ADS_FOR_REPORT}. Run more campaigns through Creative Testing and Campaign Builder first.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const statsForPrompt = Object.entries(result.stats)
    .map(([attr, data]) => {
      const groupSummary = data.groups.map((g) => `${g.value} (n=${g.count}, avg ROAS ${g.avgRoas?.toFixed(2) ?? '—'}, avg CTR ${g.avgCtr?.toFixed(2) ?? '—'}%)`).join('; ');
      return `${attr}: ${groupSummary || 'no group had enough sample size'}. Winning value: ${data.winner || 'none clear'}.`;
    })
    .join('\n');

  const prompt = `Overall average ROAS: ${result.overallRoas?.toFixed(2) ?? '—'}x, overall average CTR: ${result.overallCtr?.toFixed(2) ?? '—'}%\nBased on ${result.adsAnalyzedCount} analyzed ads with real performance data.\n\n${statsForPrompt}`;

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: SYSTEM_PROMPT, prompt, maxTokens: 600 });
  } catch (err) {
    console.error('[creativeDna] AI call failed:', err.message);
    throw new AppError('Could not generate the Creative DNA narrative right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }
  const parsed = parseAiJson(raw);

  return CreativeDnaReport.create({
    organizationId,
    winningHook: result.stats.hook.winner,
    winningFormat: result.stats.format.winner,
    winningAudience: result.stats.audience.winner,
    winningCtaCategory: result.stats.ctaCategory.winner,
    winningLengthCategory: result.stats.lengthCategory.winner,
    winningEmotion: result.stats.emotion.winner,
    winningFunnelStage: result.stats.funnelStage.winner,
    narrative: parsed?.narrative || null,
    supportingStats: result.stats,
    adsAnalyzedCount: result.adsAnalyzedCount,
    createdByUserId: userId,
  });
};

const listReports = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return CreativeDnaReport.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

// The actual "AI Creative Learning" mechanism - formats the most recent
// proven-pattern findings as prompt context, so new generation calls are
// informed by what's already worked for THIS business, not starting from
// a blank slate every time. Returns null when no report exists yet, so
// callers can skip this section entirely rather than injecting an empty
// or confusing block.
const getLatestDnaContext = async (organizationId) => {
  const latest = await CreativeDnaReport.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] });
  if (!latest) return null;

  // angle / offer / placement have no dedicated columns - every
  // attribute's full stats (winner included) live in supportingStats, so
  // newer dimensions are read from there rather than needing a migration
  // per dimension.
  const supported = latest.supportingStats || {};
  const winningAngle = supported.angle?.winner;
  const winningOffer = supported.offer?.winner;
  const winningPlacement = supported.placement?.winner;

  const winners = [
    latest.winningHook && `hook: ${latest.winningHook}`,
    latest.winningFormat && `format: ${latest.winningFormat}`,
    latest.winningAudience && `audience: ${latest.winningAudience}`,
    latest.winningCtaCategory && `CTA: ${latest.winningCtaCategory}`,
    latest.winningLengthCategory && `length: ${latest.winningLengthCategory}`,
    latest.winningEmotion && `emotion: ${latest.winningEmotion}`,
    latest.winningFunnelStage && `funnel stage: ${latest.winningFunnelStage}`,
    winningAngle && `message angle: ${winningAngle}`,
    winningOffer && `offer: ${winningOffer === 'none' ? 'no specific offer (plain product ads outperformed promotions)' : winningOffer}`,
    winningPlacement && `placement: ${winningPlacement}`,
  ].filter(Boolean);

  if (winners.length === 0) return null;

  return `Proven winning creative pattern for this business (from ${latest.adsAnalyzedCount} real analyzed ads, use this as a genuine reference point, not a rigid formula to copy verbatim - some fresh variation is still valuable): ${winners.join(', ')}.${latest.narrative ? ` ${latest.narrative}` : ''}`;
};

module.exports = { generateReport, listReports, computeAttributeStats, getLatestDnaContext, MIN_ADS_FOR_REPORT };
