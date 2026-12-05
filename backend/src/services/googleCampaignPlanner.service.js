const aiLog = require('../utils/aiLog.util');
const { allocateBudget } = require('../utils/budgetAllocation.util');
const { GoogleCampaignPlan, GoogleAdAccount } = require('../models');
const brainVersions = require('./businessBrainVersion.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { listReports: listGoogleAdDnaReports } = require('./googleCreativeIntelligence.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');
const { vetPlanKeywords } = require('./googleKeywords.service');
const { businessSelfText } = require('./googleNegativeKeywords.service');
const { getGuidanceText } = require('./learning.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
// Deliberately scoped to the two channel types that fit a small
// business's real goals - Search for capturing existing keyword demand,
// Performance Max for a simpler "optimize toward this goal everywhere"
// campaign - rather than shallow coverage of all 6 of Google's channel
// types (Display, Shopping, Video, Demand Gen need real, different
// creative/feed inputs this platform doesn't have yet).
const VALID_CHANNEL_TYPES = ['SEARCH', 'PERFORMANCE_MAX'];
const VALID_MATCH_TYPES = ['BROAD', 'PHRASE', 'EXACT'];

const SYSTEM_PROMPT = `You are a Google Ads campaign planner. Given a business's real context, a budget, and a goal, recommend a campaign plan.

You MUST pick "recommendedChannelType" from EXACTLY these 2 values:
${VALID_CHANNEL_TYPES.join(', ')}
Recommend SEARCH when the goal is about capturing people already searching for something specific (real, concrete keyword intent exists). Recommend PERFORMANCE_MAX when the goal is broader (e.g. "just get me sales/leads") and there isn't a clear, narrow keyword theme to target.

Search campaigns are keyword-based, not audience-based - ground every keyword in the REAL business context given (real products, real customer language, real competitor positioning), not generic guesses. Each keyword needs a real matchType from EXACTLY these 3 values: ${VALID_MATCH_TYPES.join(', ')}. Group keywords into real, coherent ad groups by theme/intent - never one ad group with everything dumped in.

Respond with ONLY a JSON object, no other text, matching exactly this shape:
{
  "recommendedChannelType": "<SEARCH or PERFORMANCE_MAX>",
  "adGroupStructure": "string - how many ad groups and why, or why Performance Max needs none",
  "budgetAllocation": [{"label": "string - what this share of the daily budget is for, e.g. Brand keywords, or Non-brand keywords", "percentage": number}],
  "keywordGroups": [
    {"adGroupName": "string - a real, specific theme", "intent": "<TRANSACTIONAL|HIGH_INTENT|COMMERCIAL|COMPARISON|PROBLEM_AWARE|BRAND|COMPETITOR|INFORMATIONAL - exactly ONE intent per group; never put a 'buy ...' keyword and a 'how to choose ...' keyword in the same group>", "keywords": [{"text": "string", "matchType": "<BROAD|PHRASE|EXACT>"}]}
  ],
  "adCopyStrategy": "string - what headlines/descriptions should emphasize, referencing real proven patterns where given",
  "testingStrategy": "string - what to test before scaling",
  "reasoning": "string - 2-3 sentence overall rationale tying it back to the stated goal"
}
For a PERFORMANCE_MAX recommendation, keywordGroups can be an empty array - Performance Max doesn't use keywords.`;

// Mirrors campaignPlanner.service.js's real-context-gathering pattern
// exactly (Business Brain, personas, goals, strategies are genuinely
// platform-agnostic), swapping only the platform-specific pieces: real
// connected Google accounts instead of Meta audiences, and Google Ad
// Copy Intelligence's real DNA findings instead of Meta's Creative DNA -
// since headline/description patterns are what's actually provable for
// Google Search ads, not visual creative patterns.
const generatePlan = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  let adAccount = null;
  if (data.adAccountId) {
    adAccount = await GoogleAdAccount.findOne({ where: { id: data.adAccountId, organizationId } });
    if (!adAccount) throw new AppError('Ad account not found.', 404, 'NOT_FOUND');
  }

  // Personas, goals and strategies come from the Business Brain context below - they are not fetched and appended again here.
  // What this business's own Google campaigns have shown (proven learnings steer; unproven ones are only "worth testing"). A plan is never blocked because the ledger could not be read.
  const [businessContext, googleDnaReports, adLearnings] = await Promise.all([
    buildContext(organizationId),
    listGoogleAdDnaReports(organizationId, userId).catch(() => []),
    getGuidanceText(organizationId, 'google').catch(() => null),
  ]);

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Daily budget: ${data.budgetAmount} ${data.budgetCurrency} (fixed by the person; give shares as percentages only, never money amounts)`,
    `Stated goal: "${data.goalDescription}"`,
  ];

  if (adLearnings) promptParts.push(`\n${adLearnings}`);

  const latestGoogleDna = googleDnaReports[0];
  if (latestGoogleDna && !adLearnings) {
    promptParts.push(`\nReal proven Google ad copy patterns for this business:\n${latestGoogleDna.narrative}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, schema: schemas.googleCampaignPlan({ channelTypes: VALID_CHANNEL_TYPES, matchTypes: VALID_MATCH_TYPES }), system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 2000 });
  } catch (err) {
    console.error('[googleCampaignPlanner] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign plan right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.recommendedChannelType || !VALID_CHANNEL_TYPES.includes(parsed.recommendedChannelType)) {
    aiLog.failure({ operation: 'googleCampaignPlanner', kind: 'invalid_shape', raw, detail: 'missing or invalid channel type' });
    throw new AppError('Could not generate a valid campaign plan. Please try again.', 502, 'AI_PARSE_ERROR');
  }
  // Validate every keyword's match type too - never trust the AI's
  // structured choice blindly, the same principle applied to Meta's
  // objective/CTA validation throughout this platform.
  // Every keyword is checked here too, so junk ("I want to", the goal restated, over-long or illegal text, duplicates) is never STORED on a plan.
  // The checks that need Google (real search volume) and the bidding strategy (broad match) happen when a draft is built from the plan.
  const keywordGroups = vetPlanKeywords({
    keywordGroups: Array.isArray(parsed.keywordGroups) ? parsed.keywordGroups : [],
    businessText: businessSelfText(businessContext),
    goalDescription: data.goalDescription,
  }).groups.map((g) => ({ adGroupName: g.adGroupName, ...(g.intent ? { intent: g.intent } : {}), keywords: g.keywords.map(({ text, matchType }) => ({ text, matchType })) }));

  // The AI gives shares; the money is calculated here, exactly (shares add to 100%, amounts add to the budget). A model's own arithmetic is never shown as the split.
  // (A Google campaign budget is per day.)
  let budgetAllocation = null;
  if (Array.isArray(parsed.budgetAllocation) && parsed.budgetAllocation.length > 0) {
    const rows = parsed.budgetAllocation.filter((r) => r && typeof r.label === 'string' && r.label.trim());
    if (rows.length > 0) {
      const split = allocateBudget({ total: data.budgetAmount, percents: rows.map((r) => r.percentage) });
      budgetAllocation = rows.map((r, i) => `${r.label.trim()}: ${split.percents[i]}% (${split.amounts[i].toFixed(2)} ${data.budgetCurrency} per day)`).join('\n');
    }
  }

  // Which Business Brain and strategy this plan was written against (best-effort: a plan is never lost because its stamp could not be read).
  const stamp = await brainVersions.stampFor(organizationId, 'google').catch((err) => { console.error('[planner] could not stamp the Business Brain version:', err.message); return {}; });

  return GoogleCampaignPlan.create({
    organizationId,
    businessBrainVersion: stamp.businessBrainVersion ?? null,
    strategyVersion: stamp.strategyVersion ?? null,
    adAccountId: adAccount?.id || null,
    createdByUserId: userId,
    goalDescription: data.goalDescription,
    budgetAmount: data.budgetAmount,
    budgetCurrency: data.budgetCurrency,
    recommendedChannelType: parsed.recommendedChannelType,
    adGroupStructure: parsed.adGroupStructure || null,
    budgetAllocation,
    keywordRecommendations: keywordGroups,
    adCopyStrategy: parsed.adCopyStrategy || null,
    testingStrategy: parsed.testingStrategy || null,
    reasoning: parsed.reasoning || null,
  });
};

const listPlans = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleCampaignPlan.findAll({
    where: { organizationId },
    include: [{ model: GoogleAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currencyCode'] }],
    order: [['createdAt', 'DESC']],
  });
};

const getPlan = async (organizationId, userId, planId) => {
  await assertMembership(organizationId, userId);
  const plan = await GoogleCampaignPlan.findOne({
    where: { id: planId, organizationId },
    include: [{ model: GoogleAdAccount, as: 'adAccount', attributes: ['id', 'name', 'currencyCode'] }],
  });
  if (!plan) throw new AppError('Campaign plan not found.', 404, 'NOT_FOUND');
  return plan;
};

const deletePlan = async (organizationId, userId, planId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const plan = await GoogleCampaignPlan.findOne({ where: { id: planId, organizationId } });
  if (!plan) throw new AppError('Campaign plan not found.', 404, 'NOT_FOUND');
  await plan.destroy();
};

module.exports = { generatePlan, listPlans, getPlan, deletePlan, VALID_CHANNEL_TYPES, VALID_MATCH_TYPES };
