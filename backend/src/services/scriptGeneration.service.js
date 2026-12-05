const aiLog = require('../utils/aiLog.util');
const { Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildPack, GROUNDING_RULE } = require('./contextPack.service');
const contentDnaGuidance = require('./contentDna/guidance');
const contentMemory = require('./contentMemory');
const { getGuidanceText } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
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

const SCRIPT_SYSTEM_PROMPT = (scriptType) => `You are a video scriptwriter. Write a short-form video script for a "${scriptType}" video about the given topic, grounded in the business context below (including its brand voice, where defined).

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

// `options`: { memoryText, dna } - a Content Memory block and a Content DNA guidance object the caller already has (undefined = load them here, so a script is
// written knowing what worked before and what was recently said, the same as hooks and captions).
const generateScript = async (organizationId, userId, params, outPack = {}, options = {}) => {
  const { scriptType, topic, pillarName, hookId } = params;
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const [pack, adLearnings] = await Promise.all([
    buildPack({ organizationId, task: 'video', request: { ...params, topic, pillarName } }),
    getGuidanceText(organizationId, 'meta').catch(() => null),
  ]);
  outPack.pack = pack;
  const contextText = pack.text;
  const memory = await contentMemory.textFor(organizationId, options.memoryText);
  const dna = options.dna === undefined ? await contentDnaGuidance.forOrg(organizationId) : options.dna;

  let hookText = null;
  if (hookId) {
    const hook = await Hook.findOne({ where: { id: hookId, organizationId } });
    hookText = hook?.text || null;
  }

  const promptParts = [
    `Topic: ${topic}`,
    pack.request.pillarName ? `\nContent pillar: ${pack.request.pillarName}` : '',
    hookText ? `\nExisting hook to use as the opening: "${hookText}"` : '',
    adLearnings ? `\n\n${adLearnings}` : '',
    `\n\nBusiness context:\n${contextText}`,
    memory ? `\n\n${memory}` : '',
    dna && dna.text ? `\n\n${dna.text}` : '',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.videoScript,
      system: `${SCRIPT_SYSTEM_PROMPT(scriptType)}\n\n${GROUNDING_RULE}`,
      prompt: promptParts.join(''),
      maxTokens: 2500,
    });
  } catch (err) {
    console.error('[scriptGeneration] AI failed:', err);
    throw new AppError('Could not generate a script right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    aiLog.failure({ operation: 'scriptGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated script. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return { ...parsed, hookId: hookId || null };
};

module.exports = { generateScript };
