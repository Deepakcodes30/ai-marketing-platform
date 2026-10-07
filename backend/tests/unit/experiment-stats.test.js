require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const stats = require('../../src/services/experimentStats');
const svc = require('../../src/services/experiment.service');

const START = new Date('2026-01-01T00:00:00Z');
const day = (n) => new Date(START.getTime() + n * 864e5);
const v = (id, imp, clicks, extra = {}) => ({ id, label: `v${id}`, value: `val${id}`, isControl: id === 1, impressions: imp, clicks, conversions: 0, spend: 100, ...extra });
const base = { metric: 'ctr', startedAt: START, minDays: 7, maxDays: 28, minImpressions: 2000, minEvents: 30 };
const run = (variants, n, o = {}) => stats.evaluate({ ...base, variants, now: day(n), ...o });

describe('experiment statistics', () => {
  test('a clear, well-sampled winner is called once the minimum evidence is in', () => {
    const r = run([v(1, 10000, 200), v(2, 10000, 320)], 10);
    assert.equal(r.state, 'concluded'); assert.equal(r.outcome, 'winner'); assert.equal(r.winnerId, 2);
    assert.ok(r.comparisons[0].lift > 0.5);
  });
  test('nothing is judged before the minimum days, however good it looks', () => {
    const r = run([v(1, 10000, 200), v(2, 10000, 500)], 3);
    assert.equal(r.state, 'running'); assert.equal(r.outcome, null);
    assert.match(r.summary, /days running 3 of 7/i);
  });
  test('nothing is judged before every variant has its impressions and events', () => {
    const r = run([v(1, 10000, 200), v(2, 1200, 90)], 10);
    assert.equal(r.state, 'running');
    assert.match(r.summary, /v2: impressions 1200 of 2000/i);
  });
  test('no real difference keeps running, then ends inconclusive at the planned end - and claims nothing', () => {
    const vs = [v(1, 10000, 200), v(2, 10000, 205)];
    assert.equal(run(vs, 14).state, 'running');
    const end = run(vs, 28);
    assert.equal(end.outcome, 'inconclusive'); assert.equal(end.winnerId, undefined);
    assert.deepEqual(svc.observationsFrom({ id: 1, name: 'T', dimension: 'hook', metric: 'ctr' }, end), []);
  });
  test('peeking early needs a stricter bar than the planned end (p must be < 0.01 early, < 0.05 at the end)', () => {
    // 200/10000 vs 248/10000: p is about 0.02 - real by the usual bar, not by the early one
    const vs = [v(1, 10000, 200), v(2, 10000, 248)];
    const early = run(vs, 14);
    assert.equal(early.state, 'running');
    assert.ok(early.comparisons[0].p > 0.01 && early.comparisons[0].p < 0.05);
    assert.equal(run(vs, 28).outcome, 'winner');
  });
  test('several challengers split the bar between them (Bonferroni)', () => {
    const two = run([v(1, 10000, 200), v(2, 10000, 250)], 28);
    const four = run([v(1, 10000, 200), v(2, 10000, 250), v(3, 10000, 201), v(4, 10000, 199)], 28);
    assert.ok(four.alpha < two.alpha);
    assert.equal(two.outcome, 'winner');
    assert.equal(four.outcome, 'inconclusive'); // the same lift no longer clears the stricter bar
  });
  test('when every challenger is clearly worse, the control holds', () => {
    const r = run([v(1, 10000, 320), v(2, 10000, 200), v(3, 10000, 190)], 10);
    assert.equal(r.outcome, 'control_holds'); assert.equal(r.winnerId, 1);
  });
  test('one worse challenger and one that is merely level is not "control holds"', () => {
    const r = run([v(1, 10000, 320), v(2, 10000, 200), v(3, 10000, 318)], 28);
    assert.equal(r.outcome, 'inconclusive');
  });
  test('a test that never gathers enough data ends inconclusive at its planned end', () => {
    const r = run([v(1, 800, 10), v(2, 800, 12)], 28);
    assert.equal(r.outcome, 'inconclusive'); assert.match(r.summary, /never gathered enough data/);
  });
  test('conversion rate is judged on conversions per click, and CPA on conversions per spend', () => {
    const cvr = stats.evaluate({ ...base, metric: 'cvr', minEvents: 20, now: day(10), variants: [v(1, 10000, 1000, { conversions: 30 }), v(2, 10000, 1000, { conversions: 80 })] });
    assert.equal(cvr.outcome, 'winner');
    const cpa = stats.evaluate({ ...base, metric: 'cpa', minEvents: 20, now: day(10), variants: [v(1, 10000, 500, { conversions: 30, spend: 300 }), v(2, 10000, 500, { conversions: 90, spend: 300 })] });
    assert.equal(cpa.outcome, 'winner');
  });
  test('the control is never "beaten" by a worse variant', () => {
    const r = run([v(1, 10000, 320), v(2, 10000, 200)], 28);
    assert.notEqual(r.winnerId, 2);
  });
  test('a winner teaches a WORKED and a FAILED learning with strong evidence; a control that held teaches too', () => {
    const exp = { id: 7, name: 'Hook test', dimension: 'hook', metric: 'ctr' };
    const w = svc.observationsFrom(exp, run([v(1, 10000, 200), v(2, 10000, 320)], 10));
    assert.deepEqual(w.map((o) => [o.kind, o.value]).sort(), [['FAILED', 'val1'], ['WORKED', 'val2']]);
    assert.ok(w.every((o) => o.source === 'experiment' && o.evidence.strength === 'strong' && o.scope.experimentId === 7));
    const c = svc.observationsFrom(exp, run([v(1, 10000, 320), v(2, 10000, 200)], 10));
    assert.deepEqual(c.map((o) => [o.kind, o.value]).sort(), [['FAILED', 'val2'], ['WORKED', 'val1']]);
  });
  test('the metric must be one that is known', () => {
    assert.throws(() => run([v(1, 1, 1), v(2, 1, 1)], 10, { metric: 'roas' }), /Unknown metric/);
  });
});
