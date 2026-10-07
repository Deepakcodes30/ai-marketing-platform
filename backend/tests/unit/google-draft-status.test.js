const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const s = require('../../src/services/googleDraftStatus');

const base = { advertisingChannelType: 'SEARCH', conversionSetup: null, aiMax: null, assetAutomation: null };

describe('Google draft status after the campaign exists', () => {
  test('nothing asked for, nothing to attend to: approved', () => {
    assert.equal(s.settledStatus(base), 'approved'); assert.equal(s.attentionSummary(base), null);
  });
  test('everything asked for is configured: approved', () => {
    const d = { ...base, conversionSetup: { actions: [{ id: 1 }], status: 'configured' }, aiMax: { choice: { enabled: true }, status: 'configured' } };
    assert.equal(s.settledStatus(d), 'approved');
  });
  test('a failed conversion goal needs attention, says why, says it stays paused, and names the fix', () => {
    const d = { ...base, conversionSetup: { actions: [{ id: 1 }], status: 'failed', error: 'No permission to create the goal' } };
    assert.equal(s.settledStatus(d), 'approved_needs_attention');
    const a = s.attentionSummary(d);
    assert.match(a.headline, /created successfully/); assert.match(a.paused, /remains PAUSED.*Do not enable/);
    assert.deepEqual(a.items.map((i) => [i.key, i.fix, i.detail]), [['conversion_goal', 'retry-conversion-goal', 'No permission to create the goal']]);
    assert.match(a.items[0].consequence, /default goals/);
  });
  test('a conversion goal that never ran (still pending) also needs attention', () => {
    assert.equal(s.settledStatus({ ...base, conversionSetup: { actions: [{ id: 1 }], status: 'pending' } }), 'approved_needs_attention');
  });
  test('a failed AI Max setting needs attention', () => {
    const a = s.attentionFor({ ...base, aiMax: { choice: { enabled: true }, status: 'failed', error: 'AI Max is off on Google' } });
    assert.deepEqual(a.map((i) => i.key), ['ai_max']);
  });
  test('asset automation counts for Performance Max only', () => {
    const rec = { choice: {}, status: 'failed', error: 'x' };
    assert.deepEqual(s.attentionFor({ ...base, advertisingChannelType: 'PERFORMANCE_MAX', assetAutomation: rec }).map((i) => i.key), ['asset_automation']);
    assert.deepEqual(s.attentionFor({ ...base, assetAutomation: rec }), []);
  });
  test('several problems are all listed', () => {
    const d = { ...base, conversionSetup: { actions: [{ id: 1 }], status: 'failed' }, aiMax: { choice: {}, status: 'failed' } };
    assert.deepEqual(s.attentionFor(d).map((i) => i.key), ['conversion_goal', 'ai_max']);
  });
  test('a setup that was never requested is never reported', () => {
    assert.deepEqual(s.attentionFor({ ...base, conversionSetup: { actions: [], status: 'pending' }, aiMax: { status: 'failed' } }), []);
  });
  test('both approved states count as approved; draft and failed do not', () => {
    assert.ok(s.isApprovedStatus('approved') && s.isApprovedStatus('approved_needs_attention'));
    assert.ok(!s.isApprovedStatus('draft') && !s.isApprovedStatus('failed'));
  });
});
