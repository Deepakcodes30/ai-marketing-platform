const aiLog = require('../utils/aiLog.util');
const { MarketingAudit, MarketingStrategy } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { adsSentence } = require('./brainAvailability.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The sentence about ad accounts / past results is built from what is actually connected (see brainAvailability.service), not assumed.
const STRATEGY_SYSTEM_PROMPT = (availability) => `You are a senior marketing strategist creating a marketing strategy for a business, based on their stated goal and all available business context below (which includes personas, competitor insights, and customer feedback themes where available). Ground the strategy in the actual details given. Don't invent facts not supported by the context. If some context is missing (e.g. no personas defined yet), work with what's given and note in the relevant section that more data would sharpen it.

Important: ${adsSentence(availability)}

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
  "kpis": [{"metric": "string", "target": "string"}],
  "testingStrategy": "string"
}`;

// Marketing Audit results aren't part of Business Brain's general context
// (it's a point-in-time diagnostic, not "world knowledge" about the
// business) - this is a genuinely distinct, non-duplicated need.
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
  const auditSummary = await buildAuditSummary(organizationId);

  const promptParts = [
    `Goal: ${goal}`,
    `\n\nBusiness context:\n${contextText}`,
    auditSummary ? `\n\nLatest marketing audit:\n${auditSummary}` : '\n\nNo marketing audit run yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: STRATEGY_SYSTEM_PROMPT(context.availability),
      prompt: promptParts.join(''),
      maxTokens: 6000,
    });
  } catch (err) {
    console.error('[marketingStrategy] AI generation failed:', err);
    throw new AppError('AI strategy generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const analyzed = parseAiJson(raw);
  if (!analyzed) {
    aiLog.failure({ operation: 'marketingStrategy', kind: 'parse_failure', raw });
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

module.exports = { generateStrategy, listStrategies, deleteStrategy };
