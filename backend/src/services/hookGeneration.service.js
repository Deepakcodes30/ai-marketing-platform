const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getBrandVoice } = require('./brandVoice.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');
const { HOOK_TYPES } = require('../validators/hook.validator');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const HOOK_SYSTEM_PROMPT = `You are a copywriter generating attention-grabbing hooks (opening lines) for content about the given topic, grounded in the business context below. Generate exactly one hook for each of these 10 types: ${HOOK_TYPES.join(', ')}. Each hook should genuinely fit its type (e.g. "fear" should evoke a real concern, "social_proof" should reference others' experience) and be specific to this business — not generic. If a brand voice profile is given, follow its words to use/avoid, sentence style, and emotional tone.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "hooks": [
    {"type": "curiosity", "text": "string"},
    {"type": "pain", "text": "string"},
    {"type": "desire", "text": "string"},
    {"type": "contrarian", "text": "string"},
    {"type": "story", "text": "string"},
    {"type": "problem", "text": "string"},
    {"type": "benefit", "text": "string"},
    {"type": "social_proof", "text": "string"},
    {"type": "fear", "text": "string"},
    {"type": "education", "text": "string"}
  ]
}`;

const buildBrandVoiceSummary = (voice) => {
  if (!voice) return null;
  const parts = [];
  if (voice.wordsToUse?.length) parts.push(`Words to use: ${voice.wordsToUse.join(', ')}`);
  if (voice.wordsToAvoid?.length) parts.push(`Words to avoid: ${voice.wordsToAvoid.join(', ')}`);
  if (voice.sentenceStyle) parts.push(`Sentence style: ${voice.sentenceStyle}`);
  if (voice.emotionalTone) parts.push(`Emotional tone: ${voice.emotionalTone}`);
  return parts.length ? parts.join('\n') : null;
};

const generateHooks = async (organizationId, userId, topic, pillarName) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const voice = await getBrandVoice(organizationId, userId);
  const voiceSummary = buildBrandVoiceSummary(voice);

  const promptParts = [
    `Topic: ${topic}`,
    pillarName ? `\nContent pillar: ${pillarName}` : '',
    `\n\nBusiness context:\n${contextText}`,
    voiceSummary ? `\n\nBrand voice:\n${voiceSummary}` : '\n\nNo brand voice profile defined yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: HOOK_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 2000,
    });
  } catch (err) {
    console.error('[hookGeneration] AI failed:', err);
    throw new AppError('Could not generate hooks right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.hooks) {
    console.error('[hookGeneration] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated hooks. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.hooks;
};

module.exports = { generateHooks };
