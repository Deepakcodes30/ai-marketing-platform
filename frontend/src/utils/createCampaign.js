// "Create campaign" as plain functions: the one guided flow that sits on top of the existing planner and builder endpoints. Nothing here talks to the
// network. The planner makes the recommendation, the builder makes the draft; the person only sees "recommend", "review", "approve".
import { platformFrom, platformLabel, money } from './ads';

export const STEPS = [{ key: 'goal', label: 'Goal' }, { key: 'recommend', label: 'Recommendation' }, { key: 'review', label: 'Review' }, { key: 'done', label: 'Approved' }];
export const stepIndex = (key) => Math.max(0, STEPS.findIndex((s) => s.key === key));

export const OBJECTIVE_LABELS = { OUTCOME_AWARENESS: 'Awareness', OUTCOME_TRAFFIC: 'Traffic', OUTCOME_ENGAGEMENT: 'Engagement', OUTCOME_LEADS: 'Leads', OUTCOME_SALES: 'Sales' };
// What "success" means for each objective, in the words a person would use. Only objectives the planner can return are listed.
export const CONVERSION_GOALS = { OUTCOME_AWARENESS: 'People seeing your ads', OUTCOME_TRAFFIC: 'Clicks to your website', OUTCOME_ENGAGEMENT: 'Likes, comments and messages', OUTCOME_LEADS: 'Leads and enquiries', OUTCOME_SALES: 'Purchases' };
export const CHANNEL_LABELS = { SEARCH: 'Search', PERFORMANCE_MAX: 'Performance Max' };

const filled = (v) => typeof v === 'string' && v.trim().length > 0;
const positive = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0; };
const day = (offset) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
export const defaultEndDate = () => day(14);
export const minEndDate = () => day(2);

// ---------------------------------------------------------------- step 1
export const goalError = ({ platform, goal, budgetType, budgetAmount, adAccountId }) => {
  if (!filled(goal) || goal.trim().length < 5) return 'Say what you want to achieve (at least a few words).';
  if (!adAccountId) return 'Choose the ad account to use.';
  if (platformFrom(platform) === 'meta' && !['DAILY', 'LIFETIME'].includes(budgetType)) return 'Choose a budget type: daily or lifetime.';
  if (!positive(budgetAmount)) return 'Enter a budget above zero.';
  return null;
};
// Meta plans carry the person's budget type; Google budgets are always per day.
export const planPayload = ({ platform, goal, budgetType, budgetAmount, currency, adAccountId }) => ({
  goalDescription: goal.trim(),
  ...(platformFrom(platform) === 'meta' ? { budgetType } : {}),
  budgetAmount: Number(budgetAmount),
  budgetCurrency: String(currency || '').toUpperCase(),
  adAccountId: Number(adAccountId),
});
export const connectedAccounts = (accounts) => (Array.isArray(accounts) ? accounts : []).filter((a) => a && a.status === 'connected');
export const accountLabel = (a) => (a && (a.name || a.metaAdAccountId || a.googleCustomerId)) || `Account ${a && a.id}`;

// ---------------------------------------------------------------- step 2: "Here's what I recommend"
const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const budgetLine = (plan, platform) => {
  const amount = money(plan.budgetAmount, plan.budgetCurrency) || (plan.budgetAmount != null ? String(plan.budgetAmount) : null); if (!amount) return null;
  return platform === 'google' || plan.budgetType !== 'LIFETIME' ? `${amount} per day` : `${amount} in total`;
};
const audienceLines = (plan, platform) => {
  if (platform === 'google') return (plan.keywordRecommendations || []).filter(Boolean).map((g) => `${g.adGroupName}: ${(g.keywords || []).map((k) => k.text).join(', ')}`);
  return (plan.audienceRecommendations || []).filter(Boolean).map((a) => (a.description ? `${a.name} - ${a.description}` : a.name));
};
// Rows in the order the person reads them. A row the plan does not have is left out, never filled in with a guess.
export const recommendationRows = (platform, plan) => {
  if (!plan) return [];
  const p = platformFrom(platform);
  const rows = p === 'meta' ? [
    { key: 'objective', label: 'Objective', value: OBJECTIVE_LABELS[plan.recommendedObjective] || text(plan.recommendedObjective) },
    { key: 'platform', label: 'Platform', value: 'Meta - Facebook and Instagram' },
    { key: 'budget', label: 'Budget', value: budgetLine(plan, p) },
    { key: 'audience', label: 'Audience', lines: audienceLines(plan, p) },
    { key: 'conversion', label: 'Conversion goal', value: CONVERSION_GOALS[plan.recommendedObjective] || null },
    { key: 'creative', label: 'Creative approach', value: text(plan.creativeStrategy) },
    { key: 'structure', label: 'Campaign structure', value: text(plan.campaignStructure) },
  ] : [
    { key: 'objective', label: 'Campaign type', value: CHANNEL_LABELS[plan.recommendedChannelType] || text(plan.recommendedChannelType) },
    { key: 'platform', label: 'Platform', value: 'Google Ads' },
    { key: 'budget', label: 'Budget', value: budgetLine(plan, p) },
    { key: 'audience', label: 'Keywords', lines: audienceLines(plan, p) },
    { key: 'creative', label: 'Creative approach', value: text(plan.adCopyStrategy) },
    { key: 'structure', label: 'Campaign structure', value: text(plan.adGroupStructure) },
  ];
  return rows.filter((r) => r.value || (r.lines && r.lines.length));
};
export const recommendationHeadline = (platform, plan) => {
  if (!plan) return '';
  const what = platformFrom(platform) === 'meta' ? (OBJECTIVE_LABELS[plan.recommendedObjective] || 'a') + ' campaign on Meta' : `a ${CHANNEL_LABELS[plan.recommendedChannelType] || ''} campaign on Google`.replace('  ', ' ');
  return `Here's what I recommend: ${what}.`;
};

// ---------------------------------------------------------------- step 3: build
// Facebook Pages are only offered for the chosen ad account (Meta confirms them). A single eligible Page is preselected; several are a real choice.
export const defaultPage = (pages) => (Array.isArray(pages) && pages.length === 1 ? String(pages[0].id) : '');
export const SPECIAL_CATEGORIES = [
  ['NONE', 'None of these apply'], ['HOUSING', 'Housing'], ['EMPLOYMENT', 'Employment'], ['CREDIT', 'Credit'], ['FINANCIAL_PRODUCTS_SERVICES', 'Financial products or services'],
  ['ISSUES_ELECTIONS_POLITICS', 'Social issues, elections, or politics'], ['ONLINE_GAMBLING_AND_GAMING', 'Online gambling or gaming'],
];
export const buildError = ({ pageId, endDate }) => {
  if (!pageId) return 'Choose the Facebook Page the ads will run from.';
  if (!endDate || endDate < minEndDate()) return 'Choose an end date at least two days from now.';
  return null;
};
// The builder gets the plan and everything the person already said. Optional extras are left off, exactly as the builder form does by default.
export const draftPayload = ({ plan, goal, budgetType, budgetAmount, adAccountId, pageId, endDate, specialAdCategory }) => ({
  adAccountId: Number(adAccountId),
  pageId: Number(pageId),
  campaignPlanId: plan.id,
  goalDescription: goal.trim(),
  budgetType: budgetType || plan.budgetType,
  budgetAmount: Number(budgetAmount),
  endDate: new Date(endDate).toISOString(),
  specialAdCategory: specialAdCategory || 'NONE',
  generateFreshCreatives: false,
  includeRetargeting: false,
  includeLookalike: false,
  adsPerAdSet: 1,
});
// Google needs answers only the advertiser can give (location, conversion tracking, EU declaration), so its build opens the existing form with the plan filled in.
export const googleBuildHref = ({ plan, goal, budgetAmount, adAccountId }) => {
  const q = new URLSearchParams({ platform: 'google', plan: String(plan.id) });
  if (adAccountId) q.set('account', String(adAccountId));
  if (budgetAmount) q.set('budget', String(budgetAmount));
  if (goal) q.set('goal', goal.trim().slice(0, 1000));
  return `/ads/campaigns?view=drafts&${q.toString()}`;
};
// What the builder form reads back. Anything missing or wrong is ignored.
export const prefillFromQuery = (query = {}) => {
  const one = (v) => (Array.isArray(v) ? v[0] : v);
  const num = (v) => { const n = Number(one(v)); return Number.isInteger(n) && n > 0 ? String(n) : ''; };
  const budget = Number(one(query.budget));
  return { planId: num(query.plan), adAccountId: num(query.account), budgetAmount: Number.isFinite(budget) && budget > 0 ? String(budget) : '', goal: typeof one(query.goal) === 'string' ? one(query.goal).slice(0, 1000) : '' };
};

// ---------------------------------------------------------------- step 4: review and approve
export const DRAFT_STATUS = { draft: 'Ready for your approval', approved: 'Approved', created: 'Created on Meta (paused)', rejected: 'Rejected', failed: 'Creation failed' };
export const draftSummary = (draft) => {
  if (!draft) return null;
  const adSets = Array.isArray(draft.adSets) ? draft.adSets : [];
  const ads = adSets.reduce((n, s) => n + (Array.isArray(s.ads) ? s.ads.length : 0), 0);
  const total = draft.budgetAmount != null ? Number(draft.budgetAmount) : adSets.reduce((s, a) => s + Number(a.budgetAmount || 0), 0);
  const budget = money(total, draft.currency) || String(total);
  return {
    id: draft.id, name: draft.name || `Campaign ${draft.id}`, status: draft.status, statusText: DRAFT_STATUS[draft.status] || draft.status,
    adSets: adSets.length, ads, objects: 1 + adSets.length + ads,
    budget: `${budget} ${draft.budgetType === 'LIFETIME' ? 'in total' : 'per day'}`,
    account: draft.adAccount && draft.adAccount.name, page: draft.page && draft.page.accountName, endDate: draft.endDate,
    editable: draft.status === 'draft', failed: draft.status === 'failed', created: draft.status === 'created', error: draft.errorMessage || null,
  };
};
export const platformName = platformLabel;
