// The strategy engine for Meta: given the business intent the AI chose (the objective), it picks the strongest VALID optimization goal from facts the
// platform can check. The AI decides intent; this decides syntax. Pure and deterministic, so every choice carries its reasons and is testable.
//
// Today the one objective with a real strategic choice is OUTCOME_TRAFFIC: maximising raw link clicks (LINK_CLICKS) vs optimising for people who actually
// load the page (LANDING_PAGE_VIEWS). Landing-page-view optimisation needs a working Pixel that is really recording PageView, enough budget for Meta to
// deliver it, and a goal that is about quality rather than raw volume. If any of those is missing or unknown, it stays on LINK_CLICKS.

const BASE = {
  OUTCOME_AWARENESS: { optimizationGoal: 'REACH', billingEvent: 'IMPRESSIONS' },
  OUTCOME_TRAFFIC: { optimizationGoal: 'LINK_CLICKS', billingEvent: 'IMPRESSIONS' },
  OUTCOME_ENGAGEMENT: { optimizationGoal: 'POST_ENGAGEMENT', billingEvent: 'IMPRESSIONS' },
  OUTCOME_LEADS: { optimizationGoal: 'OFFSITE_CONVERSIONS', billingEvent: 'IMPRESSIONS' },
  OUTCOME_SALES: { optimizationGoal: 'OFFSITE_CONVERSIONS', billingEvent: 'IMPRESSIONS' },
};

// Words that say the person wants volume of clicks or visibility, not visit quality.
const VOLUME_GOAL = /\b(awareness|brand|reach|visibility|impressions|followers|cheap(?:est)?\s+clicks?|maximi[sz]e\s+clicks?|click\s+volume|as many clicks)\b/i;
// A landing-page-view goal delivers fewer, costlier clicks; below this multiple of Meta's minimum there is too little budget for it to deliver.
const LPV_BUDGET_MULTIPLE = 2;

const fact = (key, ok, text) => ({ key, ok, text });

// input: { objective, hasPixel, website, pageViewStatus: 'recording'|'not_recording'|'unknown', goalText,
//          dailyBudgetPerAdSetMinor (number|null), minDailyBudgetMinor (number|null) }
const chooseOptimization = (input) => {
  const { objective } = input;
  const base = BASE[objective];
  if (!base) return null;
  if (objective !== 'OUTCOME_TRAFFIC') {
    return { ...base, strategic: false, reason: `${objective.replace('OUTCOME_', '').toLowerCase()} has one valid way to optimise, so no choice was needed.`, factors: [] };
  }

  const volumeGoal = VOLUME_GOAL.test(input.goalText || '');
  const budgetKnown = Number.isFinite(input.dailyBudgetPerAdSetMinor) && Number.isFinite(input.minDailyBudgetMinor) && input.minDailyBudgetMinor > 0;
  const budgetOk = budgetKnown && input.dailyBudgetPerAdSetMinor >= LPV_BUDGET_MULTIPLE * input.minDailyBudgetMinor;
  const factors = [
    fact('website', Boolean(input.website), input.website ? 'The ads send people to your website.' : 'There is no website on file to send people to.'),
    fact('pixel', Boolean(input.hasPixel), input.hasPixel ? 'A Meta Pixel is connected.' : 'No Meta Pixel is connected, so landing page views cannot be counted.'),
    fact('pageview', input.pageViewStatus === 'recording',
      input.pageViewStatus === 'recording' ? 'The Pixel is recording page views.'
        : input.pageViewStatus === 'not_recording' ? 'The Pixel has never recorded a page view.'
          : 'Could not confirm that the Pixel records page views.'),
    fact('budget', budgetOk, budgetOk ? `The budget per ad set is at least ${LPV_BUDGET_MULTIPLE}x Meta's minimum, enough for quality-click delivery.`
      : budgetKnown ? `The budget per ad set is under ${LPV_BUDGET_MULTIPLE}x Meta's minimum, too thin for quality-click delivery.` : 'Meta\'s minimum budget could not be read, so budget fit is unknown.'),
    fact('goal', !volumeGoal, volumeGoal ? 'The goal is about volume or visibility, where raw clicks fit better.' : 'The goal is not about raw click volume.'),
  ];
  const blockers = factors.filter((f) => !f.ok);
  if (blockers.length === 0) {
    return { ...base, optimizationGoal: 'LANDING_PAGE_VIEWS', strategic: true, reason: 'Optimised for landing page views, so Meta looks for people who actually load the page rather than people who only click.', factors };
  }
  return { ...base, optimizationGoal: 'LINK_CLICKS', strategic: true, reason: `Optimised for link clicks. Landing page views were not chosen because: ${blockers.map((b) => b.text.replace(/\.$/, '')).join('; ')}.`, factors };
};

module.exports = { chooseOptimization, VOLUME_GOAL, LPV_BUDGET_MULTIPLE };
