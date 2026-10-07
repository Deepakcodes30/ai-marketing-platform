require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

const mins = { min_daily_budget_imp: 100, min_daily_budget_high_freq: 500, min_daily_budget_low_freq: 700, min_daily_budget_video_views: 300 }; // smallest currency unit
const set = (budgetAmount, billingEvent = 'IMPRESSIONS', name = 'Set') => ({ name, budgetAmount, billingEvent });
const base = { minimums: mins, budgetStrategy: 'ABO', budgetType: 'DAILY', endDate: '2030-01-10', currency: 'USD', now: new Date('2030-01-01').getTime() };

describe('Meta minimum budgets', () => {
  test('the minimum depends on the billing event', () => {
    assert.equal(b.minimumForBillingEvent(mins, 'IMPRESSIONS'), 100);
    assert.equal(b.minimumForBillingEvent(mins, 'LINK_CLICKS'), 500);
    assert.equal(b.minimumForBillingEvent(mins, 'THRUPLAY'), 300);
  });
  test('an unknown billing event uses the strictest minimum, not none', () => {
    assert.equal(b.minimumForBillingEvent(mins, 'SOMETHING_NEW'), 700);
  });
  test('no minimums read from Meta means no opinion', () => {
    assert.equal(b.minimumForBillingEvent(null, 'IMPRESSIONS'), null);
    assert.equal(b.findBudgetProblem({ ...base, minimums: null, adSets: [set(0.01)] }), null);
  });
  test('ABO: each ad set is checked on its own', () => {
    assert.equal(b.findBudgetProblem({ ...base, adSets: [set(1), set(5)] }), null, 'exactly the minimum is allowed');
    assert.match(b.findBudgetProblem({ ...base, adSets: [set(5), set(0.99, 'IMPRESSIONS', 'Cheap one')] }), /"Cheap one".*below Meta's minimum of 1\.00 USD/);
  });
  test('a zero, negative or non-numeric budget is a problem, not a pass', () => {
    for (const bad of [0, -5, 'abc', null, undefined, NaN]) {
      assert.ok(b.findBudgetProblem({ ...base, adSets: [set(bad)] }), `budget ${bad}`);
    }
  });
  test('CBO: the pooled total is checked, not each share', () => {
    const cbo = { ...base, budgetStrategy: 'CBO' };
    assert.equal(b.findBudgetProblem({ ...cbo, adSets: [set(0.5), set(0.5)] }), null, 'two shares of 0.50 pool to the 1.00 minimum');
    assert.match(b.findBudgetProblem({ ...cbo, adSets: [set(0.4), set(0.4)] }), /total budget of 0\.80 USD/);
  });
  test('a lifetime budget must cover the daily minimum for every scheduled day', () => {
    const life = { ...base, budgetType: 'LIFETIME' }; // 9 days -> 9.00 minimum
    assert.equal(b.findBudgetProblem({ ...life, adSets: [set(9)] }), null);
    assert.match(b.findBudgetProblem({ ...life, adSets: [set(8.99)] }), /below Meta's minimum of 9\.00 USD/);
  });
  test('the message tells the person nothing was created', () => {
    assert.match(b.findBudgetProblem({ ...base, adSets: [set(0.5)] }), /Nothing was created on Meta/);
  });
});
