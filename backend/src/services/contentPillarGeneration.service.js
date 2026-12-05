const aiLog = require('../utils/aiLog.util');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');
const { MarketingLearning } = require('../models');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const PILLAR_GENERATION_SYSTEM_PROMPT = `You are a content strategist creating content pillars (recurring themes for ongoing content) for a business, grounded in the business context below — not generic filler pillars. Where personas or customer feedback themes are included in the context, let them shape the pillars (e.g. a common objection might justify a "Problem/solution" pillar, a strong founder story might justify a "Founder" pillar) — but only include what's genuinely relevant to this business. If pillars already exist in the context, complement them with new ones rather than duplicating.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "pillars": [
    {
      "name": "string (short, e.g. 'Education')",
      "description": "string (what this pillar covers for this brand specifically)",
      "objective": "string (what business goal this serves, e.g. build trust, drive awareness, drive conversion)",
      "exampleTopics": ["string", ...]
    }
  ]
}
Generate 6 to 8 distinct pillars.`;

// How this brand's EXISTING pillars have actually performed, from its own published posts (the organic learnings about pillars). Only learnings that have held up
// (supported or confirmed) are used; a one-off observation, a reversed one or a stale one is left out. Nothing yet = no block, and pillars are suggested from the business alone.
const pillarPerformanceText = async (organizationId) => {
  const rows = await MarketingLearning.findAll({ where: { organizationId, platform: 'organic', dimension: 'pillar', status: ['supported', 'confirmed'] }, order: [['lastObservedAt', 'DESC']], limit: 12 });
  if (!rows.length) return '';
  const lines = rows.map((r) => `- "${r.value}" pillar: ${r.kind === 'WORKED' ? 'WORKED' : 'FAILED'} (${r.status}) - ${r.claim}`);
  return `\n\nHOW THE CURRENT PILLARS HAVE PERFORMED (this brand's own published posts; associations, not proof):\n${lines.join('\n')}\nUse it: keep and build on the themes that worked, rework or replace the ones that failed, and propose new pillars in the spirit of what worked. Do not just repeat a pillar that failed.`;
};

const generatePillarSuggestions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context) + await pillarPerformanceText(organizationId).catch((err) => { console.error('[contentPillarGeneration] could not read pillar results:', err.message); return ''; });

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.contentPillars,
      system: PILLAR_GENERATION_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 6000,
    });
  } catch (err) {
    console.error('[contentPillarGeneration] AI failed:', err);
    throw new AppError('Could not generate content pillars right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.pillars) {
    aiLog.failure({ operation: 'contentPillarGeneration', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated pillars. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.pillars;
};

module.exports = { generatePillarSuggestions };
