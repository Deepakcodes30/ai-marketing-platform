const contentDnaGuidance = require('./contentDna/guidance');
const aiLog = require('../utils/aiLog.util');
const { Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildPack, GROUNDING_RULE } = require('./contextPack.service');
const { getGuidanceText } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const { textFor } = require('./contentMemory');
const AppError = require('../errors/AppError');
const { PLATFORMS } = require('../validators/caption.validator');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const CAPTION_SYSTEM_PROMPT = `You are a social media copywriter. Generate a platform-native caption/post/description for each requested platform, grounded in the business context below (including its brand voice, where defined). Respect each platform's real conventions rather than writing the same text five times:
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

// `hookText` builds the captions around that opening line without a stored hook (used while a draft is being improved). `feedback` is a list of editor's notes
// on the previous draft, applied on top of the same prompt.
// The person's typed choices (productId, personaId, pillarId, objective, tone, hookStyle, cta, direction) arrive beside `topic`; `pack` is a ready context pack
// (see contextPack.service) when the caller already built one for this piece, so it is not built twice.
const generateCaptions = async (organizationId, userId, params) => {
  const { topic, pillarName, hookId, platforms, hookText: hookOverride, feedback, memoryText, dna: givenDna } = params;
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const requestedPlatforms = platforms?.length ? platforms : PLATFORMS;

  const [pack, dnaContext] = await Promise.all([
    params.pack || buildPack({ organizationId, task: 'social_post', request: { ...params, topic, pillarName, platforms: requestedPlatforms } }),
    getGuidanceText(organizationId, 'meta').catch(() => null),
  ]);
  const contextText = pack.text;
  const memory = await textFor(organizationId, memoryText);
  const dna = givenDna === undefined ? await contentDnaGuidance.forOrg(organizationId) : givenDna;

  let hookText = hookOverride || null;
  if (!hookText && hookId) {
    const hook = await Hook.findOne({ where: { id: hookId, organizationId } });
    hookText = hook?.text || null;
  }

  const promptParts = [
    `Topic: ${topic}`,
    pack.request.pillarName ? `\nContent pillar: ${pack.request.pillarName}` : pillarName ? `\nContent pillar: ${pillarName}` : '',
    hookText ? `\nExisting hook to build around: "${hookText}"` : '',
    `\nPlatforms requested: ${requestedPlatforms.join(', ')}`,
    `\n\nBusiness context:\n${contextText}`,
    dnaContext ? `\n\n${dnaContext}` : '',
    memory ? `\n\n${memory}` : '',
    dna && dna.text ? `\n\n${dna.text}` : '',
    feedback && feedback.length ? `\n\nEDITOR'S NOTES ON THE PREVIOUS DRAFT (apply them; keep everything that already works):\n${feedback.map((f) => `- ${f}`).join('\n')}` : '',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.captions,
      system: `${CAPTION_SYSTEM_PROMPT}\n\n${GROUNDING_RULE}`,
      prompt: promptParts.join(''),
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[captionGeneration] AI failed:', err);
    throw new AppError('Could not generate captions right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.captions) {
    aiLog.failure({ operation: 'captionGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated captions. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // Tag each variation with the real hookId used, so a follow-up bulk-create
  // stores an actual foreign key rather than a frozen text copy.
  return parsed.captions.map((c) => ({ ...c, hookId: hookId || null }));
};

module.exports = { generateCaptions };
