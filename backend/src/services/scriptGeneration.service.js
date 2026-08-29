const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getBrandVoice } = require('./brandVoice.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const SCRIPT_TYPE_GUIDANCE = {
  reels: 'Fast-paced, 15-30 seconds, strong hook in the first 2 seconds, quick cuts.',
  tiktok: 'Casual, trend-aware, fast-paced, 15-30 seconds, feels native to the platform.',
  shorts: 'Fast-paced, under 60 seconds, punchy and direct.',
  ugc: 'Authentic, casual, feels like a real customer talking to camera — not overly polished or scripted-sounding.',
  founder_video: "Personal, first-person, story-driven, builds trust through the founder's own voice.",
  product_demo: 'Feature-focused, show the product in actual use, clear visual direction per feature.',
  educational: 'Step-by-step teaching format with a clear, single takeaway.',
  testimonial: 'Customer success story arc: before state, problem, solution (the product), result.',
};

const SCRIPT_SYSTEM_PROMPT = (scriptType) => `You are a video scriptwriter. Write a short-form video script for a "${scriptType}" video about the given topic, grounded in the business context and brand voice below.

Guidance for this script type: ${SCRIPT_TYPE_GUIDANCE[scriptType]}

If an existing hook (opening line) is provided, use it as the script's opening rather than writing a new one.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "hook": "string (the opening line, spoken or on-screen text)",
  "scenes": [
    {"visual": "string (what's shown on screen)", "voiceover": "string (what's said, if anything)", "duration": "string (e.g. '0-3s')"}
  ],
  "cta": "string (the closing call to action)",
  "estimatedLength": "string (e.g. '30 seconds')"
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

const generateScript = async (organizationId, userId, { scriptType, topic, pillarName, hookText }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const voice = await getBrandVoice(organizationId, userId);
  const voiceSummary = buildBrandVoiceSummary(voice);

  const promptParts = [
    `Topic: ${topic}`,
    pillarName ? `\nContent pillar: ${pillarName}` : '',
    hookText ? `\nExisting hook to use as the opening: "${hookText}"` : '',
    `\n\nBusiness context:\n${contextText}`,
    voiceSummary ? `\n\nBrand voice:\n${voiceSummary}` : '\n\nNo brand voice profile defined yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: SCRIPT_SYSTEM_PROMPT(scriptType),
      prompt: promptParts.join(''),
      maxTokens: 2500,
    });
  } catch (err) {
    console.error('[scriptGeneration] AI failed:', err);
    throw new AppError('Could not generate a script right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    console.error('[scriptGeneration] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated script. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed;
};

module.exports = { generateScript };
