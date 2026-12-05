const aiLog = require('../utils/aiLog.util');
const { saveSection } = require('./strategy.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { postingSentence } = require('./brainAvailability.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const { buildEvidenceText } = require('./strategyEvidence.service');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// The sentence about connected accounts / post results is built from what is actually connected (see brainAvailability.service), not assumed.
const STRATEGY_SYSTEM_PROMPT = (availability) => `You are a content strategist creating a practical content strategy for a business, based on the content pillars, personas, active marketing goals, and business context below. Ground every recommendation in what's actually given — reference pillars and personas by name where relevant. Don't invent pillars, personas, or goals that weren't provided. If no content pillars are included, recommend a sensible starting mix and note that defining pillars first would sharpen this.

Important: ${postingSentence(availability)}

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
  const contextText = formatContextAsText(context) + await buildEvidenceText(organizationId, userId);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.contentStrategy,
      system: STRATEGY_SYSTEM_PROMPT(context.availability),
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

  // A new Strategy version: the new content section, with the marketing section kept as it is.
  return saveSection(organizationId, 'content', { data: parsed });
};

module.exports = { generateContentStrategy };
