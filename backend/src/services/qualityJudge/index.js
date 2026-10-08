// Public face of the Content Quality Judge for routes: judge something a person pasted in, and read stored evaluations.
const ai = require('../ai');
const AppError = require('../../errors/AppError');
const { assertMembership } = require('../organizationAccess.service');
const { buildContext, formatContextAsText } = require('../businessBrain.service');
const { judgeContent } = require('./contentJudge');
const { THRESHOLDS, CONTENT_METRICS, CREATIVE_METRICS } = require('./rubrics');
const store = require('./store');
const contentMemory = require('../contentMemory');
const env = require('../../config/env');
const { loadRecent } = require('../antiGeneric/recent');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// Scores a draft of the person's own (a hook and captions they wrote or edited). Not improved: they are shown the scores and the fixes.
const judgeDraft = async (organizationId, userId, { topic, hook, cta, captions }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const context = await buildContext(organizationId);
  const result = await judgeContent({
    ai, subject: { kind: 'post', topic, hook, cta, captions }, facts: formatContextAsText(context), brandVoice: context.brandVoice,
    recent: env.quality.antiGeneric ? await loadRecent(organizationId) : null,
    memory: (await contentMemory.forOrg(organizationId)).memory,
  });
  if (result.status !== 'ok') throw new AppError('The quality judge could not score this right now. Please try again.', 502, result.reason === 'error' ? 'AI_PROVIDER_ERROR' : 'AI_PARSE_ERROR');
  const saved = await store.record({ organizationId, subjectType: 'manual', kind: 'content', sheet: result.sheet, history: [{ round: 0, overall: result.sheet.overall, verdict: result.sheet.verdict }] });
  return { evaluation: saved, sheet: result.sheet };
};

const rubric = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return {
  thresholds: THRESHOLDS,
  content: Object.entries(CONTENT_METRICS).map(([key, m]) => ({ key, label: m.label, weight: m.weight })),
  creative: Object.entries(CREATIVE_METRICS).map(([key, m]) => ({ key, label: m.label, weight: m.weight, source: m.source })),
  };
};

module.exports = { judgeDraft, list: store.list, rubric };
