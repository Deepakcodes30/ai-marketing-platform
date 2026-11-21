const aiLog = require('../utils/aiLog.util');
const { Competitor, CompetitorReport } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const { scrapeWebsite } = require('./websiteScraper.service');
const { extractSocialLinks } = require('./socialLinkExtractor.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const { wrapUntrusted, withUntrustedRule } = require('./ai/untrusted');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const withReports = {
  include: [{ model: CompetitorReport, as: 'reports', separate: true, order: [['createdAt', 'DESC']] }],
};

const COMPETITOR_ANALYSIS_SYSTEM_PROMPT = `You are a competitive intelligence analyst reviewing a competitor's website content. Extract only what's actually present in the text — never invent details. Note that advertising activity and third-party review aggregator data are NOT covered by this analysis (only what's visible on their own site) — do not guess at these.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "products": ["string", ...],
  "pricingSummary": "string",
  "positioningSummary": "string",
  "offers": ["string", ...],
  "contentStyleNotes": "string",
  "testimonialsOrReviewsNote": "string"
}`;

const createCompetitor = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Competitor.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listCompetitors = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Competitor.findAll({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
    include: [
      {
        model: CompetitorReport,
        as: 'reports',
        separate: true,
        limit: 1,
        order: [['createdAt', 'DESC']],
      },
    ],
  });
};

const getCompetitor = async (organizationId, userId, competitorId) => {
  await assertMembership(organizationId, userId);
  const competitor = await Competitor.findOne({
    where: { id: competitorId, organizationId },
    ...withReports,
  });
  if (!competitor) throw new AppError('Competitor not found.', 404, 'NOT_FOUND');
  return competitor;
};

const deleteCompetitor = async (organizationId, userId, competitorId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const competitor = await Competitor.findOne({ where: { id: competitorId, organizationId } });
  if (!competitor) throw new AppError('Competitor not found.', 404, 'NOT_FOUND');
  await competitor.destroy(); // cascades to reports
};

const analyzeCompetitor = async (organizationId, userId, competitorId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const competitor = await Competitor.findOne({ where: { id: competitorId, organizationId } });
  if (!competitor) throw new AppError('Competitor not found.', 404, 'NOT_FOUND');
  if (!competitor.website) {
    throw new AppError('This competitor has no website set — add one first.', 400, 'VALIDATION_ERROR');
  }

  let pages;
  let brandStyle;
  let homepageHtml;
  try {
    const scraped = await scrapeWebsite(competitor.website);
    pages = scraped.pages;
    brandStyle = scraped.brandStyle;
    homepageHtml = scraped.homepageHtml;
  } catch (err) {
    console.error('[competitorAnalysis] scrape failed:', err);
    throw new AppError(err.message || "Could not access this competitor's website.", 400, 'SCRAPE_ERROR');
  }

  const prompt = pages.map((p) => wrapUntrusted(`competitor page ${p.url}`, p.text)).join('\n\n');

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: withUntrustedRule(COMPETITOR_ANALYSIS_SYSTEM_PROMPT),
      prompt,
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[competitorAnalysis] AI analysis failed:', err);
    throw new AppError('AI analysis failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const analyzed = parseAiJson(raw);
  if (!analyzed) {
    aiLog.failure({ operation: 'competitorAnalysis', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the analysis. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // Social links and brand colors are deterministic (not AI-guessed) —
  // reusing Step 5's exact same detectors rather than rebuilding them.
  analyzed.socialLinks = homepageHtml ? extractSocialLinks(homepageHtml, competitor.website) : {};
  analyzed.detectedColors = brandStyle?.colors || [];

  return CompetitorReport.create({ competitorId: competitor.id, analyzedData: analyzed });
};

module.exports = { createCompetitor, listCompetitors, getCompetitor, deleteCompetitor, analyzeCompetitor };
