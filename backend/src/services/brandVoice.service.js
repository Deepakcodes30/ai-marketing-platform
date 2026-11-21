const aiLog = require('../utils/aiLog.util');
const { BrandVoiceProfile } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const VOICE_SYSTEM_PROMPT = `You are a brand voice strategist. Study the business context below — including any existing website copy, real customer language, and competitor content style already included in it — and define a clear, actionable brand voice profile. Ground this in what's actually given — reference real recurring words or phrases from the customer language or website copy where relevant, rather than inventing generic voice descriptions. Where competitor content style is included, use it to differentiate this brand (note what to move away from), not to imitate it.

Also define the brand's rules: things content should always do, and things it should never say or do.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "wordsToUse": ["string", ...],
  "wordsToAvoid": ["string", ...],
  "sentenceStyle": "string",
  "emotionalTone": "string",
  "formattingRules": ["string", ...],
  "alwaysRules": ["string", ...],
  "neverRules": ["string", ...]
}`;

const getBrandVoice = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return BrandVoiceProfile.findOne({ where: { organizationId } });
};

const upsertBrandVoice = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const [profile, created] = await BrandVoiceProfile.findOrCreate({
    where: { organizationId },
    defaults: { organizationId, ...data },
  });
  if (!created) {
    await profile.update(data);
  }
  return profile;
};

// Note: buildContext() already includes any existing brand voice, website
// copy, customer language, and competitor style in the assembled context.
// When generating for the first time, that section is simply empty/absent
// — no circular dependency, just reading current state.
const generateBrandVoice = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.brandVoice,
      system: VOICE_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[brandVoice] AI generation failed:', err);
    throw new AppError('AI brand voice generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    aiLog.failure({ operation: 'brandVoice', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated brand voice. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return upsertBrandVoice(organizationId, userId, parsed);
};

module.exports = { getBrandVoice, upsertBrandVoice, generateBrandVoice };
