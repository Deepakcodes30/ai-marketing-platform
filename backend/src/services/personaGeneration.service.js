const aiLog = require('../utils/aiLog.util');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const PERSONA_GENERATION_SYSTEM_PROMPT = `You are a market research analyst creating customer personas for a business, grounded in the actual business context provided below — not generic personas. If the context doesn't have enough detail for a field, keep it brief and general rather than inventing overly specific facts.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "personas": [
    {
      "name": "string (a realistic descriptive name, e.g. 'Busy Professional Priya')",
      "demographics": {"ageRange": "string", "gender": "string", "location": "string", "occupation": "string", "incomeLevel": "string"},
      "goals": ["string", ...],
      "painPoints": ["string", ...],
      "desires": ["string", ...],
      "objections": ["string", ...],
      "buyingTriggers": ["string", ...],
      "buyingBarriers": ["string", ...],
      "preferredChannels": ["string", ...],
      "contentPreferences": ["string", ...]
    }
  ]
}
Generate exactly 3 distinct personas.`;

const generatePersonaSuggestions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.personas,
      system: PERSONA_GENERATION_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 5000,
    });
  } catch (err) {
    console.error('[personaGeneration] AI failed:', err);
    throw new AppError('Could not generate personas right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.personas) {
    aiLog.failure({ operation: 'personaGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated personas. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.personas;
};

module.exports = { generatePersonaSuggestions };
