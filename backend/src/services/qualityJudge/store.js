// Saving and reading evaluations. Saving never throws into the caller: a failure to record a score must not fail the content it describes.
const { QualityEvaluation } = require('../../models');
const env = require('../../config/env');
const { RUBRIC_VERSION } = require('./rubrics');
const { assertMembership } = require('../organizationAccess.service');

// What is kept per metric and per round, no more.
const record = async ({ organizationId, subjectType, subjectId = null, kind, sheet, history = [] }) => {
  if (!sheet) return null;
  try {
    return await QualityEvaluation.create({
      organizationId, subjectType, subjectId, kind,
      overall: sheet.overall, verdict: sheet.verdict, rounds: Math.max(0, history.length - 1),
      metrics: { metrics: sheet.metrics, weakest: sheet.weakest, floors: sheet.floors, partial: sheet.partial, passed: sheet.passed, generic: sheet.generic || null, repetition: sheet.repetition || null },
      history,
      rubricVersion: RUBRIC_VERSION,
      judgeModel: `${env.ai.provider}:${env.ai.model}`.slice(0, 100),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'quality_record_failed', errorType: err && err.name }));
    return null;
  }
};

// A compact copy to embed on the thing that was judged (a carousel's plan, a creative's quality record).
const summary = (sheet, history = []) => (sheet ? { overall: sheet.overall, verdict: sheet.verdict, passed: sheet.passed, rounds: Math.max(0, history.length - 1), history, weakest: sheet.weakest, floors: sheet.floors, partial: sheet.partial, generic: sheet.generic ? { generic: sheet.generic.generic, message: sheet.generic.message, findings: sheet.generic.findings.slice(0, 5) } : null, repetition: sheet.repetition || null } : null);

const list = async (organizationId, userId, { subjectType, subjectId, kind, verdict, limit = 50 } = {}) => {
  await assertMembership(organizationId, userId);
  const where = { organizationId };
  if (subjectType) where.subjectType = subjectType;
  if (subjectId) where.subjectId = subjectId;
  if (kind) where.kind = kind;
  if (verdict) where.verdict = verdict;
  return QualityEvaluation.findAll({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: Math.min(200, Math.max(1, Number(limit) || 50)) });
};

module.exports = { record, summary, list };
