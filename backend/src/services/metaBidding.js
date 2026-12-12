// How a Meta campaign bids, and for how long Meta credits a purchase to an ad. Pure and deterministic, so every choice carries its reasons and is testable.
//
// The split of work: the AI says what the campaign should AIM for (get the most results / keep each result under a cost / keep the return above a floor); this decides
// whether the account's own results can support that aim and works out the number. The AI never supplies a number: a cost target comes from what results have really
// cost in this ad account, a return floor from what it has really returned. With too little history it stays on Highest volume and says why, never a guess.
//
//   HIGHEST_VOLUME  Meta's LOWEST_COST_WITHOUT_CAP ("Highest volume"): the most results the budget can buy. Always valid. The default.
//   COST_TARGET     Meta's COST_CAP: the most results while keeping the AVERAGE cost per result near a target. Needs a bid_amount.
//   BID_CAP         Meta's LOWEST_COST_WITH_BID_CAP: never bid above a limit per auction. A manual choice only (the AI never proposes it), because a cap set too low stops delivery.
//   RETURN_TARGET   Meta's LOWEST_COST_WITH_MIN_ROAS: a minimum return on ad spend. Sales only, optimises for purchase VALUE (so purchases must carry their value).
//
// Where a number below is Meta's, the comment says so; where it is this app's own judgement, the comment says that.

const STRATEGIES = {
  HIGHEST_VOLUME: { meta: 'LOWEST_COST_WITHOUT_CAP', label: 'Highest volume', help: 'Meta gets you as many results as your budget can buy, at the lowest cost it can find.' },
  COST_TARGET: { meta: 'COST_CAP', label: 'Cost target', help: 'Meta gets as many results as it can while keeping the average cost of a result near the amount you set.' },
  BID_CAP: { meta: 'LOWEST_COST_WITH_BID_CAP', label: 'Bid cap', help: 'Meta never bids more than the amount you set in any single auction. If it is set too low, the ads may barely show.' },
  RETURN_TARGET: { meta: 'LOWEST_COST_WITH_MIN_ROAS', label: 'Return target', help: 'Meta looks for purchases worth at least the return you set for every 1 spent. If it is set too high, the ads may not spend the whole budget.' },
};
const STRATEGY_KEYS = Object.keys(STRATEGIES);
// the only strategies the AI may ask for
const AI_STRATEGIES = ['HIGHEST_VOLUME', 'COST_TARGET', 'RETURN_TARGET'];

// How long after someone sees or clicks an ad a purchase or sign-up is still credited to it. Meta's choices for an ad set: attribution_spec.
const ATTRIBUTION = {
  DEFAULT: { spec: null, label: "Meta's usual window", help: '7 days after a click and 1 day after seeing the ad.' },
  ONE_DAY_CLICK: { spec: [{ event_type: 'CLICK_THROUGH', window_days: 1 }], label: '1 day after a click', help: 'Counts only people who bought the day they clicked. Fits quick, low-price purchases.' },
  SEVEN_DAY_CLICK: { spec: [{ event_type: 'CLICK_THROUGH', window_days: 7 }], label: '7 days after a click', help: 'Counts people who clicked and bought within a week, and ignores people who only saw the ad. Fits considered purchases.' },
  SEVEN_DAY_CLICK_ONE_DAY_VIEW: { spec: [{ event_type: 'CLICK_THROUGH', window_days: 7 }, { event_type: 'VIEW_THROUGH', window_days: 1 }], label: '7 days after a click, 1 day after a view', help: 'Also counts people who saw the ad, did not click, and bought the next day.' },
};
const ATTRIBUTION_KEYS = Object.keys(ATTRIBUTION);
const CONVERSION_GOALS = ['OFFSITE_CONVERSIONS', 'VALUE'];
const COST_GOALS = ['OFFSITE_CONVERSIONS', 'LINK_CLICKS', 'LANDING_PAGE_VIEWS']; // goals that count one result at a time, where a cost per result means something

// This app's own judgement (Meta publishes no such figure): history thinner than this is too noisy to set a target from.
const MIN_RESULTS = 15;
// This app's own judgement: a cost target set exactly at the average choke half the auctions; a margin lets Meta find volume.
const COST_TARGET_MARGIN = 1.1;
// This app's own judgement: a return floor at the full average return would starve delivery whenever a week is below average.
const ROAS_FLOOR_SHARE = 0.8;
// This app's own judgement: an ad set that cannot afford a couple of results a day gives Meta too little to learn from under a cost target.
const MIN_RESULTS_PER_DAY = 2;
// Meta's own documented floor for a cost target or minimum return on iOS 14.5 campaigns is 3 days of run time.
const MIN_RUN_DAYS = 3;

const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n, currency) => `${round2(n)}${currency ? ` ${currency}` : ''}`;

// signals: { days, spend, results, revenue, reportedOrders } from metaBiddingSignals, or null (could not be read)
// input:   { objective, optimizationGoal, requested: { goal }, attributionWindow, currency, dailyBudgetPerAdSet, runDays, hasSpecialCategory }
// -> { strategy, bidAmount, roasFloor, attributionWindow, optimizationGoal, lines: [why], source: 'ai' | 'rules' }
const choose = (input, signals) => {
  const { objective, currency } = input;
  const baseGoal = input.optimizationGoal;
  const asked = input.requested && AI_STRATEGIES.includes(input.requested.goal) ? input.requested.goal : 'HIGHEST_VOLUME';
  const lines = [];
  const out = { strategy: 'HIGHEST_VOLUME', bidAmount: null, roasFloor: null, attributionWindow: null, optimizationGoal: baseGoal, lines, source: asked === 'HIGHEST_VOLUME' ? 'rules' : 'ai' };

  // ---- the conversion window: a valid pick for a conversion goal only
  if (input.attributionWindow && ATTRIBUTION_KEYS.includes(input.attributionWindow) && input.attributionWindow !== 'DEFAULT') {
    if (CONVERSION_GOALS.includes(baseGoal)) { out.attributionWindow = input.attributionWindow; lines.push(`Purchases and sign-ups are credited to an ad ${ATTRIBUTION[input.attributionWindow].label.toLowerCase()}.`); }
    else lines.push("A conversion window only applies when the campaign is optimised for purchases or sign-ups, so Meta's usual window is kept.");
  }

  if (asked === 'HIGHEST_VOLUME') {
    lines.unshift(CONVERSION_GOALS.includes(baseGoal) || COST_GOALS.includes(baseGoal) ? 'Bidding for the most results the budget can buy (Highest volume).' : `${objective.replace('OUTCOME_', '').toLowerCase()} campaigns have one way to bid, Highest volume.`);
    return out;
  }
  const stay = (why) => { lines.unshift(`${why} Bidding stays on Highest volume.`); out.source = 'rules'; return out; };

  if (!signals) return stay('This ad account\'s past results could not be read just now, so no target could be set safely.');

  if (asked === 'COST_TARGET') {
    if (!COST_GOALS.includes(baseGoal)) return stay('A cost target needs a goal that counts results one at a time (clicks, sign-ups or purchases).');
    if (signals.results < MIN_RESULTS || !(signals.spend > 0)) return stay(`A cost target needs about ${MIN_RESULTS} results in the last ${signals.days} days to base it on, and this ad account has ${Math.round(signals.results)}.`);
    const average = signals.spend / signals.results;
    const target = Math.ceil(Math.round(average * COST_TARGET_MARGIN * 10000) / 100) / 100; // up to the next cent, without floating-point crumbs
    if (input.dailyBudgetPerAdSet != null && input.dailyBudgetPerAdSet < target * MIN_RESULTS_PER_DAY) {
      return stay(`With ${fmt(input.dailyBudgetPerAdSet, currency)} a day per ad set, less than ${MIN_RESULTS_PER_DAY} results a day could be afforded at ${fmt(target, currency)} each, too few for a cost target to work with.`);
    }
    if (input.runDays != null && input.runDays < MIN_RUN_DAYS) return stay(`A cost target needs a campaign that runs for at least ${MIN_RUN_DAYS} days (Meta's own rule).`);
    out.strategy = 'COST_TARGET'; out.bidAmount = target;
    lines.unshift(`Cost target of ${fmt(target, currency)} per result: results have cost about ${fmt(average, currency)} on average over the last ${signals.days} days (${Math.round(signals.results)} results for ${fmt(signals.spend, currency)}), and the target adds ${Math.round((COST_TARGET_MARGIN - 1) * 100)}% so Meta can still find volume. Meta aims for this average, it does not guarantee it.`);
    return out;
  }

  // RETURN_TARGET
  if (objective !== 'OUTCOME_SALES') return stay('A return target only applies to sales campaigns.');
  if (!(signals.reportedOrders >= MIN_RESULTS)) return stay(`A return target needs purchases reported to Meta with their value, and only ${signals.reportedOrders || 0} of the ${MIN_RESULTS} needed have been in the last 60 days. Connect your online store so orders are reported.`);
  if (!(signals.spend > 0) || !(signals.revenue > 0) || signals.results < MIN_RESULTS) return stay(`A return target needs about ${MIN_RESULTS} purchases with value in the last ${signals.days} days of this ad account's own ads, and there are not enough.`);
  if (input.runDays != null && input.runDays < MIN_RUN_DAYS) return stay(`A return target needs a campaign that runs for at least ${MIN_RUN_DAYS} days (Meta's own rule).`);
  const average = signals.revenue / signals.spend;
  const floor = Math.max(0.1, Math.floor(average * ROAS_FLOOR_SHARE * 10) / 10);
  out.strategy = 'RETURN_TARGET'; out.roasFloor = floor; out.optimizationGoal = 'VALUE';
  lines.unshift(`Return target of ${floor}x: this ad account's ads have returned about ${round2(average)}x over the last ${signals.days} days, and the floor is set at ${Math.round(ROAS_FLOOR_SHARE * 100)}% of that so delivery is not starved. The campaign is optimised for purchase value.`);
  return out;
};

// A person's own choice, checked. Returns { problem } or { ok: { strategy, bidAmount, roasFloor } }.
const checkPersonChoice = ({ strategy, bidAmount, roasFloor, objective, optimizationGoal, dailyBudgetPerAdSet, currency }) => {
  if (!STRATEGY_KEYS.includes(strategy)) return { problem: 'Choose how the campaign should bid.' };
  if (strategy === 'HIGHEST_VOLUME') return { ok: { strategy, bidAmount: null, roasFloor: null } };
  if (strategy === 'RETURN_TARGET') {
    if (objective !== 'OUTCOME_SALES') return { problem: 'A return target only applies to sales campaigns.' };
    const n = Number(roasFloor);
    if (!Number.isFinite(n) || n < 0.1 || n > 100) return { problem: 'Enter the return you want, between 0.1 and 100 (2 means every 1 spent should bring back 2).' };
    return { ok: { strategy, bidAmount: null, roasFloor: round2(n) } };
  }
  if (!COST_GOALS.includes(optimizationGoal)) return { problem: `${STRATEGIES[strategy].label} needs a campaign that counts results one at a time (link clicks, sign-ups or purchases). Highest volume is the only choice for this one.` };
  const n = Number(bidAmount);
  if (!Number.isFinite(n) || n <= 0) return { problem: `Enter the ${strategy === 'COST_TARGET' ? 'cost per result you are aiming for' : 'most you would bid'}${currency ? `, in ${currency}` : ''}.` };
  if (n > 1000000) return { problem: 'That amount is too large.' };
  if (dailyBudgetPerAdSet != null && n > dailyBudgetPerAdSet) return { problem: `A single result costing up to ${fmt(n, currency)} is more than the whole daily budget of an ad set (${fmt(dailyBudgetPerAdSet, currency)}). Lower it, or raise the budget.` };
  return { ok: { strategy, bidAmount: round2(n), roasFloor: null } };
};

// What goes to Meta. isCbo: with one pooled campaign budget Meta wants the strategy on the CAMPAIGN; otherwise on each ad set. The amount or floor always goes on the ad set.
const campaignParams = (draft) => {
  if (draft.budgetStrategy !== 'CBO' || !draft.bidStrategy || draft.bidStrategy === 'HIGHEST_VOLUME') return {};
  return {
    bid_strategy: STRATEGIES[draft.bidStrategy].meta,
    // a minimum return is a floor Meta needs to see where the strategy is set
    ...(draft.bidStrategy === 'RETURN_TARGET' ? { bid_constraints: JSON.stringify({ roas_average_floor: Math.round(Number(draft.roasFloor) * 10000) }) } : {}),
  };
};

const adSetParams = (draft, { optimizationGoal }) => {
  const key = STRATEGIES[draft.bidStrategy] ? draft.bidStrategy : 'HIGHEST_VOLUME';
  const isCbo = draft.budgetStrategy === 'CBO';
  const params = {};
  if (key === 'HIGHEST_VOLUME') params.bid_strategy = STRATEGIES.HIGHEST_VOLUME.meta; // sent as before, on both budget styles
  else {
    if (!isCbo) params.bid_strategy = STRATEGIES[key].meta;
    if (key === 'RETURN_TARGET') params.bid_constraints = JSON.stringify({ roas_average_floor: Math.round(Number(draft.roasFloor) * 10000) }); // Meta scales the floor by 10000
    else params.bid_amount = Math.round(Number(draft.bidAmount) * 100); // smallest currency unit
  }
  const window = ATTRIBUTION[draft.attributionWindow];
  if (window && window.spec && CONVERSION_GOALS.includes(optimizationGoal)) params.attribution_spec = JSON.stringify(window.spec);
  return params;
};

// The backstop before the real call: everything about to be sent is internally consistent. Returns a problem sentence or null.
const findConfigProblem = (draft, { optimizationGoal }) => {
  const key = draft.bidStrategy || 'HIGHEST_VOLUME';
  if (!STRATEGIES[key]) return `The bidding choice "${key}" is not one this app can send to Meta.`;
  if (key === 'COST_TARGET' || key === 'BID_CAP') {
    if (!(Number(draft.bidAmount) > 0)) return `${STRATEGIES[key].label} needs an amount, and this campaign has none.`;
    if (!COST_GOALS.includes(optimizationGoal)) return `${STRATEGIES[key].label} cannot be used when the campaign is optimised for ${optimizationGoal}.`;
  }
  if (key === 'RETURN_TARGET') {
    if (!(Number(draft.roasFloor) > 0)) return 'A return target needs a return to aim for, and this campaign has none.';
    if (draft.objective !== 'OUTCOME_SALES' || optimizationGoal !== 'VALUE') return 'A return target needs a sales campaign optimised for purchase value.';
  }
  return null;
};

module.exports = { STRATEGIES, STRATEGY_KEYS, AI_STRATEGIES, ATTRIBUTION, ATTRIBUTION_KEYS, CONVERSION_GOALS, COST_GOALS, MIN_RESULTS, COST_TARGET_MARGIN, ROAS_FLOOR_SHARE, MIN_RESULTS_PER_DAY, MIN_RUN_DAYS, choose, checkPersonChoice, campaignParams, adSetParams, findConfigProblem };
