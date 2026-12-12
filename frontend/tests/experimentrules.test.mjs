import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const t = await import('../src/utils/experimentRules.js');
const SRC = join(import.meta.dirname, '..', 'src');
const LIMITS = { minDaysFloor: 3, maxDaysCeiling: 60, minImpressionsFloor: 500, minEventsFloor: 10 };
const DEFAULTS = { ctr: { minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 30 }, cvr: { minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 20 } };
const METRICS = { ctr: { eventLabel: 'clicks' }, cvr: { eventLabel: 'conversions' } };
const opts = (metric = 'ctr') => ({ metric, defaults: DEFAULTS, limits: LIMITS, metrics: METRICS });
const blank = { minDays: '', maxDays: '', minImpressions: '', minEvents: '' };

describe('what is sent', () => {
  test('blank boxes are not sent, so the server keeps its defaults', () => assert.deepEqual(t.rulesPayload(blank), {}));
  test('only the boxes that were filled in are sent, as numbers', () => assert.deepEqual(t.rulesPayload({ ...blank, maxDays: '14', minEvents: '50' }), { maxDays: 14, minEvents: 50 }));
  test('the count of changed boxes', () => { assert.equal(t.rulesChanged(blank), 0); assert.equal(t.rulesChanged({ ...blank, minDays: '5', maxDays: '9' }), 2); });
});

describe('words for the deciding metric', () => {
  test('clicks for click-through rate, conversions for the others', () => {
    assert.equal(t.eventsWord('ctr', METRICS), 'clicks'); assert.equal(t.eventsWord('cvr', METRICS), 'conversions'); assert.equal(t.eventsWord('cpa'), 'conversions');
  });
  test('the events box is labelled with them', () => {
    const f = t.RULE_FIELDS.find((x) => x.key === 'minEvents');
    assert.match(t.ruleLabel(f, 'ctr', METRICS), /clicks/); assert.match(t.ruleLabel(f, 'cvr', METRICS), /conversions/);
  });
  test('defaults come from the server by metric', () => { assert.equal(t.defaultsFor('cvr', DEFAULTS).minEvents, 20); assert.deepEqual(t.defaultsFor('ctr', undefined), {}); });
});

describe('problems are told in words, matching the server rules', () => {
  test('nothing typed is fine', () => assert.equal(t.rulesProblem(blank, opts()), ''));
  test('sensible values are fine', () => assert.equal(t.rulesProblem({ minDays: '10', maxDays: '40', minImpressions: '5000', minEvents: '80' }, opts()), ''));
  test('too few days, too long a wait', () => {
    assert.match(t.rulesProblem({ ...blank, minDays: '2' }, opts()), /at least 3 days/);
    assert.match(t.rulesProblem({ ...blank, maxDays: '61' }, opts()), /at most 60 days/);
  });
  test('the end cannot come before the minimum - against the typed value or the default', () => {
    assert.match(t.rulesProblem({ ...blank, minDays: '10', maxDays: '8' }, opts()), /cannot be fewer days/);
    assert.match(t.rulesProblem({ ...blank, maxDays: '5' }, opts()), /at least 7 days/);
    assert.match(t.rulesProblem({ ...blank, minDays: '30' }, opts()), /cannot be fewer days/);
  });
  test('evidence below the floor', () => {
    assert.match(t.rulesProblem({ ...blank, minImpressions: '100' }, opts()), /at least 500 impressions/);
    assert.match(t.rulesProblem({ ...blank, minEvents: '3' }, opts()), /at least 10 clicks/);
    assert.match(t.rulesProblem({ ...blank, minEvents: '3' }, opts('cvr')), /at least 10 conversions/);
  });
  test('a decimal is refused', () => assert.match(t.rulesProblem({ ...blank, minDays: '4.5' }, opts()), /whole number/));
  test('before the server has answered, only the basics are checked', () => {
    assert.equal(t.rulesProblem({ ...blank, minDays: '10', maxDays: '20' }, {}), '');
    assert.match(t.rulesProblem({ ...blank, minDays: '10', maxDays: '5' }, {}), /cannot be fewer days/);
  });
});

describe('the line on an experiment', () => {
  test('says what it needs before it can be judged', () => {
    const s = t.rulesSummary({ minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 30, metric: 'ctr' }, METRICS);
    assert.match(s, /at least 7 days/); assert.match(s, /2,000 impressions/); assert.match(s, /30 clicks/); assert.match(s, /after 28 days/);
  });
  test('says nothing for an old record without the numbers', () => assert.equal(t.rulesSummary({ name: 'x' }, METRICS), ''));
});

describe('the screen uses them', () => {
  const src = readFileSync(join(SRC, 'components/ads/ExperimentsView.js'), 'utf8');
  test('the form sends only what was typed, inside Advanced, and disables Create on a problem', () => {
    assert.match(src, /\.\.\.rulesPayload\(rules\)/); assert.match(src, /<Advanced id="experiment-rules"/); assert.match(src, /&& !ruleProblem/);
  });
  test('the card shows the rules', () => assert.match(src, /data-experiment-rules/));
  test('the server limits are exposed by the list', () => assert.match(readFileSync(join(SRC, '..', '..', 'backend/src/services/experiment.service.js'), 'utf8'), /limits: LIMITS/));
});
