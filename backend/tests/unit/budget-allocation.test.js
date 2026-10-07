require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const a = require('../../src/services/budgetAllocation');
const f = require('../../src/services/goalForecast');

const ok = { allowed: true };
const C = (key, o = {}) => ({ key, platform: 'meta', name: key.toUpperCase(), currency: 'INR', dailyBudget: 1000, stable: { days: 14, spend: 14000, conversions: 140, revenue: 0 }, canGive: ok, canReceive: ok, ...o });
const strong = (key, o = {}) => C(key, { stable: { days: 14, spend: 14000, conversions: 420, revenue: 0 }, ...o }); // 3x the conversions for the same spend

describe('cross-campaign budget allocation', () => {
  test('a campaign that earns much more per unit of spend receives a small step from one that earns less', () => {
    const r = a.allocate([C('weak'), strong('good')]);
    assert.equal(r.state, 'recommend');
    const x = r.recommendation;
    assert.equal(x.fromKey, 'weak'); assert.equal(x.toKey, 'good');
    assert.equal(x.amountPerDay, 150); assert.equal(x.stepPercent, 15);
    assert.equal(x.basis, 'conversions_per_spend'); assert.equal(x.returns.ratio, 3);
    assert.ok(x.evidence.p < 0.05);
  });
  test('the move is capped at 15% of BOTH campaigns\' budgets - never more than the smaller step', () => {
    const r = a.allocate([C('weak', { dailyBudget: 1000 }), strong('good', { dailyBudget: 400 })]);
    assert.equal(r.recommendation.amountPerDay, 60);
  });
  test('similar campaigns are "balanced" - that is a first-class answer, and nothing moves', () => {
    const r = a.allocate([C('a'), C('b', { stable: { days: 14, spend: 14000, conversions: 150, revenue: 0 } })]);
    assert.equal(r.state, 'balanced'); assert.equal(r.recommendation, null); assert.match(r.summary, /budget split stays as it is/);
  });
  test('a gap that is real but small (below the 1.25x bar) does not move money', () => {
    const r = a.allocate([C('a', { stable: { days: 30, spend: 30000, conversions: 1000, revenue: 0 } }), C('b', { stable: { days: 30, spend: 30000, conversions: 1150, revenue: 0 } })]);
    assert.equal(r.state, 'balanced');
  });
  test('too few conversions to tell luck from skill: no recommendation, however large the ratio looks', () => {
    const r = a.allocate([C('a', { stable: { days: 14, spend: 14000, conversions: 1, revenue: 0 } }), C('b', { stable: { days: 14, spend: 14000, conversions: 4, revenue: 0 } })]);
    assert.notEqual(r.state, 'recommend');
  });
  test('only campaigns the optimizer may change are compared; blocked ones are reported with the reason', () => {
    const r = a.allocate([C('weak'), strong('good', { canGive: { allowed: false, reason: 'In a 7-day learning period until 2026-03-15.' }, canReceive: { allowed: false, reason: 'In a 7-day learning period until 2026-03-15.' } })]);
    assert.equal(r.state, 'insufficient');
    assert.equal(r.compared.find((c) => c.key === 'good').blockedBecause, 'In a 7-day learning period until 2026-03-15.');
  });
  test('a campaign that cannot give is never a donor, and one that cannot receive is never a recipient', () => {
    const r = a.allocate([C('weak', { canGive: { allowed: false, reason: 'x' } }), strong('good'), C('mid', { stable: { days: 14, spend: 14000, conversions: 200, revenue: 0 } })]);
    assert.equal(r.recommendation.fromKey, 'mid');
  });
  test('different currencies are never mixed', () => {
    const r = a.allocate([C('weak', { currency: 'INR' }), strong('good', { currency: 'USD' })]);
    assert.notEqual(r.state, 'recommend'); assert.match(r.summary, /different currencies/);
  });
  test('with revenue tracked, money follows return on ad spend, not just the conversion count', () => {
    const rich = strong('rich', { stable: { days: 14, spend: 14000, conversions: 420, revenue: 70000 } });
    const poorValue = C('cheap', { stable: { days: 14, spend: 14000, conversions: 140, revenue: 14000 } });
    const r = a.allocate([poorValue, rich]);
    assert.equal(r.recommendation.basis, 'roas'); assert.equal(r.recommendation.returns.from, 1); assert.equal(r.recommendation.returns.to, 5);
    // many conversions but low value: ROAS says do NOT move money there
    const cheapWins = a.allocate([C('big', { stable: { days: 14, spend: 14000, conversions: 140, revenue: 70000 } }), strong('manySmall', { stable: { days: 14, spend: 14000, conversions: 420, revenue: 14000 } })]);
    assert.notEqual(cheapWins.recommendation?.toKey, 'manySmall');
  });
  test('the forecast is a range built on stated assumptions, and says when it is only uncertain', () => {
    const x = a.allocate([C('weak'), strong('good')]).recommendation;
    const fc = x.forecast;
    assert.equal(fc.horizonDays, 7);
    assert.ok(fc.perDay.pessimistic.conversions < fc.perDay.expected.conversions && fc.perDay.expected.conversions < fc.perDay.optimistic.conversions);
    assert.equal(fc.overHorizon.expected.conversions, Math.round(fc.perDay.expected.conversions * 7 * 100) / 100);
    assert.equal(x.assumptions.length, 3); assert.match(x.assumptions[0], /70%/); assert.match(x.assumptions[2], /not a promise/);
    // a modest gap: pessimistic case loses money, so the verdict is "uncertain", not "likely positive"
    const modest = a.allocate([C('a', { stable: { days: 30, spend: 30000, conversions: 600, revenue: 0 } }), C('b', { stable: { days: 30, spend: 30000, conversions: 900, revenue: 0 } })]).recommendation;
    assert.equal(modest.forecast.verdict, 'uncertain'); assert.ok(modest.forecast.perDay.pessimistic.conversions <= 0);
    assert.equal(x.forecast.verdict, 'likely_positive');
  });
  test('only ONE move is ever recommended at a time', () => {
    const r = a.allocate([C('w1'), C('w2'), strong('g1'), strong('g2')]);
    assert.equal(Object.keys(r).filter((k) => k === 'recommendation').length, 1); assert.ok(r.recommendation.amountPerDay > 0);
  });
  test('fewer than two campaigns is "insufficient", never a recommendation', () => {
    assert.equal(a.allocate([C('only')]).state, 'insufficient'); assert.equal(a.allocate([]).state, 'insufficient');
  });
});

describe('goal forecasts', () => {
  const NOW = new Date('2026-03-01T00:00:00Z');
  const goal = { metric: 'revenue', targetValue: 1000, targetDate: '2026-04-01' };
  const ck = (pairs) => pairs.map(([d, v]) => ({ at: `2026-02-${String(d).padStart(2, '0')}T00:00:00Z`, value: v }));
  test('a steady climb that will clear the target is on track', () => {
    const r = f.forecastGoal({ goal, checkins: ck([[1, 100], [8, 250], [15, 410], [22, 560], [28, 700]]), now: NOW });
    assert.equal(r.state, 'on_track'); assert.ok(r.low >= 1000 && r.expected > r.low && r.high > r.expected);
  });
  test('states: achieved, ended, no date, insufficient', () => {
    assert.equal(f.forecastGoal({ goal, checkins: ck([[1, 1200]]), now: NOW }).state, 'achieved');
    assert.equal(f.forecastGoal({ goal: { ...goal, targetDate: '2026-02-20' }, checkins: ck([[1, 100]]), now: NOW }).state, 'ended');
    assert.equal(f.forecastGoal({ goal: { ...goal, targetDate: null }, checkins: [], now: NOW }).state, 'no_date');
    const few = f.forecastGoal({ goal, checkins: ck([[1, 100], [5, 150]]), now: NOW });
    assert.equal(few.state, 'insufficient'); assert.match(few.note, /at least 3 check-ins spread over 14 days/);
    assert.equal(f.forecastGoal({ goal, checkins: ck([[1, 100], [3, 120], [5, 140]]), now: NOW }).state, 'insufficient', 'three check-ins in four days is not enough span');
  });
  test('lower-is-better goals (CAC) are judged the other way round', () => {
    const cac = { metric: 'cac', targetValue: 50, targetDate: '2026-04-01' };
    const falling = f.forecastGoal({ goal: cac, checkins: ck([[1, 120], [8, 105], [15, 92], [22, 80], [28, 70]]), now: NOW });
    assert.ok(['on_track', 'uncertain'].includes(falling.state)); assert.ok(falling.expected < 70);
    assert.equal(f.forecastGoal({ goal: cac, checkins: ck([[1, 40]]), now: NOW }).state, 'achieved');
  });
  test('noisy or sparse data gives a wide range and an honest "uncertain" rather than a confident verdict', () => {
    const r = f.forecastGoal({ goal, checkins: ck([[1, 300], [10, 150], [20, 520], [28, 380]]), now: NOW });
    assert.equal(r.state, 'uncertain'); assert.ok(r.high - r.low > 300); assert.match(r.note, /80% range/);
  });
  test('the projection reports the pace needed against the pace so far', () => {
    const r = f.forecastGoal({ goal, checkins: ck([[1, 100], [8, 150], [15, 200], [22, 250], [28, 290]]), now: NOW });
    assert.equal(r.state, 'off_track'); assert.ok(r.requiredPerDay > r.slopePerDay); assert.equal(r.daysLeft, 31);
  });
});
