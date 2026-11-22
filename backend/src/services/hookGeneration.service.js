const aiLog = require('../utils/aiLog.util');
const { assertMembership } = require('./organizationAccess.service');
const { buildPack, GROUNDING_RULE } = require('./contextPack.service');
const { checkClaims } = require('./qualityJudge/claims');
const contentDnaGuidance = require('./contentDna/guidance');
const { getGuidanceText } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');
const { HOOK_TYPES } = require('../validators/hook.validator');
const { forOrg } = require('./contentMemory');
const { findRepetition } = require('./antiGeneric/repetition');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const HOOK_SYSTEM_PROMPT = `You are a copywriter generating attention-grabbing hooks (opening lines) for content about the given topic, grounded in the business context below — including its brand voice (words to use/avoid, sentence style, emotional tone, rules), where defined. Generate exactly one hook for each of these 10 types: ${HOOK_TYPES.join(', ')}. Each hook should genuinely fit its type (e.g. "fear" should evoke a real concern, "social_proof" should reference others' experience) and be specific to this business — not generic.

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

// memoryText: a ready Content Memory block (undefined = load it here, '' = none)
// `request`: the typed choices (productId, personaId, pillarId, objective, tone, hookStyle, cta, direction); `outPack`, when given, receives the context pack
// that was used, so a caller can show the person its notes (a product with missing facts, a general audience).
const generateHooks = async (organizationId, userId, topic, pillarName, memoryText, givenDna, request = {}, outPack = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const [pack, dnaContext] = await Promise.all([
    buildPack({ organizationId, task: 'hooks', request: { ...request, topic, pillarName } }),
    getGuidanceText(organizationId, 'meta').catch(() => null),
  ]);
  outPack.pack = pack;
  const contextText = pack.text;
  const loaded = memoryText === undefined ? await forOrg(organizationId) : null;
  const memory = loaded ? loaded.text : memoryText || '';
  const dna = givenDna === undefined ? await contentDnaGuidance.forOrg(organizationId) : givenDna;

  const promptParts = [
    `Topic: ${topic}`,
    pack.request.pillarName ? `\nContent pillar: ${pack.request.pillarName}` : '',
    dnaContext ? `\n\n${dnaContext}` : '',
    `\n\nBusiness context:\n${contextText}`,
    memory ? `\n\n${memory}` : '',
    dna && dna.text ? `\n\n${dna.text}` : '',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.hooks,
      system: `${HOOK_SYSTEM_PROMPT}\n\n${GROUNDING_RULE}`,
      prompt: promptParts.join(''),
      maxTokens: 2000,
    });
  } catch (err) {
    console.error('[hookGeneration] AI failed:', err);
    throw new AppError('Could not generate hooks right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.hooks) {
    aiLog.failure({ operation: 'hookGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated hooks. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // an opening line that promises something the business never said (a discount, a guarantee, an award) is flagged, so it is not picked by mistake
  const flagClaims = (list) => list.map((h) => {
    const claims = h && typeof h.text === 'string' ? checkClaims(h.text, pack.facts) : null;
    return claims && claims.blocked.length ? { ...h, unsupportedClaims: claims.blocked.map((c) => ({ type: c.type, text: c.text })) } : h;
  });

  // hooks that repeat a recent hook (or its opening habit) are marked, so a person choosing among the ten does not pick an old one
  if (loaded && loaded.memory.items.length) {
    const hooks = loaded.memory.items.map((i) => i.hook).filter(Boolean);
    return flagClaims(parsed.hooks.map((h) => (h && typeof h.text === 'string' && findRepetition({ hook: h.text, captions: [] }, { hooks, captions: [] }).length ? { ...h, repeatsRecent: true } : h)));
  }
  return flagClaims(parsed.hooks);
};

module.exports = { generateHooks };
