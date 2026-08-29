const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getBrandVoice } = require('./brandVoice.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');
const { PLATFORMS } = require('../validators/caption.validator');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const CAPTION_SYSTEM_PROMPT = `You are a social media copywriter. Generate a platform-native caption/post/description for each requested platform, grounded in the business context and brand voice below. Respect each platform's real conventions rather than writing the same text five times:
- instagram: engaging caption, can include emojis, pairs with relevant hashtags
- facebook: slightly longer, conversational, community-oriented, minimal or no hashtags
- linkedin: professional tone, business value or thought-leadership framing, no emojis, no hashtag spam
- tiktok: short, punchy, casual, trend-aware description
- youtube: longer, descriptive, SEO-friendly video description

If an existing hook (opening line) is provided, build the Instagram/Facebook/TikTok captions around it as the opening. Only include a "hashtags" array for platforms where hashtags are a real convention (instagram, tiktok); omit or leave empty for the others.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "captions": [
    {"platform": "instagram", "text": "string", "hashtags": ["string", ...]},
    {"platform": "facebook", "text": "string", "hashtags": []},
    {"platform": "linkedin", "text": "string", "hashtags": []},
    {"platform": "tiktok", "text": "string", "hashtags": ["string", ...]},
    {"platform": "youtube", "text": "string", "hashtags": []}
  ]
}
Only include the platforms actually requested.`;

const buildBrandVoiceSummary = (voice) => {
  if (!voice) return null;
  const parts = [];
  if (voice.wordsToUse?.length) parts.push(`Words to use: ${voice.wordsToUse.join(', ')}`);
  if (voice.wordsToAvoid?.length) parts.push(`Words to avoid: ${voice.wordsToAvoid.join(', ')}`);
  if (voice.sentenceStyle) parts.push(`Sentence style: ${voice.sentenceStyle}`);
  if (voice.emotionalTone) parts.push(`Emotional tone: ${voice.emotionalTone}`);
  return parts.length ? parts.join('\n') : null;
};

const generateCaptions = async (organizationId, userId, { topic, pillarName, hookText, platforms }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const requestedPlatforms = platforms?.length ? platforms : PLATFORMS;

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const voice = await getBrandVoice(organizationId, userId);
  const voiceSummary = buildBrandVoiceSummary(voice);

  const promptParts = [
    `Topic: ${topic}`,
    pillarName ? `\nContent pillar: ${pillarName}` : '',
    hookText ? `\nExisting hook to build around: "${hookText}"` : '',
    `\nPlatforms requested: ${requestedPlatforms.join(', ')}`,
    `\n\nBusiness context:\n${contextText}`,
    voiceSummary ? `\n\nBrand voice:\n${voiceSummary}` : '\n\nNo brand voice profile defined yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: CAPTION_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[captionGeneration] AI failed:', err);
    throw new AppError('Could not generate captions right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.captions) {
    console.error('[captionGeneration] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated captions. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.captions;
};

module.exports = { generateCaptions };
