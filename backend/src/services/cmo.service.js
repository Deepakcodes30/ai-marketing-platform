// The AI CMO: reads the whole business (Business Brain, strategy, goals, campaign reviews, experiments, the learning ledger), decides what matters next, and says so.
// The decisions are the platform's (cmoPlanner - rules over real facts). The AI only writes the short briefing, and its text is checked against the plan: if it adds a figure
// the plan does not contain, or the call fails, the platform's own wording is used. The CMO recommends; it never executes.

const { Op, UniqueConstraintError } = require('sequelize');
const {
  CmoPlan, BusinessBrainVersion, MarketingGoal, MetaAdAccount, GoogleAdAccount, OptimizationAction, CampaignOptimizationReview,
  Experiment, MarketingLearning, MetaCampaign, GoogleCampaign, OrganizationMember, MarketingGoalCheckin,
} = require('../models');
const { currentGoalWhere } = require('../utils/goalStatus.util');
const { currentMarketing } = require('./strategy.service');
const { assertMembership } = require('./organizationAccess.service');
const aiProvider = require('./ai');
const planner = require('./cmoPlanner');
const experiments = require('./experiment.service');
const gates = require('./optimizationGate.service');
const { evaluateCampaign } = require('./anomalyDetection.service');
const allocation = require('./budgetAllocation');
const { forecastGoal } = require('./goalForecast');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const DAY = 864e5;
const RECENT_DAYS = 14;
const plain = (r) => (r && r.get ? r.get({ plain: true }) : r);

const MAX_CAMPAIGNS_COMPARED = 30;

// Each live campaign, with what it has earned on real undisturbed days and whether the optimizer itself would be allowed to raise or lower its budget right now.
const gatherAllocation = async (organizationId, now) => {
  const [metaAccounts, googleAccounts] = await Promise.all([
    MetaAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'currency'] }),
    GoogleAdAccount.unscoped().findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'currencyCode'] }),
  ]);
  const metaCurrency = new Map(metaAccounts.map((a) => [a.id, a.currency || 'UNKNOWN']));
  const googleCurrency = new Map(googleAccounts.map((a) => [a.id, a.currencyCode || 'UNKNOWN']));
  const [metaCampaigns, googleCampaigns] = await Promise.all([
    metaAccounts.length ? MetaCampaign.findAll({ where: { organizationId, adAccountId: [...metaCurrency.keys()], status: 'ACTIVE' }, order: [['id', 'ASC']], limit: MAX_CAMPAIGNS_COMPARED }) : [],
    googleAccounts.length ? GoogleCampaign.findAll({ where: { organizationId, adAccountId: [...googleCurrency.keys()], status: 'ENABLED' }, order: [['id', 'ASC']], limit: MAX_CAMPAIGNS_COMPARED }) : [],
  ]);
  const rows = [];
  for (const [platform, list] of [['meta', metaCampaigns], ['google', googleCampaigns]]) {
    for (const campaign of list) {
      try {
        const { evaluation } = await evaluateCampaign(campaign, platform);
        const inc = await gates.gateForCampaign({ campaign, platform, action: 'increase_budget', evaluation, now });
        const dec = await gates.gateForCampaign({ campaign, platform, action: 'decrease_budget', evaluation, now });
        const stable = gates.measureStable(evaluation.daily, inc.stableSince || null);
        rows.push({
          key: `${platform}:${campaign.id}`, platform, name: campaign.name || `Campaign #${campaign.id}`, currency: platform === 'google' ? googleCurrency.get(campaign.adAccountId) : metaCurrency.get(campaign.adAccountId),
          dailyBudget: evaluation.configuredBudget, stable: { days: stable.days, spend: stable.spend, conversions: stable.conversions, revenue: stable.revenue },
          canReceive: { allowed: inc.allowed, reason: inc.summary }, canGive: { allowed: dec.allowed, reason: dec.summary },
        });
      } catch (err) {
        console.error(`[cmo] could not evaluate ${platform} campaign ${campaign.id} for budget allocation:`, err.message);
      }
    }
  }
  return allocation.allocate(rows);
};

// A forecast for each goal that has check-ins to project from.
const gatherGoalForecasts = async (organizationId, goals, now) => {
  const out = [];
  for (const g of goals) {
    const checkins = await MarketingGoalCheckin.findAll({ where: { goalId: g.id }, order: [['recordedAt', 'ASC']] });
    out.push({ metric: g.metric, targetValue: Number(g.targetValue), targetDate: g.targetDate, forecast: forecastGoal({ goal: g, checkins: checkins.map((c) => ({ at: `${String(c.recordedAt)}T00:00:00Z`, value: Number(c.actualValue) })), now }) });
  }
  return out;
};

// Everything the planner needs, read fresh and scoped to this workspace.
const gatherSnapshot = async (organizationId, { now = new Date() } = {}) => {
  const [brain, strategy, goals, meta, google, pending, reviewRows, runningRows, recentRows, learningRows] = await Promise.all([
    BusinessBrainVersion.findOne({ where: { organizationId }, order: [['version', 'DESC']], attributes: ['version'] }),
    currentMarketing(organizationId),
    MarketingGoal.findAll({ where: { organizationId, ...currentGoalWhere() } }), // only goals that are live today: an ended or paused goal must not drive advice
    MetaAdAccount.count({ where: { organizationId, status: 'connected' } }),
    GoogleAdAccount.unscoped().count({ where: { organizationId, status: 'connected' } }),
    OptimizationAction.findAll({ where: { organizationId, status: 'proposed' }, order: [['id', 'DESC']], limit: 10 }),
    CampaignOptimizationReview.findAll({ where: { organizationId } }),
    Experiment.findAll({ where: { organizationId, status: 'running' }, order: [['id', 'ASC']] }),
    Experiment.findAll({ where: { organizationId, status: 'concluded', endedAt: { [Op.gte]: new Date(now.getTime() - RECENT_DAYS * DAY) } }, order: [['endedAt', 'DESC']], limit: 5 }),
    MarketingLearning.findAll({ where: { organizationId }, attributes: ['status'] }),
  ]);

  const metaIds = reviewRows.filter((r) => r.platform === 'meta').map((r) => r.campaignId);
  const googleIds = reviewRows.filter((r) => r.platform === 'google').map((r) => r.googleCampaignId);
  const names = new Map();
  if (metaIds.length) (await MetaCampaign.findAll({ where: { id: metaIds, organizationId }, attributes: ['id', 'name'] })).forEach((c) => names.set(`meta:${c.id}`, c.name));
  if (googleIds.length) (await GoogleCampaign.findAll({ where: { id: googleIds, organizationId }, attributes: ['id', 'name'] })).forEach((c) => names.set(`google:${c.id}`, c.name));

  const counts = { total: learningRows.length, confirmed: 0, supported: 0, hypothesis: 0, contradicted: 0 };
  for (const l of learningRows) if (counts[l.status] !== undefined) counts[l.status] += 1;

  return {
    now,
    brain: brain ? { version: brain.version } : null,
    strategy: strategy ? { id: strategy.id, goal: strategy.goal } : null,
    goals: goals.map((g) => ({ metric: g.metric, targetValue: Number(g.targetValue), targetDate: g.targetDate })),
    connected: { meta, google },
    pendingActions: pending.map((a) => ({ description: a.description })),
    reviews: reviewRows.map((r) => {
      const gate = r.stats?.gate || null;
      const id = r.platform === 'google' ? r.googleCampaignId : r.campaignId;
      return { key: r.campaignKey, platform: r.platform, name: names.get(`${r.platform}:${id}`) || `Campaign #${id}`, outcome: r.outcome, headline: r.headline, reason: r.reason, observingUntil: gate?.observingUntil || null };
    }),
    experiments: {
      running: runningRows.map((e) => ({ id: e.id, name: e.name, endsBy: new Date(new Date(e.startedAt).getTime() + e.maxDays * DAY), summary: e.conclusion?.summary || `Running since ${new Date(e.startedAt).toISOString().slice(0, 10)}, testing ${e.dimension}.` })),
      recentlyConcluded: recentRows.map((e) => ({ id: e.id, name: e.name, outcome: e.outcome, summary: e.conclusion?.summary || null, concludedAt: e.endedAt })),
    },
    suggestions: (await experiments.suggestExperiments(organizationId, await ownerOf(organizationId)).catch(() => ({ suggestions: [] }))).suggestions,
    learnings: counts,
    allocation: await gatherAllocation(organizationId, now),
    goalForecasts: await gatherGoalForecasts(organizationId, goals, now),
  };
};

const ownerOf = async (organizationId) => {
  const m = await OrganizationMember.findOne({ where: { organizationId, role: 'owner' }, order: [['id', 'ASC']] });
  return m ? m.userId : null;
};

const BRIEFING_SYSTEM = `You are the chief marketing officer of a small business, writing a 2-4 sentence briefing for the owner from a prioritized plan that has ALREADY been decided. Plain, warm, direct prose - no bullet points, no headings.
Rules: only talk about items that are in the plan. Do not add actions, advice, predictions or items of your own. Do not introduce any number, percentage or date that is not in the plan. If items are marked "hold", explain that leaving them alone is deliberate. Lead with what matters most.`;

const writeBriefing = async (plan) => {
  const fallback = planner.rulesBriefing(plan);
  if (!plan.items.length) return { text: fallback, source: 'rules' };
  try {
    const prompt = `The plan:\n${plan.items.map((i, n) => `${n + 1}. [${i.priority}${i.kind === 'hold' ? ', hold' : ''}] (${i.area}) ${i.title}${i.blockedUntil ? ` - until ${new Date(i.blockedUntil).toISOString().slice(0, 10)}` : ''}\n   ${i.why.join(' ')}`).join('\n')}\n\nWrite the briefing.`;
    const raw = await aiProvider.generateText({ system: BRIEFING_SYSTEM, prompt, maxTokens: 400 });
    const checked = planner.checkBriefing(raw, plan);
    return checked ? { text: checked, source: 'ai' } : { text: fallback, source: 'rules' };
  } catch (err) {
    console.error('[cmo] briefing AI failed, using the platform wording:', err.message);
    return { text: fallback, source: 'rules' };
  }
};

// Builds today's plan. A new row is saved only when the plan changed; otherwise the latest one is just marked as checked. Safe to run as often as you like.
// `ai: false` writes the platform's own wording instead of asking the AI provider. A plain page view uses it: only a paid refresh (cmo_refresh) or the scheduler may spend on the briefing.
const generatePlanOnce = async (organizationId, { now = new Date(), ai = true } = {}) => {
  const snapshot = await gatherSnapshot(organizationId, { now });
  const plan = planner.buildPlan(snapshot);
  const fingerprint = planner.fingerprintOf(plan, snapshot.brain?.version);
  const latest = await CmoPlan.findOne({ where: { organizationId }, order: [['id', 'DESC']] });
  if (latest && latest.fingerprint === fingerprint) {
    await latest.update({ checkedAt: now });
    return { plan: latest, changed: false };
  }
  const briefing = ai ? await writeBriefing(plan) : { text: planner.rulesBriefing(plan), source: 'rules' };
  // The plan chain is enforced by the database: (workspace, previous plan) is unique, so if another server saved the next plan first, ours is refused and we read theirs.
  let previous = latest;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const created = await CmoPlan.create({ organizationId, previousPlanId: previous?.id || 0, fingerprint, businessBrainVersion: snapshot.brain?.version || null, items: plan.items, readiness: plan.readiness, briefing: briefing.text, briefingSource: briefing.source, checkedAt: now });
      return { plan: created, changed: true };
    } catch (err) {
      if (!(err instanceof UniqueConstraintError) || attempt === 3) throw err;
      previous = await CmoPlan.findOne({ where: { organizationId }, order: [['id', 'DESC']] });
      if (previous && previous.fingerprint === fingerprint) {
        await previous.update({ checkedAt: now });
        return { plan: previous, changed: false };
      }
    }
  }
  return null;
};

// Two overlapping runs for one workspace (a click and the scheduler) share one result instead of saving the same plan twice.
const inFlight = new Map();
const generatePlan = (organizationId, opts) => {
  const key = String(organizationId);
  if (!inFlight.has(key)) inFlight.set(key, generatePlanOnce(organizationId, opts).finally(() => inFlight.delete(key)));
  return inFlight.get(key);
};

const PLAN_FRESH_MS = 2 * 60 * 1000;
const shape = (row, omitted = 0) => ({ ...plain(row), omitted });

const getPlan = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const latest = await CmoPlan.findOne({ where: { organizationId }, order: [['id', 'DESC']] });
  // The plan sits on Home beside live figures, so it must not lag behind what the person just set up (a goal, a pillar, a connected account). A stored plan checked in
  // the last couple of minutes is returned as it is; an older one is checked again with the platform's own wording (never a paid AI call behind a plain GET). If nothing
  // changed, only its "checked" time moves.
  if (latest && Date.now() - new Date(latest.checkedAt || latest.createdAt).getTime() < PLAN_FRESH_MS) return { plan: shape(latest) };
  if (latest) {
    const again = await generatePlan(organizationId, { ai: false });
    return { plan: shape(again ? again.plan : latest) };
  }
  // first visit: build the plan from the rules only. Asking the AI here would be a paid provider call behind a plain GET that any member can make, with no credit check.
  return { plan: shape((await generatePlan(organizationId, { ai: false })).plan) };
};

const refreshPlan = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const r = await generatePlan(organizationId);
  return { plan: shape(r.plan), changed: r.changed };
};

const listPlans = async (organizationId, userId, { limit = 20 } = {}) => {
  await assertMembership(organizationId, userId);
  const rows = await CmoPlan.findAll({ where: { organizationId }, order: [['id', 'DESC']], limit: Math.min(Number(limit) || 20, 50), attributes: ['id', 'businessBrainVersion', 'briefing', 'createdAt', 'checkedAt', 'items'] });
  return { plans: rows.map((r) => ({ id: r.id, businessBrainVersion: r.businessBrainVersion, briefing: r.briefing, createdAt: r.createdAt, checkedAt: r.checkedAt, itemCount: (r.items || []).length })) };
};

module.exports = { gatherSnapshot, generatePlan, generatePlanOnce, getPlan, refreshPlan, listPlans, writeBriefing };
