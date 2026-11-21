const aiLog = require('../utils/aiLog.util');
const { Organization, BrandProfile, Competitor, CompetitorReport, MarketingAudit } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { scrapeWebsite } = require('./websiteScraper.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const { wrapUntrusted, withUntrustedRule } = require('./ai/untrusted');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// Categories with no real underlying data yet — honestly labeled rather
// than scored, since nothing in this codebase can measure them until the
// named phase is built.
const UNAVAILABLE_DIMENSIONS = {
  content: 'Content creation features are not built yet (Phase 4 — Content Pillars, Strategy & Calendar).',
  social: 'Social media account connections are not built yet (Phase 7).',
  advertising: 'Ad account connections are not built yet (Phase 8 — Meta Ads).',
  conversion: 'Website analytics and conversion tracking are not built yet (Phase 14).',
};

const AUDIT_SYSTEM_PROMPT = `You are a marketing auditor examining a business. You'll be given business context, and — if available — text scraped from the business's own website and existing competitor analysis reports. Only assess dimensions you actually have data for. Never invent findings for something not provided.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "brand": {"score": number 0-100, "summary": "string", "strengths": ["string"], "weaknesses": ["string"], "recommendations": ["string"]},
  "website": {"score": number 0-100, "summary": "string", "strengths": ["string"], "weaknesses": ["string"], "recommendations": ["string"]} or null,
  "competitor": {"score": number 0-100, "summary": "string", "strengths": ["string"], "weaknesses": ["string"], "recommendations": ["string"]} or null
}
Set "website" to null if no website text was provided. Set "competitor" to null if no competitor reports were provided. Always assess "brand" using the business context given.`;

const buildCompetitorSummary = async (organizationId) => {
  const competitors = await Competitor.findAll({
    where: { organizationId },
    include: [{ model: CompetitorReport, as: 'reports', separate: true, limit: 1, order: [['createdAt', 'DESC']] }],
  });

  const withReports = competitors.filter((c) => c.reports?.length > 0);
  if (withReports.length === 0) return null;

  return withReports
    .map((c) => {
      const r = c.reports[0].analyzedData;
      return `Competitor: ${c.name}\nPositioning: ${r.positioningSummary || 'n/a'}\nOffers: ${(r.offers || []).join(', ') || 'n/a'}\nPricing: ${r.pricingSummary || 'n/a'}`;
    })
    .join('\n\n');
};

const generateAudit = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
  const organization = await Organization.findByPk(organizationId);
  const websiteUrl = brandProfile?.website || organization?.website || null;

  let websiteText = null;
  if (websiteUrl) {
    try {
      const scraped = await scrapeWebsite(websiteUrl);
      websiteText = scraped.pages.map((p) => wrapUntrusted(`website page ${p.url}`, p.text)).join('\n\n');
    } catch (err) {
      console.error('[marketingAudit] website scrape failed (continuing without it):', err.message);
    }
  }

  const competitorSummary = await buildCompetitorSummary(organizationId);

  const promptParts = [`Business context:\n${contextText}`];
  promptParts.push(
    websiteText ? `\n\nBusiness's own website content:\n${websiteText}` : '\n\nNo website content available.'
  );
  promptParts.push(
    competitorSummary
      ? `\n\nExisting competitor analysis (derived from competitors' own web pages):\n${wrapUntrusted('competitor analysis', competitorSummary)}`
      : '\n\nNo competitor analysis available yet.'
  );

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: withUntrustedRule(AUDIT_SYSTEM_PROMPT),
      prompt: promptParts.join(''),
      maxTokens: 4000,
    });
  } catch (err) {
    console.error('[marketingAudit] AI audit failed:', err);
    throw new AppError('AI audit failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const analyzed = parseAiJson(raw);
  if (!analyzed) {
    aiLog.failure({ operation: 'marketingAudit', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the audit. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  const dimensions = {
    brand: analyzed.brand ? { available: true, ...analyzed.brand } : { available: false, reason: 'Could not assess brand.' },
    website: analyzed.website
      ? { available: true, ...analyzed.website }
      : { available: false, reason: websiteUrl ? "Couldn't read the website's content." : 'No website is set — add one in Brand Profile.' },
    competitor: analyzed.competitor
      ? { available: true, ...analyzed.competitor }
      : { available: false, reason: 'No competitors have been analyzed yet — visit Competitors and analyze at least one.' },
  };

  for (const [key, reason] of Object.entries(UNAVAILABLE_DIMENSIONS)) {
    dimensions[key] = { available: false, reason };
  }

  const availableScores = Object.values(dimensions)
    .filter((d) => d.available && typeof d.score === 'number')
    .map((d) => d.score);
  const overallScore =
    availableScores.length > 0
      ? Math.round(availableScores.reduce((sum, s) => sum + s, 0) / availableScores.length)
      : null;

  return MarketingAudit.create({
    organizationId,
    overallScore,
    categoriesScored: availableScores.length,
    dimensions,
  });
};

const listAudits = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return MarketingAudit.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

module.exports = { generateAudit, listAudits, buildCompetitorSummary };
