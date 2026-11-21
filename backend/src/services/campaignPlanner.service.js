const aiLog = require('../utils/aiLog.util');
const { CampaignPlan, MetaAdAccount, MetaAudience } = require('../models');
const brainVersions = require('./businessBrainVersion.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { listPersonas } = require('./persona.service');
const { listGoals } = require('./marketingGoal.service');
const { listStrategies } = require('./marketingStrategy.service');
const { getGuidanceText } = require('./learning.service');
const { listHooks } = require('./hook.service');
const { listPillars } = require('./contentPillar.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const { allocateBudget } = require('../utils/budgetAllocation.util');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

// OUTCOME_APP_PROMOTION deliberately excluded, matching the campaign
// builder's own VALID_OBJECTIVES (campaignBuilder.service.js) exactly - a
// plan recommending it would be a dead end the builder can never fulfill,
// since this platform collects no app ID, app store URL, or SDK event
// data anywhere. Keeping these two lists in sync is intentional: whatever
// the planner can suggest, the builder must be able to actually build.
const VALID_OBJECTIVES = ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_SALES'];

const SYSTEM_PROMPT = `You are a Meta Ads campaign planner. Given a business's real context, a budget, and a goal, recommend a campaign plan.

You MUST pick "recommendedObjective" from EXACTLY these 5 values (Meta's current objective set for what this platform can actually build - other names like CONVERSIONS or BRAND_AWARENESS are deprecated and invalid, and App Promotion isn't offered since it needs app data this platform doesn't collect):
${VALID_OBJECTIVES.join(', ')}

The budget (amount, currency and whether it is per day or a lifetime total) is fixed by the person. Do not change it, reinterpret it, or write any money amount. For "budgetAllocation" give only percentages that add up to 100; the platform calculates the money.

Ground every recommendation in the real business context given - reference actual products, actual personas, actual existing audiences, and actual existing content/hooks where relevant, rather than generic advice. If real custom audiences are listed, recommend using or excluding them specifically by name with reasoning, don't just say "use lookalike audiences" in the abstract.

Respond with ONLY a JSON object, no other text, matching exactly this shape:
{
  "recommendedObjective": "<one of the 5 values above>",
  "campaignStructure": "string - how many campaigns/ad sets and why",
  "budgetAllocation": [{"label": "string - what this share of the budget is for, e.g. Cold prospecting", "percentage": number}],
  "audienceRecommendations": [
    {"name": "string", "description": "string - who this is and why, referencing real personas/audiences where relevant"}
  ],
  "placements": "string - which placements and why",
  "creativeStrategy": "string - what kind of creative, referencing real content pillars/hooks where relevant",
  "testingStrategy": "string - what to test before scaling",
  "reasoning": "string - 2-3 sentence overall rationale tying it back to the stated goal"
}`;

// Genuinely different from a generic prompt-in-prompt-out planner: pulls
// in everything this platform actually knows about the business - Brain,
// personas, goals, existing hooks/pillars, and (uniquely) REAL imported
// Meta audiences from Step 30 - rather than having the AI invent generic
// targeting advice with no grounding in what's already been built or
// already exists on the connected ad account.
const generatePlan = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  let adAccount = null;
  let realAudiences = [];
  if (data.adAccountId) {
    adAccount = await MetaAdAccount.findOne({ where: { id: data.adAccountId, organizationId } });
    if (!adAccount) throw new AppError('Ad account not found.', 404, 'NOT_FOUND');
    realAudiences = await MetaAudience.findAll({ where: { adAccountId: adAccount.id } });
  }

  const [businessContext, personas, goals, hooks, pillars, strategies, dnaContext] = await Promise.all([
    buildContext(organizationId),
    listPersonas(organizationId, userId).catch(() => []),
    listGoals(organizationId, userId).catch(() => []),
    listHooks(organizationId, userId).catch(() => []),
    listPillars(organizationId, userId).catch(() => []),
    listStrategies(organizationId, userId).catch(() => []),
    getGuidanceText(organizationId, 'meta').catch(() => null),
  ]);

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget (fixed by the person): ${data.budgetAmount} ${data.budgetCurrency} ${data.budgetType === 'LIFETIME' ? 'TOTAL for the whole run' : 'PER DAY'}`,
    `Stated goal: "${data.goalDescription}"`,
  ];

  if (personas.length > 0) {
    promptParts.push(
      `\nExisting customer personas:\n${personas
        .map((p) => `- ${p.name}: ${JSON.stringify(p.demographics || {})} | pain points: ${JSON.stringify(p.painPoints || [])}`)
        .join('\n')}`
    );
  }
  if (goals.length > 0) {
    promptParts.push(`\nActive marketing goals:\n${goals.map((g) => `- ${g.metric}: target ${g.targetValue}`).join('\n')}`);
  }
  if (strategies.length > 0) {
    promptParts.push(
      `\nExisting marketing strategy (positioning/channels/messaging already decided for this business):\n${strategies
        .slice(0, 2)
        .map((s) => `- Goal: ${s.goal}\n  Strategy: ${JSON.stringify(s.strategy)}`)
        .join('\n')}`
    );
  }
  if (realAudiences.length > 0) {
    promptParts.push(
      `\nReal custom audiences already set up on this ad account:\n${realAudiences.map((a) => `- "${a.name}" (${a.subtype}, ~${a.approximateCount || 'unknown'} people)`).join('\n')}`
    );
  }
  if (hooks.length > 0) {
    promptParts.push(`\nExisting hooks already written:\n${hooks.slice(0, 10).map((h) => `- [${h.hookType}] ${h.text}`).join('\n')}`);
  }
  if (pillars.length > 0) {
    promptParts.push(`\nContent pillars:\n${pillars.map((p) => `- ${p.name}`).join('\n')}`);
  }
  if (dnaContext) {
    promptParts.push(`\n${dnaContext}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, schema: schemas.campaignPlan(VALID_OBJECTIVES), system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 2000 });
  } catch (err) {
    console.error('[campaignPlanner] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign plan right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.recommendedObjective || !VALID_OBJECTIVES.includes(parsed.recommendedObjective)) {
    aiLog.failure({ operation: 'campaignPlanner', kind: 'invalid_shape', raw, detail: 'missing or invalid objective' });
    throw new AppError('Could not generate a valid campaign plan. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // The AI gives percentages; the money is calculated here, exactly (shares add to 100%, amounts add to the budget).
  let budgetAllocation = null;
  if (Array.isArray(parsed.budgetAllocation) && parsed.budgetAllocation.length > 0) {
    const rows = parsed.budgetAllocation.filter((r) => r && typeof r.label === 'string' && r.label.trim());
    if (rows.length > 0) {
      const split = allocateBudget({ total: data.budgetAmount, percents: rows.map((r) => r.percentage) });
      const suffix = data.budgetType === 'LIFETIME' ? 'in total' : 'per day';
      budgetAllocation = rows.map((r, i) => `${r.label.trim()}: ${split.percents[i]}% (${split.amounts[i].toFixed(2)} ${data.budgetCurrency} ${suffix})`).join('\n');
    }
  }

  // Which Business Brain and strategy this plan was written against (best-effort: a plan is never lost because its stamp could not be read).
  const stamp = await brainVersions.stampFor(organizationId, 'meta').catch((err) => { console.error('[planner] could not stamp the Business Brain version:', err.message); return {}; });

  return CampaignPlan.create({
    organizationId,
    businessBrainVersion: stamp.businessBrainVersion ?? null,
    strategyVersion: stamp.strategyVersion ?? null,
    adAccountId: adAccount?.id || null,
    createdByUserId: userId,
    goalDescription: data.goalDescription,
    budgetType: data.budgetType,
    budgetAmount: data.budgetAmount,
    budgetCurrency: data.budgetCurrency,
    recommendedObjective: parsed.recommendedObjective,
    campaignStructure: parsed.campaignStructure || null,
    budgetAllocation,
    audienceRecommendations: parsed.audienceRecommendations || null,
    placements: parsed.placements || null,
    creativeStrategy: parsed.creativeStrategy || null,
    testingStrategy: parsed.testingStrategy || null,
    reasoning: parsed.reasoning || null,
  });
};

const listPlans = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return CampaignPlan.findAll({
    where: { organizationId },
    include: [{ model: MetaAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currency'] }],
    order: [['createdAt', 'DESC']],
  });
};

const getPlan = async (organizationId, userId, planId) => {
  await assertMembership(organizationId, userId);
  const plan = await CampaignPlan.findOne({
    where: { id: planId, organizationId },
    include: [{ model: MetaAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currency'] }],
  });
  if (!plan) throw new AppError('Campaign plan not found.', 404, 'NOT_FOUND');
  return plan;
};

const deletePlan = async (organizationId, userId, planId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const plan = await CampaignPlan.findOne({ where: { id: planId, organizationId } });
  if (!plan) throw new AppError('Campaign plan not found.', 404, 'NOT_FOUND');
  await plan.destroy();
};

module.exports = { generatePlan, listPlans, getPlan, deletePlan, VALID_OBJECTIVES };
