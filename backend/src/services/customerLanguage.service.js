const aiLog = require('../utils/aiLog.util');
const { CustomerLanguageEntry, CustomerLanguageReport } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const { wrapUntrusted, withUntrustedRule } = require('./ai/untrusted');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MIN_ENTRIES_TO_ANALYZE = 3;
const MAX_ENTRIES_IN_PROMPT = 150; // caps prompt size; most recent entries are prioritized

const ANALYSIS_SYSTEM_PROMPT = `You are analyzing real customer feedback (reviews, comments, support conversations, survey responses, and/or testimonials) for a business. Identify patterns that are actually present in the text below — never invent examples that aren't grounded in what's given. If a category has nothing relevant, return an empty array for it.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "commonProblems": ["string", ...],
  "commonPhrases": ["string", ...],
  "objections": ["string", ...],
  "desiredOutcomes": ["string", ...],
  "positiveThemes": ["string", ...],
  "negativeThemes": ["string", ...]
}`;

const createEntry = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return CustomerLanguageEntry.create({ ...data, organizationId });
};

const bulkCreateEntries = async (organizationId, userId, sourceType, contents) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const rows = contents.map((content) => ({ organizationId, sourceType, content }));
  return CustomerLanguageEntry.bulkCreate(rows);
};

const listEntries = async (organizationId, userId, sourceType = null) => {
  await assertMembership(organizationId, userId);
  const where = { organizationId };
  if (sourceType) where.sourceType = sourceType;
  return CustomerLanguageEntry.findAll({ where, order: [['createdAt', 'DESC']] });
};

const deleteEntry = async (organizationId, userId, entryId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const entry = await CustomerLanguageEntry.findOne({ where: { id: entryId, organizationId } });
  if (!entry) throw new AppError('Entry not found.', 404, 'NOT_FOUND');
  await entry.destroy();
};

const listReports = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return CustomerLanguageReport.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const analyzeLanguage = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const entries = await CustomerLanguageEntry.findAll({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
    limit: MAX_ENTRIES_IN_PROMPT,
  });

  if (entries.length < MIN_ENTRIES_TO_ANALYZE) {
    throw new AppError(
      `Add at least ${MIN_ENTRIES_TO_ANALYZE} entries before analyzing (you have ${entries.length}).`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const prompt = entries.map((e) => wrapUntrusted(`customer feedback (${e.sourceType})`, e.content)).join('\n\n');

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      system: withUntrustedRule(ANALYSIS_SYSTEM_PROMPT),
      prompt,
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[customerLanguage] AI analysis failed:', err);
    throw new AppError('AI analysis failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const analyzed = parseAiJson(raw);
  if (!analyzed) {
    aiLog.failure({ operation: 'customerLanguage', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the analysis. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return CustomerLanguageReport.create({
    organizationId,
    entryCount: entries.length,
    analyzedData: analyzed,
  });
};

module.exports = {
  createEntry,
  bulkCreateEntries,
  listEntries,
  deleteEntry,
  listReports,
  analyzeLanguage,
  MIN_ENTRIES_TO_ANALYZE,
};
