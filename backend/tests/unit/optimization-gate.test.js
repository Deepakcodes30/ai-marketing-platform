require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../../src/services/optimizationGate.service');

const DAY = 86400000;
const NOW = new Date('2026-10-20T12:00:00Z');
const ago = (days) => new Date(NOW.getTime() - days * DAY);
// n daily rows ending now, each with the given totals
const rows = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ at: ago(n - i).toISOString(), spend: 100, impressions: 10000, clicks: 200, conversions: 10, ...over }));
const gate = (o) => g.evaluateGate({ now: NOW, configuredBudget: 100, ...o });

describe('statistics', () => {
  test('the normal distribution is right at the textbook points', () => {
    assert.ok(Math.abs(g.normalCdf(1.96) - 0.975) < 1e-4);
    assert.ok(Math.abs(g.twoSidedP(1.96) - 0.05) < 1e-4);
    assert.ok(Math.abs(g.normalCdf(0) - 0.5) < 1e-9);
  });
  test('a real fall in click rate is significant; the same rate is not; too few events are not testable', () => {
    assert.ok(g.twoProportionTest(200, 10000, 140, 10000).p < 0.01);
    assert.ok(g.twoProportionTest(200, 10000, 198, 10000).p > 0.5);
    assert.equal(g.twoProportionTest(1, 100, 2, 100).testable, false);
  });
  test('conversions per unit of spend: halving is significant on enough events, but not on a handful', () => {
    assert.ok(g.poissonRateTest(40, 1000, 20, 1000).p < 0.05);
    assert.equal(g.poissonRateTest(4, 1000, 2, 1000).testable, false);
  });
  test('a CTR drop in the data is significant; an improvement is never reported as a significant worsening', () => {
    const fell = [...rows(7, { clicks: 300 }), ...rows(7, { clicks: 200 })];
    assert.equal(g.significanceFor('ctr_drop', fell).significant, true);
    const rose = [...rows(7, { clicks: 200 }), ...rows(7, { clicks: 300 })];
    assert.equal(g.significanceFor('ctr_drop', rose).significant, false);
  });
  test('a wobble that could be chance is called chance', () => {
    const sig = g.significanceFor('ctr_drop', [...rows(7, { clicks: 100, impressions: 5000 }), ...rows(7, { clicks: 97, impressions: 5000 })]);
    assert.equal(sig.significant, false);
    assert.match(sig.note, /Could easily be chance/);
  });
  test('anomaly types that are not a movement (pacing, tracking) have no test', () => {
    assert.equal(g.significanceFor('budget_underspend', rows(14)), null);
    assert.equal(g.significanceFor('tracking_problem', rows(14)), null);
  });
});

describe('the observation window', () => {
  test('a new campaign is only observed until its learning period ends', () => {
    const r = gate({ action: 'any_change', history: { launchAt: ago(2), lastChange: null }, series: rows(2) });
    assert.equal(r.state, 'observing');
    assert.equal(r.allowed, false);
    assert.match(r.summary, /still in its 7-day learning period/);
    assert.equal(r.observingUntil.toISOString().slice(0, 10), '2026-10-25');
  });
  test('Day 1 bad result, Day 2 change, Day 3: a second change is refused until the cooldown is over', () => {
    const history = { launchAt: ago(30), lastChange: { at: ago(1), actionType: 'refresh_creative' } };
    const r = gate({ action: 'pause_ad', history, series: rows(30) });
    assert.equal(r.state, 'observing');
    assert.match(r.summary, /needs 3 undisturbed days/);
  });
  test('different kinds of change need different cooldowns: 4 days is enough for pausing an ad, not for a budget change', () => {
    const history = { launchAt: ago(30), lastChange: { at: ago(4), actionType: 'refresh_creative' } };
    const series = [...rows(30)].map((r, i) => ({ ...r, conversions: 20 }));
    assert.notEqual(gate({ action: 'pause_ad', history, series }).state, 'observing');
    assert.equal(gate({ action: 'increase_budget', history, series }).state, 'observing');
  });
  test('only data collected AFTER the last change counts as evidence, however much came before', () => {
    const r = gate({ action: 'pause_ad', history: { launchAt: ago(60), lastChange: { at: ago(3.5), actionType: 'increase_budget' } }, series: rows(60) });
    const days = r.checks.find((c) => c.key === 'days');
    assert.equal(days.have, 3);
    assert.equal(r.state, 'insufficient');
  });
});

describe('minimum evidence', () => {
  const settled = { launchAt: ago(60), lastChange: null };
  test('a budget increase needs 30 conversions: 29 is refused, 30 is allowed', () => {
    const make = (total) => rows(10, { conversions: 0 }).map((r, i) => ({ ...r, conversions: i === 0 ? total : 0 }));
    const no = gate({ action: 'increase_budget', history: settled, series: make(29) });
    assert.equal(no.state, 'insufficient');
    assert.match(no.summary, /conversions 29 of 30/);
    assert.equal(gate({ action: 'increase_budget', history: settled, series: make(30) }).state, 'allowed');
  });
  test('spend is measured against the daily budget, so it scales with the account', () => {
    const cheap = rows(10, { spend: 5 });
    const r = gate({ action: 'pause_ad', history: settled, series: cheap, configuredBudget: 100 });
    assert.equal(r.state, 'insufficient');
    assert.equal(r.checks.find((c) => c.key === 'spend').need, 300);
  });
  test('impressions and clicks have floors', () => {
    const r = gate({ action: 'refresh_creative', history: settled, series: rows(10, { impressions: 100, clicks: 3 }) });
    assert.equal(r.state, 'insufficient');
    assert.ok(r.checks.filter((c) => c.met === false).map((c) => c.key).includes('impressions'));
  });
  test('a change made because a number moved also needs the move to be real', () => {
    const noise = [...rows(7, { clicks: 100, impressions: 5000 }), ...rows(7, { clicks: 97, impressions: 5000 })];
    const r = gate({ action: 'pause_ad', anomalyType: 'ctr_drop', history: settled, series: noise });
    assert.equal(r.state, 'not_significant');
    const real = [...rows(7, { clicks: 300 }), ...rows(7, { clicks: 200 })];
    assert.equal(gate({ action: 'pause_ad', anomalyType: 'ctr_drop', history: settled, series: real }).state, 'allowed');
  });
  test('the window is checked before evidence: a campaign inside it reports observing, not insufficient', () => {
    assert.equal(gate({ action: 'pause_ad', history: { launchAt: ago(1), lastChange: null }, series: rows(1) }).state, 'observing');
  });
  test('checking tracking or doing nothing is never held back', () => {
    for (const action of ['investigate_tracking', 'no_action_needed']) {
      const r = gate({ action, history: { launchAt: ago(0), lastChange: { at: ago(0), actionType: 'pause_ad' } }, series: [] });
      assert.equal(r.allowed, true);
    }
  });
  test('every real change has a cooldown, a day minimum and impression and click floors defined', () => {
    for (const [key, t] of Object.entries(g.THRESHOLDS)) {
      for (const f of ['cooldownDays', 'minDays', 'minImpressions', 'minClicks', 'minSpendBudgets']) assert.ok(t[f] > 0, `${key}.${f}`);
    }
    assert.ok(g.THRESHOLDS.increase_budget.minConversions >= 30);
    assert.ok(g.THRESHOLDS.increase_budget.cooldownDays >= g.LEARNING_PERIOD_DAYS);
  });
});
