// Goal-driven bidding for Google campaigns.
//
// The old logic was one question - "does the account have conversion tracking?" -
// answered yes -> Maximize Conversions, no -> Maximize Clicks. That ignores what the
// business is trying to achieve, whether a conversion action is actually enabled and
// primary, how much conversion history exists, whether conversions carry values, and
// whether the budget can support the strategy. This decides from all of those.
//
// Every rule below is grounded in Google's own published guidance, and the numbers are
// only the ones Google publishes (see THRESHOLDS). Where a rule is this app's own
// judgement rather than Google's, the comment says so.

const MICROS = 1_000_000;

const GOALS = {
  TRAFFIC: { label: 'Traffic', description: 'Get people to the website' },
  LEADS: { label: 'Leads', description: 'Sign-ups, enquiries, bookings, calls' },
  SALES: { label: 'Sales', description: 'Get purchases / orders' },
  REVENUE: { label: 'Revenue', description: 'Maximize the money sales bring in' },
  PROFIT: { label: 'Profit', description: 'Maximize profit, not just revenue' },
};

const STRATEGIES = {
  MAXIMIZE_CLICKS: 'Maximize Clicks',
  MAXIMIZE_CONVERSIONS: 'Maximize Conversions',
  MAXIMIZE_CONVERSION_VALUE: 'Maximize Conversion Value',
};

const THRESHOLDS = {
  // Google recommends about 30 conversions in the last 30 days before using a Target CPA.
  TARGET_CPA_MIN_CONVERSIONS: 30,
  // Google's Smart Bidding guide states a minimum of 15 conversions in a 30-day period for Target ROAS.
  TARGET_ROAS_MIN_CONVERSIONS: 15,
  // Google's API docs: set an average daily budget of at least 3x your CPA.
  BUDGET_CPA_MULTIPLE: 3,
};

const TRACKING_NOT_SET_UP = ['NOT_CONVERSION_TRACKED', 'UNSPECIFIED', 'UNKNOWN'];
const num = (v) => Number(v || 0);
const money = (units, currency) => `${Number(units).toFixed(2)} ${currency || ''}`.trim();

// -------------------------------------------------------------------- signals

// Reads what the account can actually support. `post` runs a GAQL query and resolves to the response body.
// Returns null when the account's conversion SETUP can't be read - the caller must not guess in that case
// (the old code silently fell back to Maximize Clicks on any error, turning a transient failure into a
// wrong strategy). A failed METRICS query is survivable: strategies still work, targets just aren't set.
const fetchBiddingSignals = async (post) => {
  let trackingStatus;
  let primaryActions;
  try {
    const [tracking, actions] = await Promise.all([
      post({ query: 'SELECT customer.conversion_tracking_setting.conversion_tracking_status FROM customer' }),
      post({
        query:
          "SELECT conversion_action.id, conversion_action.name, conversion_action.category, conversion_action.type, conversion_action.primary_for_goal, conversion_action.value_settings.default_value, conversion_action.value_settings.always_use_default_value FROM conversion_action WHERE conversion_action.status = 'ENABLED'",
      }),
    ]);
    trackingStatus = tracking.results?.[0]?.customer?.conversionTrackingSetting?.conversionTrackingStatus || null;
    primaryActions = (actions.results || [])
      .map((r) => r.conversionAction)
      // primary_for_goal defaults to true when unset (Google's field docs) - only an explicit false excludes it.
      .filter((a) => a && a.primaryForGoal !== false)
      .map((a) => ({
        id: String(a.id),
        name: a.name || null,
        category: a.category || null,
        defaultValue: num(a.valueSettings?.defaultValue),
        // Proto3 omits a false boolean, so absent means false: event-supplied values are used.
        alwaysUseDefaultValue: a.valueSettings?.alwaysUseDefaultValue === true,
      }));
  } catch (err) {
    return null;
  }

  let conversions30 = 0;
  let conversionsValue30 = 0;
  let costMicros30 = 0;
  let metricsUnavailable = false;
  try {
    const metrics = await post({
      query: 'SELECT metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date DURING LAST_30_DAYS',
    });
    for (const row of metrics.results || []) {
      conversions30 += num(row.metrics?.conversions);
      conversionsValue30 += num(row.metrics?.conversionsValue);
      costMicros30 += num(row.metrics?.costMicros);
    }
  } catch (err) {
    metricsUnavailable = true;
  }

  return {
    trackingSetUp: trackingStatus ? !TRACKING_NOT_SET_UP.includes(trackingStatus) : null,
    primaryActions,
    conversions30,
    conversionsValue30,
    costMicros30,
    metricsUnavailable,
  };
};

// Once a person has chosen which conversion action(s) a campaign optimizes toward, the strategy should be judged on THOSE
// actions' history - not the whole account's, which mixes in conversions the campaign will never chase. Conversion volume and
// value come from the chosen actions (already read by the conversion setup); spend can't be split by conversion action in
// Google's reporting, so it is the account's total - which makes cost-per-conversion an UPPER bound when the account also
// spends toward other goals. Said plainly in the reasoning, and it errs toward a looser target, not a tighter one.
const signalsFromSelection = ({ selected, costMicros30, costBasis = 'account', trackingStatus, metricsUnavailable }) => ({
  trackingSetUp: trackingStatus ? !TRACKING_NOT_SET_UP.includes(trackingStatus) : null,
  primaryActions: selected.map((a) => ({ id: String(a.id), name: a.name || null, category: a.category || null, defaultValue: num(a.defaultValue), alwaysUseDefaultValue: a.alwaysUseDefaultValue === true })),
  conversions30: selected.reduce((sum, a) => sum + num(a.conversions30), 0),
  conversionsValue30: selected.reduce((sum, a) => sum + num(a.value30), 0),
  costMicros30: num(costMicros30),
  metricsUnavailable: !!metricsUnavailable,
  scoped: true,
  costBasis, // 'campaigns' = spend of the campaigns that recorded the chosen action's conversions; 'account' = the whole account
});

// Spend can't be split by conversion action in Google's reporting, so "what did this action's conversions cost" can only be
// approximated. The whole account's spend (below) is the loosest bound. A tighter one: only the spend of the campaigns that actually
// recorded one of the chosen actions' conversions in the last 30 days - a campaign that never produced one can't be why its cost
// per conversion is what it is. Still an upper bound if those campaigns also chase other goals. Returns null if neither can be read.
const fetchScopedCost = async (post, actionIds) => {
  const wanted = new Set((actionIds || []).map(String));
  try {
    const [conv, cost] = await Promise.all([
      post({ query: 'SELECT campaign.id, segments.conversion_action, metrics.all_conversions FROM campaign WHERE segments.date DURING LAST_30_DAYS' }),
      post({ query: 'SELECT campaign.id, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_30_DAYS' }),
    ]);
    const recorded = new Set();
    for (const row of conv.results || []) {
      const id = String(row.segments?.conversionAction || '').split('/').pop();
      if (wanted.has(id) && num(row.metrics?.allConversions) > 0) recorded.add(String(row.campaign?.id));
    }
    if (recorded.size > 0) {
      const spend = (cost.results || []).filter((r) => recorded.has(String(r.campaign?.id))).reduce((sum, r) => sum + num(r.metrics?.costMicros), 0);
      if (spend > 0) return { costMicros30: spend, costBasis: 'campaigns' };
    }
  } catch (err) {
    /* fall through to the account-wide figure */
  }
  const total = await fetchAccountCost30(post);
  return total == null ? null : { costMicros30: total, costBasis: 'account' };
};

// The account's total spend over the last 30 days. Returns null if it can't be read.
const fetchAccountCost30 = async (post) => {
  try {
    const body = await post({ query: 'SELECT metrics.cost_micros FROM customer WHERE segments.date DURING LAST_30_DAYS' });
    return (body.results || []).reduce((sum, row) => sum + num(row.metrics?.costMicros), 0);
  } catch (err) {
    return null;
  }
};

const derive = (signals) => {
  if (!signals) return null;
  const hasPrimaryAction = signals.primaryActions.length > 0;
  // Tracking "set up" is account-level; it says nothing about whether there is an ENABLED PRIMARY action
  // to optimize toward. Both are required.
  const canOptimizeForConversions = signals.trackingSetUp !== false && hasPrimaryAction;
  const valueTracked = signals.conversionsValue30 > 0;
  const valueConfigured = signals.primaryActions.some((a) => a.defaultValue > 0);
  const averageCpa = signals.conversions30 > 0 && signals.costMicros30 > 0 ? signals.costMicros30 / MICROS / signals.conversions30 : null;
  const roas = signals.costMicros30 > 0 && signals.conversionsValue30 > 0 ? signals.conversionsValue30 / (signals.costMicros30 / MICROS) : null;
  return {
    hasPrimaryAction,
    canOptimizeForConversions,
    valueTracked,
    valueConfigured,
    valueAvailable: valueTracked || valueConfigured,
    // Every primary action reports its fixed default value, so values can't differ between conversions.
    // (Settings alone can't prove values DO vary when the flag is off - only that they can.)
    constantValuesOnly: hasPrimaryAction && signals.primaryActions.every((a) => a.alwaysUseDefaultValue),
    averageCpa,
    roas,
  };
};

const snapshot = (signals, d) =>
  signals
    ? {
        trackingSetUp: signals.trackingSetUp,
        primaryConversionActions: signals.primaryActions.length,
        conversionsLast30Days: Math.round(signals.conversions30 * 100) / 100,
        conversionValueLast30Days: Math.round(signals.conversionsValue30 * 100) / 100,
        spendLast30Days: Math.round((signals.costMicros30 / MICROS) * 100) / 100,
        averageCpa: d.averageCpa != null ? Math.round(d.averageCpa * 100) / 100 : null,
        returnOnAdSpend: d.roas != null ? Math.round(d.roas * 100) / 100 : null,
        valueAvailable: d.valueAvailable,
        constantValuesOnly: d.constantValuesOnly,
        metricsUnavailable: signals.metricsUnavailable,
        scopedToChosenAction: !!signals.scoped,
        costBasis: signals.scoped ? signals.costBasis || 'account' : null,
      }
    : null;

// ------------------------------------------------------------------- decision

const block = (reason, fix, extra = {}) => ({ reason, fix, ...extra });

// Pure: the same inputs always give the same answer, and nothing here talks to Google.
//   goal         TRAFFIC | LEADS | SALES | REVENUE | PROFIT
//   campaignType SEARCH | PERFORMANCE_MAX
//   signals      from fetchBiddingSignals (null = couldn't be read)
//   override     optional explicit strategy; validated against the same hard prerequisites,
//                never silently replaced
const decideBiddingStrategy = ({ goal, campaignType = 'SEARCH', signals, dailyBudget, currency, override = null }) => {
  const rationale = [];
  const warnings = [];
  const goalLabel = GOALS[goal]?.label || goal;
  const d = derive(signals);
  const isPmax = campaignType === 'PERFORMANCE_MAX';
  const result = (o) => ({
    goal,
    campaignType,
    strategy: null,
    target: null,
    degraded: false,
    overridden: false,
    recommendedStrategy: null,
    blocked: null,
    rationale,
    warnings,
    signals: snapshot(signals, d),
    ...o,
  });

  if (!GOALS[goal]) return result({ blocked: block(`"${goal}" isn't a known goal.`, `Choose one of: ${Object.keys(GOALS).join(', ')}.`) });

  const noSignals = () =>
    block(
      "Couldn't read this Google Ads account's conversion setup just now, so the bidding strategy can't be chosen safely.",
      'Try again in a moment.',
      { retryable: true }
    );

  // ---- what the goal calls for (may be blocked) ----
  const recommend = () => {
    if (goal === 'TRAFFIC') {
      if (isPmax) {
        // Performance Max has no clicks strategy. Rather than refusing, the recommendation is adjusted to the closest thing it does support, and the draft says so.
        if (!d) return { blocked: noSignals() };
        if (!d.canOptimizeForConversions) {
          return {
            blocked: block(
              "Performance Max can't bid for clicks - it only supports Maximize Conversions and Maximize Conversion Value - and this Google Ads account has no enabled primary conversion action for it to optimize toward.",
              'Build a Search campaign for a traffic goal, or set up conversion tracking in Google Ads first (Goals → Conversions).'
            ),
          };
        }
        return {
          strategy: 'MAXIMIZE_CONVERSIONS',
          why: ["Your goal is website traffic, but Performance Max can't bid for clicks - it only supports Maximize Conversions and Maximize Conversion Value. So the recommendation is adjusted to Maximize Conversions: Google spends toward people likely to take an action on your site, which still brings visitors."],
          warn: ["This campaign optimizes for conversions, not clicks, so expect fewer and costlier clicks than a Search campaign. If pure website traffic is the aim, a Search campaign is the better fit."],
        };
      }
      return { strategy: 'MAXIMIZE_CLICKS', why: ["Your goal is website traffic, so this bids for as many clicks as possible within your budget (Maximize Clicks) - the strategy Google recommends when traffic, rather than direct conversions, is the primary goal."] };
    }

    if (!d) return { blocked: noSignals() };
    const needsValue = goal === 'REVENUE' || goal === 'PROFIT';

    if (!d.canOptimizeForConversions) {
      const missing = 'this Google Ads account has no enabled primary conversion action, so there is nothing for Google to optimize toward';
      if (isPmax) {
        return { blocked: block(`Performance Max optimizes toward conversions, but ${missing}.`, 'Set up conversion tracking in Google Ads first, or build a Search campaign instead.') };
      }
      if (needsValue) {
        return { blocked: block(`Optimizing for ${goalLabel.toLowerCase()} needs conversion tracking with values, but ${missing}.`, 'Set up a purchase conversion action with a value in Google Ads first.') };
      }
      return {
        strategy: 'MAXIMIZE_CLICKS',
        degraded: true,
        why: [`This account has no enabled primary conversion action, so there is nothing to optimize ${goalLabel.toLowerCase()} toward yet. Until there is, this bids for clicks (Maximize Clicks) so the campaign can still bring traffic and start gathering data.`],
        warn: [`Your goal is ${goalLabel}, but this campaign can't optimize for it yet. Set up conversion tracking in Google Ads, then generate a new draft - the strategy will then switch to ${goal === 'SALES' && d.valueAvailable ? STRATEGIES.MAXIMIZE_CONVERSION_VALUE : STRATEGIES.MAXIMIZE_CONVERSIONS}.`],
      };
    }

    if (needsValue && !d.valueAvailable) {
      return {
        blocked: block(
          `Optimizing for ${goalLabel.toLowerCase()} needs conversion values, but none were found: no conversion value was recorded in the last 30 days, and none of this account's primary conversion actions has a default value.`,
          `Add a value to your purchase conversion action (or pass the transaction value from your website), then try again. Choose "Leads" instead if you only need to count conversions.`
        ),
      };
    }

    const valueStrategy = needsValue || (goal === 'SALES' && d.valueAvailable && !d.constantValuesOnly);
    if (valueStrategy) {
      const why = [`Your goal is ${goalLabel.toLowerCase()}, so this bids to get the most conversion value within your budget (Maximize Conversion Value) - it can bid more for searches likely to lead to a higher-value conversion.`];
      const warn = [];
      if (d.constantValuesOnly) warn.push('Every primary conversion action reports a fixed default value, so conversions all look equally valuable and this will behave like conversion counting. Pass real transaction values for it to prioritize bigger sales.');
      if (!d.valueTracked) warn.push('No conversion value was recorded in the last 30 days (values are configured but have not been seen yet). Google advises waiting a conversion cycle or two once values start being reported before relying on value bidding.');
      if (goal === 'PROFIT') {
        warn.push(
          'Google optimizes the conversion VALUE you report. For this to maximize profit rather than revenue, the value sent with each conversion must be the profit (margin) on that sale - this app cannot verify what your values represent. (Google also has a native gross-profit optimization, but it needs product-feed cost-of-goods data and cart-data conversions, for Shopping and retail Performance Max.)'
        );
      }
      return { strategy: 'MAXIMIZE_CONVERSION_VALUE', why, warn };
    }

    const why = [
      goal === 'SALES'
        ? `Your goal is sales${d.valueAvailable && d.constantValuesOnly ? ', but every conversion action reports the same fixed value, so value bidding would add nothing' : ' and this account has no varying conversion values to optimize for'} - so this bids to get the most conversions within your budget (Maximize Conversions).`
        : `Your goal is ${goalLabel.toLowerCase()}, so this bids to get the most conversions within your budget (Maximize Conversions).`,
    ];
    const warn = [];
    if (goal === 'SALES' && !d.valueAvailable) warn.push('Set up purchase values on your conversion action so Google can optimize for what each sale is worth, not just how many there are.');
    return { strategy: 'MAXIMIZE_CONVERSIONS', why, warn };
  };

  // ---- hard prerequisites for an explicitly chosen strategy ----
  const checkChoice = (strategy) => {
    if (!STRATEGIES[strategy]) return block(`"${strategy}" isn't a supported bidding strategy.`, `Choose one of: ${Object.values(STRATEGIES).join(', ')}.`);
    if (strategy === 'MAXIMIZE_CLICKS') {
      return isPmax ? block("Performance Max can't use Maximize Clicks.", 'Choose Maximize Conversions or Maximize Conversion Value, or build a Search campaign.') : null;
    }
    if (!d) return noSignals();
    if (!d.canOptimizeForConversions) return block(`${STRATEGIES[strategy]} needs an enabled primary conversion action, and this account has none.`, 'Set up conversion tracking in Google Ads first.');
    if (strategy === 'MAXIMIZE_CONVERSION_VALUE' && !d.valueAvailable) return block('Maximize Conversion Value needs conversion values, and none were found on this account.', 'Add a value to your conversion action, or choose Maximize Conversions.');
    return null;
  };

  const rec = recommend();
  let chosen = rec;
  let overridden = false;
  if (override && override !== rec.strategy) {
    const problem = checkChoice(override);
    if (problem) return result({ blocked: problem });
    chosen = { strategy: override, why: [`You chose ${STRATEGIES[override]}${rec.strategy ? ` (the platform's recommendation for ${goalLabel} was ${STRATEGIES[rec.strategy]})` : ' for this goal'}.`], warn: [] };
    overridden = true;
    const ideal = goal === 'TRAFFIC' ? 'MAXIMIZE_CLICKS' : goal === 'LEADS' ? 'MAXIMIZE_CONVERSIONS' : 'MAXIMIZE_CONVERSION_VALUE';
    if (override !== ideal && goal !== 'SALES') chosen.warn.push(`${STRATEGIES[override]} doesn't directly optimize for ${goalLabel.toLowerCase()}.`);
  }
  if (chosen.blocked) return result({ blocked: chosen.blocked });

  rationale.push(...(chosen.why || []));
  warnings.push(...(chosen.warn || []));
  const strategy = chosen.strategy;

  // ---- targets: only with enough real history, never invented ----
  let target = null;
  if (d && (strategy === 'MAXIMIZE_CONVERSIONS' || strategy === 'MAXIMIZE_CONVERSION_VALUE') && signals) {
    const isCpa = strategy === 'MAXIMIZE_CONVERSIONS';
    const need = isCpa ? THRESHOLDS.TARGET_CPA_MIN_CONVERSIONS : THRESHOLDS.TARGET_ROAS_MIN_CONVERSIONS;
    const n = Math.round(signals.conversions30);
    const budgetFloor = d.averageCpa != null ? d.averageCpa * THRESHOLDS.BUDGET_CPA_MULTIPLE : null;
    const scoped = !!signals.scoped;
    const who = scoped ? 'The conversion action you chose recorded' : 'This account recorded';
    if (signals.metricsUnavailable) {
      warnings.push("Recent performance couldn't be read, so no target is set - the campaign will simply maximize within your budget.");
    } else if (n === 0) {
      warnings.push(
        scoped
          ? 'The conversion action you chose recorded no conversions in the last 30 days, so Google has little to learn from. Expect a slow start, and check that its tag or import is working.'
          : 'This account recorded no conversions in the last 30 days, so Google has little to learn from. Expect a slow start, and check that the conversion tag is firing.'
      );
    } else if (n < need) {
      rationale.push(
        isCpa
          ? `${who} ${n} conversion${n === 1 ? '' : 's'} in the last 30 days; Google recommends about ${need} before adding a cost-per-conversion target, so none is set and the campaign is left to learn.`
          : `${who} ${n} conversion${n === 1 ? '' : 's'} in the last 30 days; Google's minimum for a Target ROAS is ${need}, so none is set and the campaign is left to learn.`
      );
    } else if (budgetFloor != null && Number(dailyBudget) < budgetFloor) {
      rationale.push(`The daily budget (${money(dailyBudget, currency)}) is below 3x this account's average cost per conversion (${money(budgetFloor, currency)}) - Google's guidance for conversion bidding - so no target is set. A tight budget already limits how many conversions Google can find, and a target on top would limit them further.`);
      warnings.push(`Consider a daily budget of at least ${money(budgetFloor, currency)} (3x your ${money(d.averageCpa, currency)} average cost per conversion) so conversion bidding has room to work.`);
    } else if (isCpa && d.averageCpa) {
      target = { type: 'CPA', micros: Math.round(d.averageCpa * MICROS) };
      rationale.push(
        scoped && signals.costBasis === 'campaigns'
          ? `The campaigns that recorded this action's conversions spent ${money(signals.costMicros30 / MICROS, currency)} over the last 30 days; divided by the chosen action's ${n} conversions that comes to ${money(d.averageCpa, currency)} per conversion (an upper bound if those campaigns also chase other goals). That figure is used as the Target CPA - the starting target Google itself recommends - so cost per conversion stays near what you already get instead of demanding a change.`
          : scoped
          ? `This account's spend over the last 30 days divided by the chosen action's ${n} conversions comes to ${money(d.averageCpa, currency)} per conversion (an upper bound if the account also spends toward other goals). That figure is used as the Target CPA - the starting target Google itself recommends - so cost per conversion stays near what you already get instead of demanding a change.`
          : `This account averaged ${money(d.averageCpa, currency)} per conversion over the last 30 days (${n} conversions). That average is used as the Target CPA - the starting target Google itself recommends - so cost per conversion stays near what you already get instead of demanding a change.`
      );
    } else if (!isCpa && d.roas && signals.conversionsValue30 > 0) {
      target = { type: 'ROAS', value: Math.round(d.roas * 100) / 100 };
      rationale.push(
        scoped && signals.costBasis === 'campaigns'
          ? `The chosen action recorded ${money(signals.conversionsValue30, currency)} in conversion value over the last 30 days against ${money(signals.costMicros30 / MICROS, currency)} spent by the campaigns that recorded it (${n} conversions) - a return of ${target.value}x (a lower bound if those campaigns also chase other goals). That observed return is used as the Target ROAS, so bidding stays near what you already earn instead of demanding more.`
          : scoped
          ? `The chosen action recorded ${money(signals.conversionsValue30, currency)} in conversion value over the last 30 days against ${money(signals.costMicros30 / MICROS, currency)} of account spend (${n} conversions) - a return of ${target.value}x (a lower bound if the account also spends toward other goals). That observed return is used as the Target ROAS, so bidding stays near what you already earn instead of demanding more.`
          : `Over the last 30 days this account earned ${money(signals.conversionsValue30, currency)} in conversion value on ${money(signals.costMicros30 / MICROS, currency)} of spend (${n} conversions) - a return of ${target.value}x. That observed return is used as the Target ROAS, so bidding stays near what you already earn instead of demanding more.`
      );
    }
    if (!target && budgetFloor != null && Number(dailyBudget) < budgetFloor && n >= need) {
      /* already explained above */
    } else if (!target && budgetFloor != null && Number(dailyBudget) < budgetFloor && n < need) {
      warnings.push(`The daily budget (${money(dailyBudget, currency)}) is also below 3x this account's average cost per conversion (${money(budgetFloor, currency)}), which Google advises for conversion bidding.`);
    }
  }
  if (strategy === 'MAXIMIZE_CLICKS' && !chosen.degraded) {
    warnings.push("Maximize Clicks doesn't consider whether a click leads to a conversion, and no maximum CPC cap is set, so some clicks can cost more than others. Once conversion tracking is in place, choose Leads or Sales to bid for results instead.");
  }

  return result({ strategy, target, degraded: !!chosen.degraded, overridden, recommendedStrategy: rec.strategy || null });
};

// --------------------------------------------------------------- to Google

// The campaign bidding fields Google actually accepts. Maximize Clicks is TargetSpend in the API
// (Google's own samples create it with target_spend); there is no maximize_clicks campaign field, so the
// old code's `maximizeClicks: {}` was an unrecognized field. Targets are optional fields ON the maximize
// strategies (Target CPA / Target ROAS are no longer standalone strategies).
const toCampaignBidding = (bidding) => {
  if (!bidding?.strategy) return null;
  switch (bidding.strategy) {
    case 'MAXIMIZE_CLICKS':
      return { targetSpend: {} };
    case 'MAXIMIZE_CONVERSIONS':
      return { maximizeConversions: bidding.target?.type === 'CPA' ? { targetCpaMicros: String(bidding.target.micros) } : {} };
    case 'MAXIMIZE_CONVERSION_VALUE':
      return { maximizeConversionValue: bidding.target?.type === 'ROAS' ? { targetRoas: bidding.target.value } : {} };
    default:
      return null;
  }
};

module.exports = {
  GOALS,
  STRATEGIES,
  THRESHOLDS,
  fetchBiddingSignals,
  signalsFromSelection,
  fetchAccountCost30,
  fetchScopedCost,
  decideBiddingStrategy,
  toCampaignBidding,
};
