require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const ev = require('../../src/services/recommendationEvidence.service');
const review = require('../../src/services/optimizationReview.service');

const anomaly = (over = {}) => ({ type: 'cpa_spike', severity: 'medium', explanation: 'CPA increased 60% (from 10.00 to 16.00).', supportingData: { percentChange: 60 }, ...over });

describe('confidence of an optimizer recommendation comes from the data behind it', () => {
  test('a big move on plenty of data is high', () => {
    assert.equal(ev.confidenceForAnomaly(anomaly(), { days: 20, conversions: 80, clicks: 900 }).level, 'high');
  });
  test('a move on few days and few conversions is low, and says why', () => {
    const c = ev.confidenceForAnomaly(anomaly({ supportingData: { percentChange: 28 } }), { days: 5, conversions: 4, clicks: 90 });
    assert.equal(c.level, 'low');
    assert.ok(c.factors.some((f) => /too little to separate/.test(f.note)));
  });
  test('a click-based signal is judged on clicks, not conversions', () => {
    const c = ev.confidenceForAnomaly(anomaly({ type: 'ctr_drop' }), { days: 14, conversions: 0, clicks: 800 });
    assert.ok(c.factors.some((f) => f.key === 'sample' && /clicks/i.test(f.label)));
  });
});

describe('risk is the risk of acting', () => {
  test('pausing is riskier than refreshing creative', () => {
    assert.equal(ev.riskForAction('pause_ad', 'high').level, 'medium');
    assert.equal(ev.riskForAction('refresh_creative', 'high').level, 'low');
  });
  test('thin evidence raises the risk of acting, but never the risk of doing nothing', () => {
    assert.equal(ev.riskForAction('pause_ad', 'low').level, 'high');
    assert.equal(ev.riskForAction('no_action_needed', 'low').level, 'low');
  });
});

describe('recommendation detail', () => {
  test('evidence carries the real numbers; a confidence the AI claims is ignored; the reason is cleaned', () => {
    const d = ev.buildRecommendationDetail({ anomaly: anomaly(), action: 'refresh_creative', stats: { days: 14, clicks: 500, conversions: 40, avgDailySpend: 120 }, reason: '  Because   CPA rose.  ', extraEvidence: ['Weakest ad: "A".'] });
    assert.ok(d.evidence.some((e) => /CPA increased 60%/.test(e)));
    assert.ok(d.evidence.some((e) => /14 days of data/.test(e) && /500 clicks/.test(e)));
    assert.ok(d.evidence.includes('Weakest ad: "A".'));
    assert.equal(d.reason, 'Because CPA rose.');
    assert.equal(ev.buildRecommendationDetail({ anomaly: anomaly(), action: 'pause_ad', stats: null, reason: 42 }).reason, null);
  });
});

describe('audience recommendations: evidence, confidence, risk, reason', () => {
  const retarget = { custom_audiences: [{ id: '1', name: 'Website visitors' }] };
  test('strong history reads like a real recommendation', () => {
    const r = ev.buildAudienceRecommendation({ targeting: retarget, kind: 'retargeting', size: 1842, history: { adSets: 3, ads: 5, spend: 9000, revenue: 28800, conversions: 327 }, currency: 'INR', why: 'Warm visitors convert best.' });
    assert.equal(r.recommendation, 'Website visitors');
    assert.equal(r.confidence.level, 'high');
    assert.ok(r.evidence.some((e) => /1,842 people/.test(e)));
    assert.ok(r.evidence.some((e) => /3\.2x return/.test(e)));
    assert.ok(r.evidence.some((e) => /327 conversions/.test(e)));
    assert.equal(r.risk.level, 'low');
    assert.equal(r.reason, 'Warm visitors convert best.');
  });
  test('no history is said plainly, confidence is low and the risk is not low', () => {
    const r = ev.buildAudienceRecommendation({ targeting: { geo_locations: { countries: ['IN'] } }, kind: 'broad', history: null });
    assert.equal(r.confidence.level, 'low');
    assert.ok(r.evidence.some((e) => /untested here/.test(e)));
    assert.notEqual(r.risk.level, 'low');
    assert.equal(r.reason, null);
  });
  test('an audience type that lost money in this account is a high risk', () => {
    const r = ev.buildAudienceRecommendation({ targeting: retarget, kind: 'retargeting', size: 5000, history: { adSets: 2, ads: 2, spend: 5000, revenue: 2500, conversions: 12 } });
    assert.equal(r.risk.level, 'high');
    assert.ok(r.risk.reasons.some((x) => /less than it cost/.test(x)));
  });
  test('a tiny audience is flagged', () => {
    assert.ok(ev.buildAudienceRecommendation({ targeting: retarget, kind: 'retargeting', size: 300, history: null }).risk.reasons.some((x) => /very small/.test(x)));
  });
  test('classification: lookalike by marker or by the account\'s own audience subtype, retargeting, interest, broad', () => {
    assert.equal(ev.classifyAudience({ use_lookalike: { ratio: 1 } }), 'lookalike');
    assert.equal(ev.classifyAudience({ custom_audiences: [{ id: '9' }] }, { 9: 'LOOKALIKE' }), 'lookalike');
    assert.equal(ev.classifyAudience({ custom_audiences: [{ id: '9' }] }, { 9: 'WEBSITE' }), 'retargeting');
    assert.equal(ev.classifyAudience({ interests: [{ id: '1', name: 'x' }] }), 'interest');
    assert.equal(ev.classifyAudience({ geo_locations: {} }), 'broad');
  });
  test('a lookalike label names its source and ratio', () => {
    assert.equal(ev.describeAudience({ use_lookalike: { sourceType: 'PURCHASERS', ratio: 1 } }, 'lookalike').label, '1% purchasers lookalike');
  });
});

const ev14 = (over = {}) => ({
  days: 14, clicks: 900, conversions: 70, avgDailySpend: 100, configuredBudget: 120,
  comparison: { cpa: { previous: 10, current: 10.5, percentChange: 5 }, roas: { previous: 3, current: 3.1, percentChange: 3 }, ctr: { previous: 2, current: 2.05, percentChange: 2 }, conversionRate: { previous: 4, current: 4.1, percentChange: 2 }, frequency: { current: 1.6 } },
  ...over,
});

describe('"no action" is a first-class optimizer outcome', () => {
  test('a healthy campaign ends in NO ACTION with the checks that say so', () => {
    const checks = review.buildChecks(ev14(), []);
    const d = review.decideOutcome({ days: 14, checks, activeAnomalies: [] });
    assert.equal(d.outcome, 'no_action');
    assert.equal(d.headline, 'Campaign performing normally. No optimization recommended.');
    for (const label of ['CPA', 'ROAS', 'CTR', 'Creative fatigue', 'Anomalies']) assert.ok(checks.some((c) => c.label === label && c.status === 'ok'), label);
    assert.ok(checks.find((c) => c.key === 'cpa').detail.startsWith('CPA stable'));
    assert.match(d.reason, /CPA, ROAS, CTR/);
  });
  test('too little history is insufficient data - never "performing normally"', () => {
    const d = review.decideOutcome({ gate: { state: 'insufficient', summary: 'Only 3 of the 7 days of data are in.' }, checks: review.buildChecks(ev14({ days: 3 }), []), activeAnomalies: [] });
    assert.equal(d.outcome, 'insufficient_data');
    assert.match(d.reason, /3 of the 7 days/);
    assert.ok(!/normally/.test(d.headline));
  });
  test('an outstanding anomaly means action; once the AI says "no action needed" it is reviewed and the campaign is no_action', () => {
    const checks = review.buildChecks(ev14(), ['cpa_spike']);
    const flagged = { explanation: 'CPA rose.', recommendedAction: 'pause_ad', recommendationText: 'Pause it.' };
    assert.equal(review.decideOutcome({ days: 14, checks, activeAnomalies: [flagged] }).outcome, 'action_recommended');
    assert.equal(review.decideOutcome({ days: 14, checks, activeAnomalies: [{ ...flagged, recommendedAction: 'no_action_needed', recommendationText: 'Within normal variation.' }] }).outcome, 'no_action');
    assert.match(review.decideOutcome({ days: 14, checks, activeAnomalies: [{ ...flagged, recommendedAction: 'no_action_needed', recommendationText: 'Within normal variation.' }] }).reason, /Within normal variation/);
  });
  test('a flagged problem still waiting for its recommendation says so', () => {
    assert.match(review.decideOutcome({ days: 14, checks: [], activeAnomalies: [{ explanation: 'x', recommendedAction: null, recommendationText: null }] }).headline, /being prepared/);
  });
  test('a ROAS fall alone is watched, not acted on', () => {
    const checks = review.buildChecks(ev14({ comparison: { ...ev14().comparison, roas: { previous: 3, current: 2, percentChange: -33 } } }), []);
    assert.equal(checks.find((c) => c.key === 'roas').status, 'watch');
    const d = review.decideOutcome({ days: 14, checks, activeAnomalies: [] });
    assert.equal(d.outcome, 'no_action');
    assert.match(d.reason, /Being watched: ROAS/);
  });
  test('an improvement is called improved, not stable; a missing number is unknown, not fine', () => {
    assert.match(review.buildChecks(ev14({ comparison: { ...ev14().comparison, cpa: { previous: 10, current: 7, percentChange: -30 } } }), []).find((c) => c.key === 'cpa').detail, /^CPA improved/);
    assert.equal(review.buildChecks(ev14({ comparison: { ...ev14().comparison, cpa: { previous: null, current: 5, percentChange: null } } }), []).find((c) => c.key === 'cpa').status, 'unknown');
  });
  test('fatigue is not checked where frequency does not exist (Google)', () => {
    assert.ok(!review.buildChecks(ev14({ comparison: { ...ev14().comparison, frequency: { current: null } } }), []).some((c) => c.key === 'fatigue'));
  });
});
