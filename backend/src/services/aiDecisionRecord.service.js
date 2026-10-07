const { AiDecisionRecord } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const SUBJECT_TYPES = { meta: 'meta_campaign_draft', google: 'google_campaign_draft' };

// One record per campaign draft. Writing it is part of generating the campaign, but a failure here must never lose a campaign the person is about to review,
// so callers treat it as best-effort and log (the version stamps on the draft itself are written with the draft).
const saveRecord = async ({ organizationId, platform, subjectId, userId, inputs, confidence, record }) =>
  AiDecisionRecord.create({
    organizationId,
    platform,
    subjectType: SUBJECT_TYPES[platform],
    subjectId,
    businessBrainVersion: inputs.brain?.version ?? null,
    creativeDnaReportId: inputs.dna?.reportId ?? null,
    creativeDnaVersion: inputs.dna?.version ?? null,
    strategyId: inputs.strategy?.strategyId ?? null,
    strategyVersion: inputs.strategy?.version ?? null,
    confidenceLevel: confidence.level,
    record: { ...record, confidence },
    createdByUserId: userId,
  });

const findRecord = async (organizationId, platform, subjectId) =>
  AiDecisionRecord.findOne({ where: { organizationId, subjectType: SUBJECT_TYPES[platform], subjectId } });

const presentRecord = (row, extra = {}) => ({
  id: row.id,
  platform: row.platform,
  createdAt: row.createdAt,
  versions: { businessBrain: row.businessBrainVersion, creativeDna: row.creativeDnaVersion, strategy: row.strategyVersion },
  confidenceLevel: row.confidenceLevel,
  ...row.record,
  ...extra,
});

const requireRecord = async (organizationId, userId, platform, subjectId) => {
  await assertMembership(organizationId, userId);
  const row = await findRecord(organizationId, platform, subjectId);
  if (!row) throw new AppError('No AI Decision Record exists for this campaign. Campaigns created before records were introduced do not have one.', 404, 'NOT_FOUND');
  return row;
};

module.exports = { saveRecord, findRecord, presentRecord, requireRecord, SUBJECT_TYPES };
