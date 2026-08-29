const { BrandVoiceProfile, WebsiteImport, CustomerLanguageReport, Competitor, CompetitorReport } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const VOICE_SYSTEM_PROMPT = `You are a brand voice strategist. Study the business context, any existing website copy, real customer language, and competitor content style provided below, and define a clear, actionable brand voice profile. Ground this in what's actually given — reference real recurring words or phrases from the customer language or website copy where relevant, rather than inventing generic voice descriptions. Where competitor content style is provided, use it to differentiate this brand (note what to move away from), not to imitate it.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "wordsToUse": ["string", ...],
  "wordsToAvoid": ["string", ...],
  "sentenceStyle": "string",
  "emotionalTone": "string",
  "formattingRules": ["string", ...]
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

const buildWebsiteCopySummary = async (organizationId) => {
  const latestImport = await WebsiteImport.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] });
  const d = latestImport?.extractedData;
  if (!d) return null;
  const parts = [];
  if (d.brandMessaging) parts.push(`Brand messaging/tagline: ${d.brandMessaging}`);
  if (d.existingMarketingCopy?.length) parts.push(`Existing marketing copy: ${d.existingMarketingCopy.join(' | ')}`);
  return parts.length ? parts.join('\n') : null;
};

const buildCustomerPhraseSummary = async (organizationId) => {
  const latestReport = await CustomerLanguageReport.findOne({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
  });
  const phrases = latestReport?.analyzedData?.commonPhrases;
  return phrases?.length ? phrases.join(', ') : null;
};

const buildCompetitorStyleSummary = async (organizationId) => {
  const competitors = await Competitor.findAll({
    where: { organizationId },
    include: [{ model: CompetitorReport, as: 'reports', separate: true, limit: 1, order: [['createdAt', 'DESC']] }],
  });
  const withStyle = competitors.filter((c) => c.reports?.[0]?.analyzedData?.contentStyleNotes);
  if (withStyle.length === 0) return null;
  return withStyle.map((c) => `- ${c.name}: ${c.reports[0].analyzedData.contentStyleNotes}`).join('\n');
};

const generateBrandVoice = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const websiteCopy = await buildWebsiteCopySummary(organizationId);
  const customerPhrases = await buildCustomerPhraseSummary(organizationId);
  const competitorStyle = await buildCompetitorStyleSummary(organizationId);

  const promptParts = [
    `Business context:\n${contextText}`,
    websiteCopy ? `\n\nExisting website copy:\n${websiteCopy}` : '\n\nNo existing website copy available.',
    customerPhrases
      ? `\n\nReal recurring customer phrases:\n${customerPhrases}`
      : '\n\nNo customer language analysis available yet.',
    competitorStyle
      ? `\n\nCompetitor content style (for differentiation, not imitation):\n${competitorStyle}`
      : '\n\nNo competitor content style analysis available yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: VOICE_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[brandVoice] AI generation failed:', err);
    throw new AppError('AI brand voice generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    console.error('[brandVoice] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated brand voice. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return upsertBrandVoice(organizationId, userId, parsed);
};

module.exports = { getBrandVoice, upsertBrandVoice, generateBrandVoice };
