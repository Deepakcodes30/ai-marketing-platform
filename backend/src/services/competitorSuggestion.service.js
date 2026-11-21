const aiLog = require('../utils/aiLog.util');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const SUGGESTION_SYSTEM_PROMPT = `You are a market research assistant. Based on the business description below, suggest likely competitors — businesses selling similar products or services to a similar target customer. You do not have live web search access, so these must be treated as educated guesses from general knowledge that the user needs to verify — not confirmed, current facts. If you aren't reasonably confident a business exists, leave its website as null rather than inventing a URL.

Respond with ONLY a JSON object, no other text, no markdown fences:
{"suggestions": [{"name": "string", "website": "string or null", "reason": "string, one sentence"}]}
Suggest at most 5.`;

const suggestCompetitors = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: SUGGESTION_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 1500,
    });
  } catch (err) {
    console.error('[competitorSuggestion] AI failed:', err);
    throw new AppError('Could not generate suggestions right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.suggestions) {
    aiLog.failure({ operation: 'competitorSuggestion', kind: 'parse_failure', raw });
    throw new AppError('Could not parse suggestions. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.suggestions;
};

module.exports = { suggestCompetitors };
