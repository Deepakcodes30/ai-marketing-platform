require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const ledger = require('../../src/services/learningLedger.service');
const shared = require('../../src/services/decisionRecord/shared');

let n = 0;
const L = (o) => ({ id: ++n, platform: 'meta', source: 'meta_dna', dimension: 'hook', value: 'question', kind: 'WORKED', status: 'supported', observations: 1, evidence: {}, claim: `claim ${n}`, ...o });
const T = (o) => L({ source: 'experiment', evidence: { strength: 'strong', experimentId: 5 }, scope: { experimentId: 5 }, ...o });
const ctx = (rows) => ledger.buildLearningContext(rows, 'meta');

describe('guidance prefers what a controlled test proved', () => {
  test('a controlled-test result is labelled, and the generator is told to weight it most', () => {
    const c = ctx([T({ claim: 'Question hook beat statement hook by 20%.' }), L({ dimension: 'cta', value: 'shop now', claim: 'Shop Now is associated with more sales.' })]);
    assert.match(c.text, /\[controlled test\] Question hook beat statement hook/);
    assert.match(c.text, /strongest evidence/);
    assert.ok(!/\[controlled test\] Shop Now/.test(c.text), 'an observed pattern is never labelled as tested');
  });
  test('a controlled test ranks above an observed pattern even with a bigger observed sample', () => {
    const rows = [L({ dimension: 'cta', value: 'a', status: 'confirmed', observations: 4, evidence: { strength: 'strong' } }), T({ dimension: 'angle', value: 'b' })];
    assert.equal(ctx(rows).selections[0].learningId, rows[1].id);
  });
  test('an observed pattern the test contradicts is NOT offered - the test settles it', () => {
    const observed = L({ value: 'statement', kind: 'WORKED', claim: 'Statement hooks are associated with more clicks.' });
    const tested = T({ value: 'statement', kind: 'FAILED', claim: 'Statement hook lost to question hook.' });
    const c = ctx([observed, tested]);
    assert.ok(!c.selections.some((s) => s.learningId === observed.id));
    assert.ok(c.selections.some((s) => s.learningId === tested.id && s.mode === 'avoid'));
  });
  test('an observed pattern the test agrees with is not repeated either', () => {
    const observed = L({ value: 'question' }); const tested = T({ value: 'question' });
    const ids = ctx([observed, tested]).selections.map((s) => s.learningId);
    assert.deepEqual(ids, [tested.id]);
  });
  test('matching ignores letter case, and a different value or dimension is untouched', () => {
    const tested = T({ value: 'Question' });
    assert.ok(!ctx([L({ value: 'QUESTION' }), tested]).selections.some((s) => s.source !== 'experiment'));
    const other = L({ value: 'story' }); const otherDim = L({ dimension: 'cta', value: 'question' });
    const ids = ctx([tested, other, otherDim]).selections.map((s) => s.learningId);
    assert.ok(ids.includes(other.id) && ids.includes(otherDim.id));
  });
  test('a test on another platform settles nothing here', () => {
    const observed = L({ value: 'question' });
    assert.ok(ctx([observed, T({ value: 'question', platform: 'google' })]).selections.some((s) => s.learningId === observed.id));
  });
  test('a contradicted or retired test result does not settle anything, so the observation stands', () => {
    const observed = L({ value: 'question' });
    for (const status of ['contradicted', 'retired']) assert.ok(ctx([observed, T({ value: 'question', status })]).selections.some((s) => s.learningId === observed.id), status);
  });
  test('every selection records where it came from, so the campaign can cite it', () => {
    const t = T({ claim: 'tested claim' }); const o = L({ dimension: 'cta', value: 'x', claim: 'observed claim' });
    const s = ctx([t, o]).selections;
    assert.deepEqual(s.find((x) => x.learningId === t.id), { learningId: t.id, mode: 'steer', status: 'supported', source: 'experiment', experimentId: 5, claim: 'tested claim' });
    assert.equal(s.find((x) => x.learningId === o.id).source, 'meta_dna');
  });
  test('without any controlled test the guidance is exactly as before (no label, no extra paragraph)', () => {
    const c = ctx([L({ claim: 'plain' })]);
    assert.ok(!/controlled/.test(c.text));
  });
});

describe('what to test next', () => {
  test('only unproven, once-seen, observed lessons are suggested - never tested ones, failures, or settled questions', () => {
    const idea = L({ status: 'hypothesis', dimension: 'angle', value: 'urgency' });
    const settled = L({ status: 'hypothesis', dimension: 'hook', value: 'question' });
    const rows = [idea, settled, T({ dimension: 'hook', value: 'question' }), L({ status: 'hypothesis', kind: 'FAILED', dimension: 'cta', value: 'z' }), L({ status: 'supported', dimension: 'cta', value: 'y' }), L({ status: 'hypothesis', platform: 'google', dimension: 'q', value: 'w' })];
    assert.deepEqual(ledger.suggestExperiments(rows, 'meta').map((s) => s.learningId), [idea.id]);
  });
  test('it is capped and never repeats the same question', () => {
    const rows = Array.from({ length: 9 }, (_, i) => L({ status: 'hypothesis', dimension: 'angle', value: `v${i}` }));
    assert.equal(ledger.suggestExperiments(rows, 'meta').length, 5);
    assert.equal(ledger.suggestExperiments([L({ status: 'hypothesis', value: 'dup' }), L({ status: 'hypothesis', value: 'DUP', source: 'other' })], 'meta').length, 1);
  });
  test('suggestions say they are hypotheses, not findings', () => {
    assert.match(ledger.suggestExperiments([L({ status: 'hypothesis' })], 'meta')[0].why, /only a hypothesis/);
  });
});

describe('the decision record cites the tests that steered a campaign', () => {
  const sel = [{ learningId: 1, mode: 'steer', status: 'supported', source: 'experiment', claim: 'Question hook beat statement hook (p = 0.01).' }, { learningId: 2, mode: 'avoid', status: 'supported', source: 'experiment', claim: 'Statement hook lost.' }, { learningId: 3, mode: 'steer', status: 'supported', source: 'meta_dna', claim: 'observed' }];
  test('the factor says how many firm lessons were proven in tests', () => {
    assert.match(shared.learningFactor(sel).note, /2 of the firm ones were proven in controlled tests/);
    assert.ok(!/proven/.test(shared.learningFactor([sel[2]]).note));
  });
  test('the data entry quotes the proven results, and not the merely observed ones', () => {
    const e = shared.learningEntry(sel);
    assert.match(e.detail, /Question hook beat statement hook/); assert.match(e.detail, /avoid: Statement hook lost/); assert.ok(!/observed/.test(e.detail));
  });
  test('with no tests the entry is unchanged', () => {
    assert.equal(shared.learningEntry([sel[2]]).detail, "from this business's own learning ledger");
  });
});
