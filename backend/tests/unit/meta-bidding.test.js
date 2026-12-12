// How a Meta campaign bids: what the AI may ask for, what the account's own results allow, and exactly what is sent to Meta.
require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../../src/services/metaBidding');
const lang = require('../../src/services/metaLanguages.service');
const links = require('../../src/services/carouselCardLinks.service');

const good = { days: 30, spend: 3000, results: 60, revenue: 12000, reportedOrders: 40 };
const sales = (over = {}) => ({ objective: 'OUTCOME_SALES', optimizationGoal: 'OFFSITE_CONVERSIONS', requested: { goal: 'COST_TARGET' }, currency: 'INR', dailyBudgetPerAdSet: 500, runDays: 14, ...over });

describe('choosing how to bid', () => {
  test('nothing asked, or highest volume asked: highest volume, no number, a plain reason', () => {
    for (const requested of [undefined, {}, { goal: 'HIGHEST_VOLUME' }, { goal: 'BID_CAP' }, { goal: 'nonsense' }]) {
      const r = m.choose(sales({ requested }), good);
      assert.equal(r.strategy, 'HIGHEST_VOLUME'); assert.equal(r.bidAmount, null); assert.equal(r.roasFloor, null);
    }
  });
  test('the AI can never get a bid cap, whatever it writes', () => {
    assert.equal(m.choose(sales({ requested: { goal: 'BID_CAP' } }), good).strategy, 'HIGHEST_VOLUME');
  });
  test('a cost target is the account\'s own average cost per result plus a margin, rounded up to the cent', () => {
    const r = m.choose(sales(), good); // 3000 / 60 = 50 -> 55
    assert.equal(r.strategy, 'COST_TARGET'); assert.equal(r.bidAmount, 55);
    assert.match(r.lines[0], /55(\.00)? INR/); assert.match(r.lines[0], /60 results/); assert.match(r.lines[0], /does not guarantee/);
    assert.equal(m.choose(sales(), { ...good, spend: 1000, results: 30 }).bidAmount, 36.67); // 33.33 * 1.1 = 36.666 -> 36.67
  });
  test('too little history, an unreadable account, or no spend each stay on highest volume and say why', () => {
    for (const [signals, pattern] of [[{ ...good, results: 14 }, /about 15 results.*has 14/], [null, /could not be read/], [{ ...good, spend: 0 }, /about 15 results/]]) {
      const r = m.choose(sales(), signals);
      assert.equal(r.strategy, 'HIGHEST_VOLUME'); assert.equal(r.bidAmount, null); assert.match(r.lines[0], pattern); assert.match(r.lines[0], /stays on Highest volume/); assert.equal(r.source, 'rules');
    }
  });
  test('a budget too small for a couple of results a day, and a run shorter than three days, stay on highest volume', () => {
    assert.match(m.choose(sales({ dailyBudgetPerAdSet: 100 }), good).lines[0], /less than 2 results a day/);
    assert.match(m.choose(sales({ runDays: 2 }), good).lines[0], /at least 3 days/);
    assert.equal(m.choose(sales({ dailyBudgetPerAdSet: null }), good).strategy, 'COST_TARGET', 'a budget that cannot be told (a pooled one) is not held against it');
  });
  test('goals that do not count one result at a time cannot take a cost target', () => {
    for (const g of ['REACH', 'POST_ENGAGEMENT', 'IMPRESSIONS']) assert.equal(m.choose(sales({ objective: 'OUTCOME_AWARENESS', optimizationGoal: g }), good).strategy, 'HIGHEST_VOLUME');
    assert.equal(m.choose(sales({ objective: 'OUTCOME_TRAFFIC', optimizationGoal: 'LINK_CLICKS' }), good).strategy, 'COST_TARGET');
  });
  test('a return target: sales only, needs reported orders and revenue, floor at 80% of the real return, goal becomes VALUE', () => {
    const r = m.choose(sales({ requested: { goal: 'RETURN_TARGET' } }), good); // 12000 / 3000 = 4.0 -> 3.2
    assert.equal(r.strategy, 'RETURN_TARGET'); assert.equal(r.roasFloor, 3.2); assert.equal(r.optimizationGoal, 'VALUE'); assert.equal(r.bidAmount, null);
    assert.equal(m.choose(sales({ objective: 'OUTCOME_TRAFFIC', optimizationGoal: 'LINK_CLICKS', requested: { goal: 'RETURN_TARGET' } }), good).strategy, 'HIGHEST_VOLUME');
    const noOrders = m.choose(sales({ requested: { goal: 'RETURN_TARGET' } }), { ...good, reportedOrders: 3 });
    assert.equal(noOrders.strategy, 'HIGHEST_VOLUME'); assert.match(noOrders.lines[0], /only 3 of the 15 needed/); assert.equal(noOrders.optimizationGoal, 'OFFSITE_CONVERSIONS');
    assert.equal(m.choose(sales({ requested: { goal: 'RETURN_TARGET' } }), { ...good, revenue: 0 }).strategy, 'HIGHEST_VOLUME');
    assert.equal(m.choose(sales({ requested: { goal: 'RETURN_TARGET' } }), { ...good, revenue: 100, spend: 3000 }).roasFloor, 0.1, 'never below 0.1');
  });
  test('the conversion window is kept only for a conversion goal', () => {
    assert.equal(m.choose(sales({ requested: {}, attributionWindow: 'ONE_DAY_CLICK' }), good).attributionWindow, 'ONE_DAY_CLICK');
    assert.equal(m.choose(sales({ requested: {}, attributionWindow: 'NOPE' }), good).attributionWindow, null);
    const traffic = m.choose(sales({ objective: 'OUTCOME_TRAFFIC', optimizationGoal: 'LINK_CLICKS', requested: {}, attributionWindow: 'SEVEN_DAY_CLICK' }), good);
    assert.equal(traffic.attributionWindow, null); assert.ok(traffic.lines.some((l) => /only applies/.test(l)));
  });
});

describe('a person\'s own choice', () => {
  const ok = (over) => m.checkPersonChoice({ strategy: 'COST_TARGET', bidAmount: 40, objective: 'OUTCOME_SALES', optimizationGoal: 'OFFSITE_CONVERSIONS', dailyBudgetPerAdSet: 500, currency: 'INR', ...over });
  test('valid choices pass, rounded', () => {
    assert.deepEqual(ok({ bidAmount: '40.456' }).ok, { strategy: 'COST_TARGET', bidAmount: 40.46, roasFloor: null });
    assert.deepEqual(ok({ strategy: 'BID_CAP', bidAmount: 12 }).ok, { strategy: 'BID_CAP', bidAmount: 12, roasFloor: null });
    assert.deepEqual(ok({ strategy: 'RETURN_TARGET', roasFloor: 2.5 }).ok, { strategy: 'RETURN_TARGET', bidAmount: null, roasFloor: 2.5 });
    assert.deepEqual(ok({ strategy: 'HIGHEST_VOLUME', bidAmount: 99 }).ok, { strategy: 'HIGHEST_VOLUME', bidAmount: null, roasFloor: null });
  });
  test('each mistake is refused in words', () => {
    for (const [over, pattern] of [
      [{ bidAmount: 0 }, /Enter the cost per result/], [{ bidAmount: -5 }, /Enter the cost/], [{ bidAmount: 'abc' }, /Enter the cost/], [{ bidAmount: 2000000 }, /too large/],
      [{ bidAmount: 900 }, /more than the whole daily budget/], [{ strategy: 'BID_CAP', bidAmount: null }, /most you would bid/],
      [{ strategy: 'RETURN_TARGET', roasFloor: 0 }, /between 0.1 and 100/], [{ strategy: 'RETURN_TARGET', roasFloor: 500 }, /between 0.1 and 100/],
      [{ strategy: 'RETURN_TARGET', roasFloor: 2, objective: 'OUTCOME_TRAFFIC' }, /only applies to sales/], [{ optimizationGoal: 'REACH' }, /Highest volume is the only choice/], [{ strategy: 'MAGIC' }, /Choose how/],
    ]) assert.match(ok(over).problem, pattern, JSON.stringify(over));
  });
});

describe('exactly what goes to Meta', () => {
  const draft = (over) => ({ bidStrategy: 'HIGHEST_VOLUME', budgetStrategy: 'ABO', bidAmount: null, roasFloor: null, attributionWindow: null, objective: 'OUTCOME_SALES', ...over });
  test('highest volume is sent as it always was', () => {
    assert.deepEqual(m.adSetParams(draft(), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), { bid_strategy: 'LOWEST_COST_WITHOUT_CAP' });
    assert.deepEqual(m.adSetParams(draft({ budgetStrategy: 'CBO' }), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), { bid_strategy: 'LOWEST_COST_WITHOUT_CAP' });
    assert.deepEqual(m.campaignParams(draft({ budgetStrategy: 'CBO' })), {});
  });
  test('a cost target: the strategy on each ad set (separate budgets), the amount in the smallest currency unit', () => {
    const d = draft({ bidStrategy: 'COST_TARGET', bidAmount: '55.00' });
    assert.deepEqual(m.adSetParams(d, { optimizationGoal: 'OFFSITE_CONVERSIONS' }), { bid_strategy: 'COST_CAP', bid_amount: 5500 });
    assert.deepEqual(m.campaignParams(d), {});
    assert.equal(m.adSetParams(draft({ bidStrategy: 'BID_CAP', bidAmount: 12.34 }), { optimizationGoal: 'LINK_CLICKS' }).bid_amount, 1234);
  });
  test('under one pooled budget the strategy goes on the campaign and the ad set keeps only the amount', () => {
    const d = draft({ bidStrategy: 'COST_TARGET', bidAmount: 55, budgetStrategy: 'CBO' });
    assert.deepEqual(m.campaignParams(d), { bid_strategy: 'COST_CAP' });
    assert.deepEqual(m.adSetParams(d, { optimizationGoal: 'OFFSITE_CONVERSIONS' }), { bid_amount: 5500 });
  });
  test('a return target: the floor scaled by 10000, no amount, on the ad set (and the campaign when pooled)', () => {
    const d = draft({ bidStrategy: 'RETURN_TARGET', roasFloor: '1.50' });
    assert.deepEqual(m.adSetParams(d, { optimizationGoal: 'VALUE' }), { bid_strategy: 'LOWEST_COST_WITH_MIN_ROAS', bid_constraints: '{"roas_average_floor":15000}' });
    assert.deepEqual(m.campaignParams({ ...d, budgetStrategy: 'CBO' }), { bid_strategy: 'LOWEST_COST_WITH_MIN_ROAS', bid_constraints: '{"roas_average_floor":15000}' });
  });
  test('the conversion window is sent only for a conversion goal', () => {
    const d = draft({ attributionWindow: 'SEVEN_DAY_CLICK_ONE_DAY_VIEW' });
    assert.equal(m.adSetParams(d, { optimizationGoal: 'OFFSITE_CONVERSIONS' }).attribution_spec, '[{"event_type":"CLICK_THROUGH","window_days":7},{"event_type":"VIEW_THROUGH","window_days":1}]');
    assert.ok(!('attribution_spec' in m.adSetParams(d, { optimizationGoal: 'LINK_CLICKS' })));
  });
  test('the backstop refuses anything inconsistent before Meta is asked', () => {
    assert.equal(m.findConfigProblem(draft(), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), null);
    assert.match(m.findConfigProblem(draft({ bidStrategy: 'COST_TARGET' }), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), /needs an amount/);
    assert.match(m.findConfigProblem(draft({ bidStrategy: 'COST_TARGET', bidAmount: 5 }), { optimizationGoal: 'REACH' }), /cannot be used/);
    assert.match(m.findConfigProblem(draft({ bidStrategy: 'RETURN_TARGET' }), { optimizationGoal: 'VALUE' }), /needs a return/);
    assert.match(m.findConfigProblem(draft({ bidStrategy: 'RETURN_TARGET', roasFloor: 2 }), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), /purchase value/);
    assert.match(m.findConfigProblem(draft({ bidStrategy: 'WEIRD' }), { optimizationGoal: 'OFFSITE_CONVERSIONS' }), /not one this app can send/);
  });
});

describe('languages', () => {
  test('only names on the list, once each, at most five', () => {
    assert.deepEqual(lang.cleanNames(['hindi', 'HINDI', 'Klingon', ' English ', null, 7]), ['Hindi', 'English']);
    assert.equal(lang.cleanNames(lang.LANGUAGE_NAMES).length, lang.MAX_LANGUAGES);
    assert.deepEqual(lang.cleanNames('Hindi'), []);
  });
  test('locale ids are flattened and unique', () => assert.deepEqual(lang.localeIds([{ name: 'English', ids: [6, 24] }, { name: 'Hindi', ids: [46, 6] }]), [6, 24, 46]));
});

describe('which page a carousel card leads to', () => {
  const products = [{ name: 'Commuter Backpack', url: 'https://s.com/p/commuter' }, { name: 'Duffel Bag', url: 'https://s.com/p/duffel' }, { name: 'Backpack', url: 'https://s.com/p/backpack' }, { name: 'No page', url: null }];
  test('a card is given a page only when its words clearly name a product that has one', () => {
    const r = links.propose([{ heading: 'Rain-proof Commuter Backpack', body: 'Stays dry' }, { heading: 'Our story', body: 'Since 2010' }, { heading: 'Weekend Duffel Bag', body: '' }, { heading: 'No page for this', body: '' }], products, 'https://s.com');
    assert.equal(r[0].url, 'https://s.com/p/commuter', 'the more specific product wins over "Backpack"');
    assert.equal(r[1], null); assert.equal(r[2].url, 'https://s.com/p/duffel'); assert.equal(r[3], null);
    assert.equal(r[0].source, 'products');
  });
  test('two equally specific products named by one card is ambiguous and left blank', () => {
    assert.deepEqual(links.propose([{ heading: 'Duffel Bag or Tote Bag', body: '' }], [{ name: 'Duffel Bag', url: 'https://s.com/a' }, { name: 'Tote Bag', url: 'https://s.com/b' }], null), [null]);
  });
  test('a card that would go to the ad\'s own page anyway is left blank; nothing is invented', () => {
    assert.deepEqual(links.propose([{ heading: 'Duffel Bag', body: '' }], products, 'https://s.com/p/duffel/'), [null]);
    assert.deepEqual(links.propose([{ heading: 'Anything', body: '' }], [], null), [null]);
    assert.deepEqual(links.propose(null, products, null), []);
  });
});
