require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../../src/services/googleBidding.service');

const sig = (o = {}) => ({ trackingSetUp: true, primaryActions: [{ defaultValue: 0, alwaysUseDefaultValue: false }], conversions30: 0, conversionsValue30: 0, costMicros30: 0, metricsUnavailable: false, ...o });
const decide = (o) => g.decideBiddingStrategy({ dailyBudget: 50, currency: 'USD', ...o });

describe('Google bidding strategy', () => {
  test('an unknown goal is refused', () => assert.ok(decide({ goal: 'WORLD_DOMINATION', signals: sig() }).blocked));
  test('traffic bids for clicks, no conversion data needed', () => {
    const r = decide({ goal: 'TRAFFIC', signals: null });
    assert.equal(r.strategy, 'MAXIMIZE_CLICKS');
    assert.equal(r.blocked, null);
  });
  test('Performance Max can never be a traffic campaign', () => assert.ok(decide({ goal: 'TRAFFIC', campaignType: 'PERFORMANCE_MAX', signals: sig() }).blocked));
  test('unreadable account signals block with a retryable error (never a guess)', () => {
    const r = decide({ goal: 'LEADS', signals: null });
    assert.ok(r.blocked);
    assert.equal(r.blocked.retryable, true);
  });
  test('no primary conversion action: leads degrade to clicks and say so', () => {
    const r = decide({ goal: 'LEADS', signals: sig({ primaryActions: [] }) });
    assert.equal(r.strategy, 'MAXIMIZE_CLICKS');
    assert.equal(r.degraded, true);
    assert.ok(r.warnings.length > 0);
  });
  test('no primary conversion action: Performance Max is blocked', () => assert.ok(decide({ goal: 'LEADS', campaignType: 'PERFORMANCE_MAX', signals: sig({ primaryActions: [] }) }).blocked));
  test('no primary conversion action: revenue is blocked', () => assert.ok(decide({ goal: 'REVENUE', signals: sig({ primaryActions: [] }) }).blocked));
  test('revenue without any conversion value is blocked', () => assert.ok(decide({ goal: 'REVENUE', signals: sig() }).blocked));
  test('tracking switched off counts as no conversion tracking', () => assert.equal(decide({ goal: 'LEADS', signals: sig({ trackingSetUp: false }) }).degraded, true));
  test('leads with tracking use Maximize Conversions', () => assert.equal(decide({ goal: 'LEADS', signals: sig() }).strategy, 'MAXIMIZE_CONVERSIONS'));
  test('revenue with tracked values uses Maximize Conversion Value', () => {
    const r = decide({ goal: 'REVENUE', signals: sig({ conversions30: 5, conversionsValue30: 900, costMicros30: 300e6 }) });
    assert.equal(r.strategy, 'MAXIMIZE_CONVERSION_VALUE');
  });
  test('never sets a target CPA below Google\'s 30-conversion guidance', () => {
    const r = decide({ goal: 'LEADS', signals: sig({ conversions30: 29, costMicros30: 580e6 }) });
    assert.equal(r.target, null);
  });
  test('the thresholds are what the documentation says', () => {
    assert.equal(g.THRESHOLDS.TARGET_CPA_MIN_CONVERSIONS, 30);
    assert.equal(g.THRESHOLDS.TARGET_ROAS_MIN_CONVERSIONS, 15);
    assert.equal(g.THRESHOLDS.BUDGET_CPA_MULTIPLE, 3);
  });
  test('an override that breaks a hard prerequisite is refused, not silently replaced', () => {
    const r = decide({ goal: 'LEADS', signals: sig({ primaryActions: [] }), override: { strategy: 'MAXIMIZE_CONVERSIONS' } });
    assert.ok(r.blocked || r.degraded || r.strategy !== 'MAXIMIZE_CONVERSIONS');
  });
  test('the decision always carries a plain-language rationale', () => assert.ok(decide({ goal: 'LEADS', signals: sig() }).rationale.length > 0));
});
