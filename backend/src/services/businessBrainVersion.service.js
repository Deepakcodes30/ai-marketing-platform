const crypto = require('crypto');
const { Op, UniqueConstraintError } = require('sequelize');
const { BusinessBrainVersion, CreativeDnaReport, GoogleAdDnaReport, MarketingStrategy, CampaignDraft, GoogleCampaignDraft } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { diffLines } = require('../utils/lineDiff.util');
const AppError = require('../errors/AppError');

// The Business Brain is assembled live from many tables, so "what did the AI know when it built this campaign?" could not be answered afterwards.
// A version is a saved copy of the exact text the AI was given. A new version is made only when that text has actually changed since the latest one,
// so version numbers mean something: v18 -> v19 happened because the business's knowledge changed.
const hashText = (text) => crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');

const summariseContext = (context, text) => ({
  characters: text.length,
  products: context.products?.length || 0,
  personas: context.personas?.length || 0,
  competitors: context.competitors?.length || 0,
  goals: context.activeGoals?.length || 0,
  contentPillars: context.contentPillars?.length || 0,
  hasBrandProfile: Boolean(context.brandProfile),
  hasBrandVoice: Boolean(context.brandVoice),
  hasCustomerLanguage: Boolean(context.latestCustomerLanguageReport),
  hasStrategy: Boolean(context.latestStrategy),
  hasContentStrategy: Boolean(context.latestContentStrategy),
});

// Saves the text as a new version unless it equals the latest one. Two requests racing to write the same next number are settled by the unique
// (organization, version) index: the loser reads again and either finds the identical text already saved or takes the following number.
const recordBrainVersion = async (organizationId, context, text) => {
  const contentHash = hashText(text);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const latest = await BusinessBrainVersion.findOne({ where: { organizationId }, order: [['version', 'DESC']] });
    if (latest && latest.contentHash === contentHash) return latest;
    try {
      return await BusinessBrainVersion.create({
        organizationId,
        version: (latest?.version || 0) + 1,
        contentHash,
        contextText: text,
        summary: summariseContext(context, text),
      });
    } catch (err) {
      if (!(err instanceof UniqueConstraintError) || attempt === 3) throw err;
    }
  }
  return null;
};

const ordinal = async (Model, where, id) => Model.count({ where: { ...where, id: { [Op.lte]: id } } });

const metaDnaWinners = (report) => {
  const stats = report.supportingStats || {};
  return [
    report.winningHook && { dimension: 'hook', value: report.winningHook },
    report.winningFormat && { dimension: 'format', value: report.winningFormat },
    report.winningAudience && { dimension: 'audience', value: report.winningAudience },
    report.winningCtaCategory && { dimension: 'CTA', value: report.winningCtaCategory },
    report.winningLengthCategory && { dimension: 'length', value: report.winningLengthCategory },
    report.winningEmotion && { dimension: 'emotion', value: report.winningEmotion },
    report.winningFunnelStage && { dimension: 'funnel stage', value: report.winningFunnelStage },
    stats.angle?.winner && { dimension: 'angle', value: stats.angle.winner },
    stats.offer?.winner && { dimension: 'offer', value: stats.offer.winner },
    stats.placement?.winner && { dimension: 'placement', value: stats.placement.winner },
  ].filter(Boolean);
};

const googleDnaWinners = (report) => [
  report.winningHeadlineTheme && { dimension: 'headline theme', value: report.winningHeadlineTheme },
  report.winningDescriptionAngle && { dimension: 'description angle', value: report.winningDescriptionAngle },
  report.winningLengthCategory && { dimension: 'headline length', value: report.winningLengthCategory },
].filter(Boolean);

// The Creative DNA report a campaign was built from, as "report vN" (its position among this business's reports of the kind that may steer a campaign).
const resolveCreativeDna = async (organizationId, platform) => {
  const Model = platform === 'google' ? GoogleAdDnaReport : CreativeDnaReport;
  const where = platform === 'google' ? { organizationId, basis: 'per_ad' } : { organizationId };
  const report = await Model.findOne({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']] });
  if (!report) return null;
  const winners = platform === 'google' ? googleDnaWinners(report) : metaDnaWinners(report);
  // A report with no winning attribute is never given to the AI, so it is not recorded as something the campaign used.
  if (!winners.length) return null;
  return { reportId: report.id, version: await ordinal(Model, where, report.id), adsAnalyzed: report.adsAnalyzedCount, winners, createdAt: report.createdAt };
};

const resolveStrategy = async (organizationId, strategyRow) => {
  if (!strategyRow?.strategy) return null;
  return { strategyId: strategyRow.id, version: await ordinal(MarketingStrategy, { organizationId }, strategyRow.id), goal: strategyRow.goal, createdAt: strategyRow.createdAt };
};

// Everything a generation needs to stamp: the Brain version (saved now), the Creative DNA report and the strategy it was looking at.
const snapshotInputs = async ({ organizationId, platform, context, text }) => {
  const brainRow = await recordBrainVersion(organizationId, context, text);
  const [dna, strategy] = await Promise.all([resolveCreativeDna(organizationId, platform), resolveStrategy(organizationId, context.latestStrategy)]);
  return {
    brain: { id: brainRow.id, version: brainRow.version, characters: text.length, summary: brainRow.summary, createdAt: brainRow.createdAt },
    dna,
    strategy,
  };
};

// Used by planners, which only need the stamp.
const stampFor = async (organizationId, platform) => {
  const context = await buildContext(organizationId);
  const text = formatContextAsText(context);
  const inputs = await snapshotInputs({ organizationId, platform, context, text });
  return { businessBrainVersion: inputs.brain.version, strategyVersion: inputs.strategy?.version || null };
};

const countUsage = async (organizationId) => {
  const rows = [];
  for (const Model of [CampaignDraft, GoogleCampaignDraft]) {
    rows.push(...(await Model.findAll({ where: { organizationId, businessBrainVersion: { [Op.ne]: null } }, attributes: ['businessBrainVersion'], raw: true })));
  }
  const counts = {};
  rows.forEach((r) => { counts[r.businessBrainVersion] = (counts[r.businessBrainVersion] || 0) + 1; });
  return counts;
};

const listVersions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [rows, usage, context] = await Promise.all([
    BusinessBrainVersion.findAll({ where: { organizationId }, attributes: { exclude: ['contextText'] }, order: [['version', 'DESC']] }),
    countUsage(organizationId),
    buildContext(organizationId),
  ]);
  const liveHash = hashText(formatContextAsText(context));
  const latest = rows[0] || null;
  return {
    versions: rows.map((r) => ({ id: r.id, version: r.version, createdAt: r.createdAt, summary: r.summary, campaignsBuiltOnIt: usage[r.version] || 0 })),
    latestVersion: latest?.version || null,
    // True when the Brain has changed since the latest saved version: the next campaign built will be saved as the following version.
    hasUnsavedChanges: !latest || latest.contentHash !== liveHash,
  };
};

const getVersion = async (organizationId, userId, version) => {
  await assertMembership(organizationId, userId);
  if (!Number.isInteger(version) || version < 1) throw new AppError('Business Brain version not found.', 404, 'NOT_FOUND');
  const row = await BusinessBrainVersion.findOne({ where: { organizationId, version } });
  if (!row) throw new AppError('Business Brain version not found.', 404, 'NOT_FOUND');
  return { id: row.id, version: row.version, createdAt: row.createdAt, summary: row.summary, contextText: row.contextText };
};

const compareVersions = async (organizationId, userId, fromVersion, toVersion) => {
  await assertMembership(organizationId, userId);
  const rows = await BusinessBrainVersion.findAll({ where: { organizationId, version: [fromVersion, toVersion] } });
  const from = rows.find((r) => r.version === fromVersion);
  const to = rows.find((r) => r.version === toVersion);
  if (!from || !to) throw new AppError('Business Brain version not found.', 404, 'NOT_FOUND');
  const { changes, unchanged, approximate } = diffLines(from.contextText, to.contextText);
  return { from: { version: from.version, createdAt: from.createdAt }, to: { version: to.version, createdAt: to.createdAt }, changes, unchangedLines: unchanged, approximate };
};

module.exports = { hashText, recordBrainVersion, resolveCreativeDna, resolveStrategy, snapshotInputs, stampFor, listVersions, getVersion, compareVersions, metaDnaWinners, googleDnaWinners };
