// The quality-state rules. Only a completed review can give 'passed'.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { classify, BLOCKING } = require('../../src/services/qualityJudge/state');

const ok = (over = {}) => ({ review: { status: 'ok', issues: [], score: 5, accepted: true }, ...over });
const state = (quality, more = {}) => classify({ quality, ...more }).state;

describe('image quality states', () => {
  test('passed needs a completed, clean review with a score of 4 or 5', () => {
    assert.equal(state(ok()), 'passed');
    assert.equal(state(ok({ review: { status: 'ok', issues: [], score: 4 } })), 'passed');
  });
  test('no review, an unavailable one or a switched-off one is unjudged, never passed', () => {
    for (const q of [null, {}, { passed: true }, { review: { status: 'unavailable' } }, { review: { status: 'skipped' } }, { review: { status: 'disabled' } }, { passed: true, judge: { verdict: 'strong', passed: true } }]) assert.equal(state(q), 'unjudged', JSON.stringify(q));
  });
  test('blocking issues, a score of 2 or lower, or a judge reject are failed', () => {
    for (const i of BLOCKING) assert.equal(state(ok({ review: { status: 'ok', issues: [i], score: 4 } })), 'failed', i);
    assert.equal(state(ok({ review: { status: 'ok', issues: [], score: 2 } })), 'failed');
    assert.equal(state(ok({ judge: { verdict: 'reject', passed: false } })), 'failed');
  });
  test('any other doubt is needs_review', () => {
    assert.equal(state(ok({ review: { status: 'ok', issues: ['low_quality'], score: 4 } })), 'needs_review');
    assert.equal(state(ok({ review: { status: 'ok', issues: [], score: 3 } })), 'needs_review');
    assert.equal(state(ok({ judge: { verdict: 'improve' } })), 'needs_review');
    assert.equal(state(ok({ passed: false, issues: ['busy_text_zone'] })), 'needs_review');
    assert.equal(state(ok(), { productExpected: true, hasReference: false }), 'needs_review');
  });
});
