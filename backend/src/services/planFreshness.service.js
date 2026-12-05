// Is a saved campaign plan still true for the campaign being built from it?
//
// A plan is a recommendation made for one goal, one budget, one ad account and one state of the business's knowledge. Used for a different goal, budget, account or an
// older Business Brain, it would quietly become advice for something it was never written for. This compares what the plan was written against with what the build is
// about to use, field by field, in plain code (no AI), and says exactly what changed.
//
//   current ...... everything checkable matches
//   changed ...... something material differs: the build stops unless the person chooses to reuse the plan as background only
//   unverified ... an older plan that never recorded its versions: nothing contradicts it, but it cannot be confirmed either
const normText = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
const sameMoney = (a, b) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

// platform: 'meta' | 'google'.   request: what the build will use now: { adAccountId, currency, budgetAmount, budgetType (Meta), goalDescription }.
// versions: { businessBrain, strategy } current.
const check = ({ plan, request, versions, now = new Date() }) => {
  const changes = [];
  const add = (field, label, was, nowValue) => changes.push({ field, label, was: was == null ? null : String(was), now: nowValue == null ? null : String(nowValue) });

  if (plan.adAccountId != null && request.adAccountId != null && Number(plan.adAccountId) !== Number(request.adAccountId)) {
    add('adAccount', 'It was made for a different ad account.', `account #${plan.adAccountId}`, `account #${request.adAccountId}`);
  }
  if (plan.budgetCurrency && request.currency && String(plan.budgetCurrency).toUpperCase() !== String(request.currency).toUpperCase()) {
    add('currency', 'The currency is different.', plan.budgetCurrency, request.currency);
  }
  if (request.budgetAmount != null && !sameMoney(plan.budgetAmount, request.budgetAmount)) {
    add('budgetAmount', 'The budget is different.', Number(plan.budgetAmount).toFixed(2), Number(request.budgetAmount).toFixed(2));
  }
  if (request.budgetType && plan.budgetType && plan.budgetType !== request.budgetType) {
    add('budgetType', 'The budget type is different (daily vs. total).', plan.budgetType, request.budgetType);
  }
  if (request.goalDescription != null && normText(plan.goalDescription) !== normText(request.goalDescription)) {
    add('goal', 'The goal is worded differently.', plan.goalDescription, request.goalDescription);
  }

  let unverified = false;
  if (plan.businessBrainVersion == null) unverified = true;
  else if (versions.businessBrain != null && Number(plan.businessBrainVersion) !== Number(versions.businessBrain)) {
    add('businessBrain', 'Your business information has changed since it was made.', `version ${plan.businessBrainVersion}`, `version ${versions.businessBrain}`);
  }
  // The strategy: an older plan with no version recorded cannot be compared (unverified); a plan that recorded one is compared exactly, a strategy that has since
  // appeared or disappeared counting as a change.
  if (plan.businessBrainVersion != null) {
    const was = plan.strategyVersion == null ? null : Number(plan.strategyVersion);
    const current = versions.strategy == null ? null : Number(versions.strategy);
    if (was !== current) add('strategy', 'Your marketing strategy has changed since it was made.', was == null ? 'no strategy' : `version ${was}`, current == null ? 'no strategy' : `version ${current}`);
  }

  return {
    status: changes.length ? 'changed' : unverified ? 'unverified' : 'current',
    changes,
    planId: plan.id,
    planCreatedAt: plan.createdAt || null,
    checkedAt: now.toISOString(),
    reusedAsHistory: false,
  };
};

// The error the builder raises for a changed plan, with the changes as machine-readable details so the page can list them and offer the two ways forward.
const outOfDateDetails = (freshness) => ({ planId: freshness.planId, changes: freshness.changes, options: ['replan', 'reuse_as_background'] });
const outOfDateMessage = (freshness) =>
  `This saved plan is out of date: ${freshness.changes.map((c) => c.label.replace(/\.$/, '').toLowerCase()).join('; ')}. Make a new plan for this campaign, or choose to use the old one as background only.`;

// How an outdated plan that the person chose to reuse is shown to the AI: as history, never as a decision.
const historyNote = (freshness) =>
  `The saved plan below is OUTDATED and is background only. It no longer matches this campaign (${freshness.changes.map((c) => c.label.replace(/\.$/, '').toLowerCase()).join('; ')}). Where it conflicts with the goal, budget or business facts above, follow the goal, budget and facts above.`;

module.exports = { check, outOfDateDetails, outOfDateMessage, historyNote, normText };
