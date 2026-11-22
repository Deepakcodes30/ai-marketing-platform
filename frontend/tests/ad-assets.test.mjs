import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const a = await import('../src/utils/adAssets.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const st = (code, approvalStatus = 'unreviewed', qualityStatus = 'passed') => ({ assetType: 'creative', assetId: 1, code, approvalStatus, qualityStatus, eligible: ['approved', 'passed', 'unchecked'].includes(code), reason: `reason for ${code}` });

describe('the words and tone for each standing', () => {
  test('passed and approved are ready; needs review and not checked wait for a person; failed is blocked; rejected is off', () => {
    assert.equal(a.adChip(st('passed')).tone, 'ready');
    assert.equal(a.adChip(st('approved', 'approved')).label, 'Approved for ads');
    assert.equal(a.adChip(st('needs_review', 'unreviewed', 'needs_review')).tone, 'hold');
    assert.match(a.adChip(st('unjudged', 'unreviewed', 'unjudged')).label, /needs your approval/i);
    assert.equal(a.adChip(st('failed', 'unreviewed', 'failed')).tone, 'blocked');
    assert.equal(a.adChip(st('rejected', 'rejected')).tone, 'off');
    assert.equal(a.adChip(null), null);
  });
  test('the server\'s reason is carried as the hint', () => {
    assert.equal(a.adChip(st('needs_review')).hint, 'reason for needs_review');
  });
});

describe('the buttons that make sense', () => {
  const ids = (s) => a.actionsFor(s).map((x) => x.id);
  test('an asset waiting for approval can be approved or kept out', () => assert.deepEqual(ids(st('needs_review', 'unreviewed', 'needs_review')), ['approved', 'rejected']));
  test('a passed asset can be kept out, or approved explicitly', () => assert.deepEqual(ids(st('passed')), ['approved', 'rejected']));
  test('an approved asset can be kept out or the decision undone', () => assert.deepEqual(ids(st('approved', 'approved')), ['rejected', 'unreviewed']));
  test('a rejected asset can be approved again or the decision undone', () => assert.deepEqual(ids(st('rejected', 'rejected')), ['approved', 'unreviewed']));
  test('a failed asset can never be approved - only kept out', () => assert.deepEqual(ids(st('failed', 'unreviewed', 'failed')), ['rejected']));
  test('no standing, no buttons', () => assert.deepEqual(a.actionsFor(null), []));
});

describe('lookups and counts', () => {
  test('statuses are found by type and id', () => {
    const map = a.indexStatuses([{ assetType: 'video', assetId: 7, code: 'passed' }, { assetType: 'creative', assetId: 7, code: 'failed' }]);
    assert.equal(a.statusFor(map, 'video', 7).code, 'passed');
    assert.equal(a.statusFor(map, 'creative', 7).code, 'failed');
    assert.equal(a.statusFor(map, 'carousel', 7), null);
    assert.equal(a.statusFor(null, 'carousel', 7), null);
  });
  test('waiting count covers review, not-checked and approval-required', () => {
    assert.equal(a.waitingCount([{ code: 'needs_review' }, { code: 'unjudged' }, { code: 'needs_approval' }, { code: 'passed' }, { code: 'failed' }]), 3);
  });
});

describe('why an asset is in a campaign', () => {
  test('says who chose it and gives the recorded reasons, the AI\'s own reason first', () => {
    const n = a.selectionNote({ source: 'ai', aiReason: 'It matches the goal.', reasons: ['Made for Roam Backpack.', 'Quality score 8.8/10.'] });
    assert.equal(n.who, 'Chosen by the AI');
    assert.deepEqual(n.lines, ['It matches the goal.', 'Made for Roam Backpack.', 'Quality score 8.8/10.']);
  });
  test('a hand pick of something still waiting for review says so', () => {
    const n = a.selectionNote({ source: 'person', qualityStatus: 'needs_review', approvalStatus: 'unreviewed', reasons: [] });
    assert.equal(n.who, 'You chose this');
    assert.match(n.lines[0], /waiting for review/);
  });
  test('the automatic default says it was automatic; nothing recorded gives nothing', () => {
    assert.equal(a.selectionNote({ source: 'automatic', reasons: [] }).who, 'Chosen automatically');
    assert.equal(a.selectionNote(null), null);
  });
});

describe('where it is wired in', () => {
  test('every kind of asset card carries the control', () => {
    assert.match(read('components/content/library/ImagesPanel.js'), /AdUseControl assetType="creative"/);
    assert.match(read('components/content/library/CarouselsPanel.js'), /AdUseControl assetType="carousel"/);
    assert.match(read('components/content/library/VideosPanel.js'), /AdUseControl assetType="video"/);
  });
  test('the control uses the approval endpoint and the campaign review shows the reason', () => {
    assert.match(read('store/api/adAssetApi.js'), /ad-assets\/\$\{assetType\}\/\$\{assetId\}\/approval/);
    assert.match(read('components/ads/panels/CampaignBuilderPanel.js'), /<CreativeWhy selection=\{ad\.creativeSelection\}/);
  });
});
