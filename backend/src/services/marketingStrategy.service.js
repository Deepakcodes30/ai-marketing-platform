const { Persona, CustomerLanguageReport, MarketingAudit, MarketingStrategy } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { buildCompetitorSummary } = require('./marketingAudit.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const STRATEGY_SYSTEM_PROMPT = `You are a senior marketing strategist creating a marketing strategy for a business, based on their stated goal and all available business context below. Ground the strategy in the actual details given — personas, competitor insights, customer feedback themes, and audit findings, where available. Don't invent facts not supported by the context. If some context is missing (e.g. no personas defined yet), work with what's given and note in the relevant section that more data would sharpen it.

Important: this business has no advertising account connected and no historical campaign performance data. Present the advertising strategy and budget allocation as a reasoned starting plan to test and refine — not as something backed by this business's own past results.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "marketingObjectives": ["string", ...],
  "targetAudience": "string",
  "positioning": "string",
  "channels": ["string", ...],
  "contentStrategy": "string",
  "advertisingStrategy": "string",
  "budgetAllocation": "string",
  "customerAcquisitionStrategy": "string",
  "retentionStrategy": "string",
  "kpis": ["string", ...],
  "testingStrategy": "string"
}`;

const buildPersonaSummary = async (organizationId) => {
  const personas = await Persona.findAll({
    where: { organizationId },
    limit: 5,
    order: [['createdAt', 'DESC']],
  });
  if (personas.length === 0) return null;

  return personas
    .map(
      (p) =>
        `${p.name}: goals - ${(p.goals || []).join(', ') || 'n/a'}; pain points - ${(p.painPoints || []).join(', ') || 'n/a'}`
    )
    .join('\n');
};

const buildCustomerLanguageSummary = async (organizationId) => {
  const report = await CustomerLanguageReport.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });
  if (!report) return null;

  const d = report.analyzedData;
  return [
    `Common problems: ${(d.commonProblems || []).join(', ') || 'n/a'}`,
    `Objections: ${(d.objections || []).join(', ') || 'n/a'}`,
    `Positive themes: ${(d.positiveThemes || []).join(', ') || 'n/a'}`,
  ].join('\n');
};

const buildAuditSummary = async (organizationId) => {
  const audit = await MarketingAudit.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });
  if (!audit) return null;

  const lines = [`Overall marketing health score: ${audit.overallScore ?? 'n/a'} (based on ${audit.categoriesScored} categories)`];
  for (const [key, dim] of Object.entries(audit.dimensions)) {
    if (dim.available) lines.push(`${key}: score ${dim.score} — ${dim.summary}`);
  }
  return lines.join('\n');
};

const generateStrategy = async (organizationId, userId, goal) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const personaSummary = await buildPersonaSummary(organizationId);
  const competitorSummary = await buildCompetitorSummary(organizationId);
  const languageSummary = await buildCustomerLanguageSummary(organizationId);
  const auditSummary = await buildAuditSummary(organizationId);

  const promptParts = [
    `Goal: ${goal}`,
    `\n\nBusiness context:\n${contextText}`,
    personaSummary ? `\n\nCustomer personas:\n${personaSummary}` : '\n\nNo customer personas defined yet.',
    competitorSummary
      ? `\n\nCompetitor insights:\n${competitorSummary}`
      : '\n\nNo competitor analysis available yet.',
    languageSummary
      ? `\n\nCustomer feedback themes:\n${languageSummary}`
      : '\n\nNo customer feedback analyzed yet.',
    auditSummary ? `\n\nLatest marketing audit:\n${auditSummary}` : '\n\nNo marketing audit run yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: STRATEGY_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 4000,
    });
  } catch (err) {
    console.error('[marketingStrategy] AI generation failed:', err);
    throw new AppError('AI strategy generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const analyzed = parseAiJson(raw);
  if (!analyzed) {
    console.error('[marketingStrategy] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the strategy. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return MarketingStrategy.create({ organizationId, goal, strategy: analyzed });
};

const listStrategies = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MarketingStrategy.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteStrategy = async (organizationId, userId, strategyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const strategy = await MarketingStrategy.findOne({ where: { id: strategyId, organizationId } });
  if (!strategy) throw new AppError('Strategy not found.', 404, 'NOT_FOUND');
  await strategy.destroy();
};

module.exports = { generateStrategy, listStrategies, deleteStrategy, buildPersonaSummary, buildCustomerLanguageSummary };
