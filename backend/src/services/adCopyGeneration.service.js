const aiLog = require('../utils/aiLog.util');
const crypto = require('crypto');
const { Product, Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getGuidanceText } = require('./learning.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');
const { generateHooks } = require('./hookGeneration.service');
const { createHook } = require('./hook.service');
const { createAdCopy } = require('./adCopy.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const AD_COPY_SYSTEM_PROMPT = `You are an advertising copywriter generating ad copy for a paid social/search ad, grounded in the business context below (including its brand voice, where defined). Each variation needs:
- primaryText: the main ad body copy (1-3 sentences, compelling, benefit- or curiosity-driven)
- headline: a short, punchy headline (aim under 40 characters)
- description: an optional short supporting line (aim under 30 characters) — can be omitted if it doesn't add anything
- cta: a call-to-action button label chosen from realistic ad platform conventions such as: Shop Now, Learn More, Sign Up, Download, Get Offer, Contact Us, Book Now, Subscribe, Apply Now, Get Quote, Send Message — pick whichever fits best, don't invent an unusual one

Generate genuinely distinct variations — different angles or hooks, not minor rewordings of the same idea. If an existing hook is given, use it as inspiration for one variation's primary text, but the others should take a different angle.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "variations": [
    {"primaryText": "string", "headline": "string", "description": "string", "cta": "string"}
  ]
}`;

const generateAdCopy = async (organizationId, userId, { topic, productName, hookId, count, additionalContext }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  // Fetched automatically for every caller, present and future - a
  // caller can still pass its own additionalContext for something
  // call-specific, but never has to remember to wire in the learning
  // loop separately the way earlier callers had to be patched to do.
  const dnaContext = additionalContext !== undefined ? additionalContext : await getGuidanceText(organizationId, 'meta').catch(() => null);

  let hookText = null;
  if (hookId) {
    const hook = await Hook.findOne({ where: { id: hookId, organizationId } });
    hookText = hook?.text || null;
  }

  // A specific product tie-in is a genuinely distinct lookup (exact price/
  // USP for the product this particular ad is about), not something
  // Business Brain's general product list substitutes for.
  let productDetail = null;
  if (productName) {
    const product = await Product.findOne({ where: { organizationId, name: productName } });
    if (product) {
      const parts = [`Product: ${product.name}`];
      if (product.price != null) parts.push(`Price: ${product.price}`);
      if (product.usp) parts.push(`USP: ${product.usp}`);
      if (product.description) parts.push(`Description: ${product.description}`);
      productDetail = parts.join('\n');
    }
  }

  const promptParts = [
    `Topic: ${topic}`,
    `\nNumber of variations requested: ${count}`,
    hookText ? `\nExisting hook for inspiration: "${hookText}"` : '',
    productDetail ? `\n\nSpecific product this ad is about:\n${productDetail}` : '',
    dnaContext ? `\n\n${dnaContext}` : '',
    `\n\nBusiness context:\n${contextText}`,
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.adCopy,
      system: AD_COPY_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 2500,
    });
  } catch (err) {
    console.error('[adCopyGeneration] AI failed:', err);
    throw new AppError('Could not generate ad copy right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.variations) {
    aiLog.failure({ operation: 'adCopyGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated ad copy. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.variations.map((v) => ({ ...v, hookId: hookId || null }));
};

// Folded into the existing ad_copy feature rather than being its own
// gated item. Genuinely orchestrates two things that already exist
// (Step 18's hook generator, Step 21's ad copy generator) rather than
// building new AI generation logic - the value here is systematic
// coverage across distinct angles (curiosity vs. social proof vs. fear,
// etc.), not a new capability. Persists real Hook + AdCopy rows, tagged
// with a shared batchId so the frontend can group and display them as
// one set.
const generateVariantSet = async (organizationId, userId, { topic, productName, pillarName, hookTypes }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  if (!hookTypes?.length) {
    throw new AppError('Select at least one hook type to build variants around.', 400, 'VALIDATION_ERROR');
  }

  // One AI call gets all 10 hook types at once - reused as-is, no new
  // generation logic, just filtered down to what was requested.
  const allHooks = await generateHooks(organizationId, userId, topic, pillarName);
  const selectedHooks = allHooks.filter((h) => hookTypes.includes(h.type));
  if (selectedHooks.length === 0) {
    throw new AppError('None of the requested hook types came back in the generated set. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  const batchId = crypto.randomUUID();
  const results = [];

  for (const hookData of selectedHooks) {
    const hook = await createHook(organizationId, userId, {
      text: hookData.text,
      hookType: hookData.type,
      topic,
      pillarName: pillarName || null,
      source: 'ai_generated',
    });

    // count: 1 keeps this one variation tightly anchored to its own hook,
    // rather than the multi-variation "one hook-inspired, others
    // divergent" behavior generateAdCopy uses for a normal, single
    // generation call. generateAdCopy automatically pulls in the latest
    // Creative DNA findings itself.
    const variations = await generateAdCopy(organizationId, userId, { topic, productName, hookId: hook.id, count: 1 });
    const adCopy = await createAdCopy(organizationId, userId, {
      ...variations[0],
      topic,
      productName: productName || null,
      batchId,
      source: 'ai_generated',
    });
    results.push(adCopy);
  }

  return results;
};

module.exports = { generateAdCopy, generateVariantSet };
