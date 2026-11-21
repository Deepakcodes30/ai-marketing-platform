const aiLog = require('../utils/aiLog.util');
const { ContentStrategy } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const STRATEGY_SYSTEM_PROMPT = `You are a content strategist creating a practical content strategy for a business, based on the content pillars, personas, active marketing goals, and business context below. Ground every recommendation in what's actually given — reference pillars and personas by name where relevant. Don't invent pillars, personas, or goals that weren't provided. If no content pillars are included, recommend a sensible starting mix and note that defining pillars first would sharpen this.

Important: no social media accounts are connected yet, so there is no real data on when this business's actual audience is online. Base "best times to post" on general platform best-practices for this type of business and audience, and note explicitly that it should be refined with real audience data once social accounts are connected.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "contentMix": [{"pillar": "string", "percentage": number}],
  "frequency": "string",
  "platformPlans": [{"platform": "string", "plan": "string"}],
  "bestTimesToPost": [{"platform": "string", "times": "string"}],
  "formatTypes": [{"pillar": "string", "formats": ["string"]}],
  "repurposingPlan": "string"
}
Percentages in contentMix should sum to roughly 100.`;

const generateContentStrategy = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.contentStrategy,
      system: STRATEGY_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 6000,
    });
  } catch (err) {
    console.error('[contentStrategy] AI generation failed:', err);
    throw new AppError('AI content strategy generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    aiLog.failure({ operation: 'contentStrategy', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated strategy. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return ContentStrategy.create({ organizationId, strategy: parsed });
};

const listContentStrategies = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return ContentStrategy.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteContentStrategy = async (organizationId, userId, strategyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const record = await ContentStrategy.findOne({ where: { id: strategyId, organizationId } });
  if (!record) throw new AppError('Content strategy not found.', 404, 'NOT_FOUND');
  await record.destroy();
};

module.exports = { generateContentStrategy, listContentStrategies, deleteContentStrategy };
