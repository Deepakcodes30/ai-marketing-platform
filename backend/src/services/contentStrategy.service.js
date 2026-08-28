const { ContentPillar, MarketingGoal, MarketingGoalCheckin, ContentStrategy } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { buildPersonaSummary } = require('./marketingStrategy.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const METRIC_LABELS = {
  revenue: 'Revenue',
  customers: 'Customers',
  leads: 'Leads',
  roas: 'ROAS',
  cac: 'CAC',
  website_traffic: 'Website traffic',
  social_growth: 'Social growth',
  engagement: 'Engagement',
};

const STRATEGY_SYSTEM_PROMPT = `You are a content strategist creating a practical content strategy for a business, based on their content pillars, personas, active marketing goals, and business context below. Ground every recommendation in what's actually given — reference pillars and personas by name where relevant. Don't invent pillars, personas, or goals that weren't provided.

Important: no social media accounts are connected yet, so there is no real data on when this business's actual audience is online. Base "best times to post" on general platform best-practices for this type of business and audience, and note explicitly that it should be refined with real audience data once social accounts are connected.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "contentMix": [{"pillar": "string", "percentage": number}],
  "frequency": "string",
  "platformPlans": [{"platform": "string", "plan": "string"}],
  "bestTimesToPost": [{"platform": "string", "times": "string"}],
  "formatTypes": [{"pillar": "string", "formats": ["string"]}],
  "repurposingPlan": "string"
}
Percentages in contentMix should sum to roughly 100.`;

const buildPillarSummary = async (organizationId) => {
  const pillars = await ContentPillar.findAll({ where: { organizationId } });
  if (pillars.length === 0) return null;
  return pillars.map((p) => `- ${p.name}: ${p.objective || 'no stated objective'}`).join('\n');
};

const buildGoalSummary = async (organizationId) => {
  const goals = await MarketingGoal.findAll({
    where: { organizationId },
    include: [{ model: MarketingGoalCheckin, as: 'checkins', separate: true, limit: 1, order: [['recordedAt', 'DESC']] }],
  });
  if (goals.length === 0) return null;
  return goals
    .map((g) => {
      const latest = g.checkins?.[0];
      const progressNote = latest ? `, currently at ${latest.actualValue}` : ', no progress logged yet';
      return `- ${METRIC_LABELS[g.metric]}: target ${g.targetValue}${g.targetDate ? ` by ${g.targetDate}` : ''}${progressNote}`;
    })
    .join('\n');
};

const generateContentStrategy = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const pillarSummary = await buildPillarSummary(organizationId);
  const personaSummary = await buildPersonaSummary(organizationId);
  const goalSummary = await buildGoalSummary(organizationId);

  const promptParts = [
    `Business context:\n${contextText}`,
    pillarSummary
      ? `\n\nContent pillars:\n${pillarSummary}`
      : '\n\nNo content pillars defined yet — recommend a sensible starting mix, but note that defining pillars first would sharpen this.',
    personaSummary ? `\n\nCustomer personas:\n${personaSummary}` : '\n\nNo customer personas defined yet.',
    goalSummary ? `\n\nActive marketing goals:\n${goalSummary}` : '\n\nNo marketing goals set yet.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: STRATEGY_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 4000,
    });
  } catch (err) {
    console.error('[contentStrategy] AI generation failed:', err);
    throw new AppError('AI content strategy generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    console.error('[contentStrategy] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated strategy. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return ContentStrategy.create({ organizationId, strategy: parsed });
};

const listContentStrategies = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return ContentStrategy.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteContentStrategy = async (organizationId, userId, strategyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const record = await ContentStrategy.findOne({ where: { id: strategyId, organizationId } });
  if (!record) throw new AppError('Content strategy not found.', 404, 'NOT_FOUND');
  await record.destroy();
};

module.exports = { generateContentStrategy, listContentStrategies, deleteContentStrategy };
