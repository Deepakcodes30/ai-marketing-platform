const { Product } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getBrandVoice } = require('./brandVoice.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const AD_COPY_SYSTEM_PROMPT = `You are an advertising copywriter generating ad copy for a paid social/search ad, grounded in the business context and brand voice below. Each variation needs:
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

const buildBrandVoiceSummary = (voice) => {
  if (!voice) return null;
  const parts = [];
  if (voice.wordsToUse?.length) parts.push(`Words to use: ${voice.wordsToUse.join(', ')}`);
  if (voice.wordsToAvoid?.length) parts.push(`Words to avoid: ${voice.wordsToAvoid.join(', ')}`);
  if (voice.sentenceStyle) parts.push(`Sentence style: ${voice.sentenceStyle}`);
  if (voice.emotionalTone) parts.push(`Emotional tone: ${voice.emotionalTone}`);
  return parts.length ? parts.join('\n') : null;
};

const generateAdCopy = async (organizationId, userId, { topic, productName, hookText, count }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const voice = await getBrandVoice(organizationId, userId);
  const voiceSummary = buildBrandVoiceSummary(voice);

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
    `\n\nBusiness context:\n${contextText}`,
    voiceSummary ? `\n\nBrand voice:\n${voiceSummary}` : '\n\nNo brand voice profile defined yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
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
    console.error('[adCopyGeneration] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated ad copy. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.variations;
};

module.exports = { generateAdCopy };
